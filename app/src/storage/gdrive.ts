// Keeps the library in Google Drive, in a folder "Stout Notes" that the app creates in My Drive.
// The app asks only for access to files it made itself (the drive.file permission), so it
// can't see anything else in the person's Drive. Deleted files go to Drive's Trash.

import type { FileMeta, LibraryStore, WriteResult } from "./types";
import { accessToken, PROVIDERS } from "./oauth";
import { CloudError, numbered, splitPath, withRetry } from "./http";
import { getPref, setPref } from "../prefs";
import { APP_NAME } from "../edition";

const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const FOLDER = "application/vnd.google-apps.folder";
const ROOT_KEY = "stout-notes:gdrive-root";

interface Item {
  id: string;
  name: string;
  mimeType: string;
  parents?: string[];
  version?: string;
}

export class GoogleDriveStore implements LibraryStore {
  readonly kind = "gdrive" as const;
  private rootId?: string;
  /** Library path → file, from the last full listing plus anything written since. */
  private files = new Map<string, { id: string; version: string }>();
  private folders = new Map<string, string>();

  private async call(url: string, init: RequestInit = {}): Promise<Response> {
    const token = await accessToken(PROVIDERS.gdrive);
    const res = await withRetry(() => fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` } }));
    if (!res.ok) throw new CloudError("Google Drive", res.status, await res.text());
    return res;
  }

  private async json<T>(url: string, init: RequestInit = {}): Promise<T> {
    return (await (await this.call(url, init)).json()) as T;
  }

  /** The library's own folder, made on first use and marked so it can be found again on other devices. */
  private async root(): Promise<string> {
    if (this.rootId) return this.rootId;
    const saved = getPref(ROOT_KEY);
    const q = "appProperties has { key='stoutNotesRoot' and value='1' } and trashed=false";
    const found = await this.json<{ files: Item[] }>(`${API}/files?${new URLSearchParams({ q, fields: "files(id)", spaces: "drive" })}`);
    let id = found.files.find((f) => f.id === saved)?.id ?? found.files[0]?.id;
    if (!id) {
      const made = await this.json<Item>(`${API}/files?fields=id`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: APP_NAME, mimeType: FOLDER, appProperties: { stoutNotesRoot: "1" } }),
      });
      id = made.id;
    }
    setPref(ROOT_KEY, id);
    this.rootId = id;
    this.folders.set("", id);
    return id;
  }

  async list(): Promise<FileMeta[]> {
    const root = await this.root();
    const all: Item[] = [];
    let pageToken = "";
    do {
      const params = new URLSearchParams({ q: "trashed=false", fields: "nextPageToken,files(id,name,mimeType,parents,version)", pageSize: "1000", spaces: "drive" });
      if (pageToken) params.set("pageToken", pageToken);
      const page = await this.json<{ files: Item[]; nextPageToken?: string }>(`${API}/files?${params}`);
      all.push(...page.files);
      pageToken = page.nextPageToken ?? "";
    } while (pageToken);

    // Rebuild each file's path by walking up its parents to the library folder.
    const byId = new Map(all.map((f) => [f.id, f]));
    const pathOf = new Map<string, string | null>([[root, ""]]);
    const resolve = (id: string, depth = 0): string | null => {
      if (pathOf.has(id)) return pathOf.get(id)!;
      const f = byId.get(id);
      const parent = f?.parents?.[0];
      const up = f && parent && depth < 50 ? resolve(parent, depth + 1) : null;
      const p = up === null || !f ? null : up ? `${up}/${f.name}` : f.name;
      pathOf.set(id, p);
      return p;
    };
    this.files.clear();
    this.folders.clear();
    this.folders.set("", root);
    const out: FileMeta[] = [];
    for (const f of all) {
      const p = resolve(f.id);
      if (p === null || f.id === root) continue;
      if (f.mimeType === FOLDER) this.folders.set(p, f.id);
      else {
        this.files.set(p, { id: f.id, version: f.version ?? "" });
        if (/\.md$/i.test(p)) out.push({ path: p, rev: f.version ?? "" });
      }
    }
    return out;
  }

  private async fileOf(path: string): Promise<{ id: string; version: string } | undefined> {
    if (!this.files.has(path)) await this.list();
    return this.files.get(path);
  }

  private async folderId(folder: string): Promise<string> {
    await this.root();
    const known = this.folders.get(folder);
    if (known) return known;
    const { folder: up, name } = splitPath(folder);
    const parent = await this.folderId(up);
    const made = await this.json<Item>(`${API}/files?fields=id`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, mimeType: FOLDER, parents: [parent] }),
    });
    this.folders.set(folder, made.id);
    return made.id;
  }

  async read(path: string) {
    const f = await this.fileOf(path);
    if (!f) throw new CloudError("Google Drive", 404, `Not found: ${path}`);
    const meta = await this.json<Item>(`${API}/files/${f.id}?fields=version`);
    const text = await (await this.call(`${API}/files/${f.id}?alt=media`)).text();
    return { text, rev: meta.version ?? "" };
  }

  async readBytes(path: string): Promise<Uint8Array> {
    const f = await this.fileOf(path);
    if (!f) throw new CloudError("Google Drive", 404, `Not found: ${path}`);
    return new Uint8Array(await (await this.call(`${API}/files/${f.id}?alt=media`)).arrayBuffer());
  }

  private async create(path: string, data: string | Uint8Array): Promise<Item> {
    const { folder, name } = splitPath(path);
    const parent = await this.folderId(folder);
    const boundary = "stoutnotes" + Math.random().toString(36).slice(2);
    const body = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
      JSON.stringify({ name, parents: [parent] }),
      `\r\n--${boundary}\r\nContent-Type: ${typeof data === "string" ? "text/markdown; charset=UTF-8" : "application/octet-stream"}\r\n\r\n`,
      data as BlobPart,
      `\r\n--${boundary}--`,
    ]);
    const made = await this.json<Item>(`${UPLOAD}/files?uploadType=multipart&fields=id,version`, {
      method: "POST",
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body,
    });
    this.files.set(path, { id: made.id, version: made.version ?? "" });
    return made;
  }

  async add(path: string, data: string | Uint8Array): Promise<void> {
    if (await this.fileOf(path)) throw new CloudError("Google Drive", 409, `Already exists: ${path}`);
    await this.create(path, data);
  }

  async write(path: string, text: string, rev?: string): Promise<WriteResult> {
    const f = await this.fileOf(path);
    if (!f) {
      const made = await this.create(path, text);
      return { path, rev: made.version ?? "" };
    }
    if (rev) {
      const now = await this.json<Item>(`${API}/files/${f.id}?fields=version`);
      if (now.version !== rev) {
        // Another device saved a newer version first. Keep both: ours goes to a copy.
        let copy = path.replace(/\.md$/i, " (conflicted copy).md");
        for (let n = 2; await this.fileOf(copy); n++) copy = numbered(path.replace(/\.md$/i, " (conflicted copy).md"), n);
        const made = await this.create(copy, text);
        return { path: copy, rev: made.version ?? "", conflictCopy: copy };
      }
    }
    const up = await this.json<Item>(`${UPLOAD}/files/${f.id}?uploadType=media&fields=id,version`, {
      method: "PATCH",
      headers: { "Content-Type": "text/markdown; charset=UTF-8" },
      body: text,
    });
    this.files.set(path, { id: f.id, version: up.version ?? "" });
    return { path, rev: up.version ?? "" };
  }

  async move(from: string, to: string): Promise<FileMeta> {
    const f = await this.fileOf(from);
    if (!f) throw new CloudError("Google Drive", 404, `Not found: ${from}`);
    let target = to;
    for (let n = 2; target !== from && (await this.fileOf(target)); n++) target = numbered(to, n);
    const meta = await this.json<Item>(`${API}/files/${f.id}?fields=parents`);
    const { folder, name } = splitPath(target);
    const parent = await this.folderId(folder);
    const params = new URLSearchParams({ addParents: parent, removeParents: (meta.parents ?? []).join(","), fields: "id,version" });
    const moved = await this.json<Item>(`${API}/files/${f.id}?${params}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    this.files.delete(from);
    this.files.set(target, { id: f.id, version: moved.version ?? "" });
    return { path: target, rev: moved.version ?? "" };
  }

  async remove(path: string): Promise<void> {
    const f = await this.fileOf(path);
    if (!f) return;
    await this.call(`${API}/files/${f.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trashed: true }) });
    this.files.delete(path);
  }
}
