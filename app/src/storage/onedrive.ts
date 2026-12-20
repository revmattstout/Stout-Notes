// Keeps the library in Microsoft OneDrive, in the app's own folder (OneDrive/Apps/<app name>).
// The app asks only for that folder (Files.ReadWrite.AppFolder), so it can't see anything else.
// Deleted files go to OneDrive's Recycle bin.

import type { FileMeta, LibraryStore, WriteResult } from "./types";
import { accessToken, PROVIDERS } from "./oauth";
import { CloudError, numbered, splitPath, withRetry } from "./http";

const GRAPH = "https://graph.microsoft.com/v1.0";
const APPROOT = `${GRAPH}/me/drive/special/approot`;

interface Item {
  id: string;
  name: string;
  eTag?: string;
  file?: unknown;
  folder?: unknown;
  deleted?: unknown;
  parentReference?: { id?: string };
  "@microsoft.graph.downloadUrl"?: string;
}

/** The address of an item in the app folder by its library path. */
const byPath = (path: string) => `${APPROOT}:/${path.split("/").map(encodeURIComponent).join("/")}:`;

export class OneDriveStore implements LibraryStore {
  readonly kind = "onedrive" as const;

  private async call(url: string, init: RequestInit = {}, okStatuses: number[] = []): Promise<Response> {
    const token = await accessToken(PROVIDERS.onedrive);
    const res = await withRetry(() => fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` } }));
    if (!res.ok && !okStatuses.includes(res.status)) throw new CloudError("OneDrive", res.status, await res.text());
    return res;
  }

  private async json<T>(url: string, init: RequestInit = {}): Promise<T> {
    return (await (await this.call(url, init)).json()) as T;
  }

  async list(): Promise<FileMeta[]> {
    const root = await this.json<Item>(`${APPROOT}?select=id`);
    const all: Item[] = [];
    let next: string | undefined = `${APPROOT}/delta?select=id,name,eTag,file,folder,deleted,parentReference`;
    while (next) {
      const page: { value: Item[]; "@odata.nextLink"?: string } = await this.json(next);
      all.push(...page.value);
      next = page["@odata.nextLink"];
    }
    // Delta doesn't give paths, so rebuild them from each item's parent.
    const byId = new Map(all.filter((i) => !i.deleted).map((i) => [i.id, i]));
    const pathOf = new Map<string, string | null>([[root.id, ""]]);
    const resolve = (id: string, depth = 0): string | null => {
      if (pathOf.has(id)) return pathOf.get(id)!;
      const it = byId.get(id);
      const parent = it?.parentReference?.id;
      const up = it && parent && depth < 50 ? resolve(parent, depth + 1) : null;
      const p = up === null || !it ? null : up ? `${up}/${it.name}` : it.name;
      pathOf.set(id, p);
      return p;
    };
    const out: FileMeta[] = [];
    for (const it of byId.values()) {
      if (!it.file) continue;
      const p = resolve(it.id);
      if (p && /\.md$/i.test(p)) out.push({ path: p, rev: it.eTag ?? "" });
    }
    return out;
  }

  private async download(path: string): Promise<{ res: Response; rev: string }> {
    const meta = await this.json<Item>(`${byPath(path)}?select=id,eTag,@microsoft.graph.downloadUrl`);
    const url = meta["@microsoft.graph.downloadUrl"];
    if (!url) throw new CloudError("OneDrive", 404, `No download for ${path}`);
    // The download address carries its own permission, so it needs no sign-in header.
    const res = await withRetry(() => fetch(url));
    if (!res.ok) throw new CloudError("OneDrive", res.status, await res.text());
    return { res, rev: meta.eTag ?? "" };
  }

  async read(path: string) {
    const { res, rev } = await this.download(path);
    return { text: await res.text(), rev };
  }

  async readBytes(path: string): Promise<Uint8Array> {
    return new Uint8Array(await (await this.download(path)).res.arrayBuffer());
  }

  /** Uploads by path; OneDrive makes any missing folders on the way. */
  private put(path: string, data: string | Uint8Array, headers: Record<string, string>, conflict: "fail" | "replace") {
    return this.call(
      `${byPath(path)}/content?@microsoft.graph.conflictBehavior=${conflict}`,
      { method: "PUT", headers: { "Content-Type": typeof data === "string" ? "text/plain; charset=utf-8" : "application/octet-stream", ...headers }, body: data as BodyInit },
      [409, 412],
    );
  }

  async add(path: string, data: string | Uint8Array): Promise<void> {
    const res = await this.put(path, data, {}, "fail");
    if (!res.ok) throw new CloudError("OneDrive", res.status, `Already exists: ${path}`);
  }

  async write(path: string, text: string, rev?: string): Promise<WriteResult> {
    let res = await this.put(path, text, rev ? { "If-Match": rev } : {}, rev ? "replace" : "fail");
    if (res.status === 409 && !rev) res = await this.put(path, text, {}, "replace");
    if (res.status === 412 || res.status === 409) {
      // Another device saved a newer version first. Keep both: ours goes to a copy.
      const base = path.replace(/\.md$/i, " (conflicted copy).md");
      for (let n = 1; n < 50; n++) {
        const copy = n === 1 ? base : numbered(base, n);
        const r = await this.put(copy, text, {}, "fail");
        if (r.ok) {
          const m = (await r.json()) as Item;
          return { path: copy, rev: m.eTag ?? "", conflictCopy: copy };
        }
      }
      throw new CloudError("OneDrive", 409, `Could not save a copy of ${path}`);
    }
    const m = (await res.json()) as Item;
    return { path, rev: m.eTag ?? "" };
  }

  private async folderId(folder: string): Promise<string> {
    if (!folder) return (await this.json<Item>(`${APPROOT}?select=id`)).id;
    const res = await this.call(`${byPath(folder)}?select=id`, {}, [404]);
    if (res.ok) return ((await res.json()) as Item).id;
    const { folder: up, name } = splitPath(folder);
    const parent = await this.folderId(up);
    const made = await this.json<Item>(`${GRAPH}/me/drive/items/${parent}/children`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, folder: {}, "@microsoft.graph.conflictBehavior": "replace" }),
    });
    return made.id;
  }

  async move(from: string, to: string): Promise<FileMeta> {
    const item = await this.json<Item>(`${byPath(from)}?select=id`);
    for (let n = 1; n < 50; n++) {
      const target = n === 1 ? to : numbered(to, n);
      const { folder, name } = splitPath(target);
      const res = await this.call(
        `${GRAPH}/me/drive/items/${item.id}`,
        { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, parentReference: { id: await this.folderId(folder) } }) },
        [409],
      );
      if (res.ok) return { path: target, rev: ((await res.json()) as Item).eTag ?? "" };
    }
    throw new CloudError("OneDrive", 409, `Could not move ${from}`);
  }

  async remove(path: string): Promise<void> {
    await this.call(byPath(path), { method: "DELETE" }, [404]);
  }
}
