import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../app/src/storage/oauth.js", () => ({ accessToken: async () => "tok", PROVIDERS: { gdrive: {}, onedrive: {} } }));
vi.mock("../app/src/prefs.js", () => ({ getPref: () => null, setPref: () => undefined }));

import { GoogleDriveStore } from "../app/src/storage/gdrive.js";
import { OneDriveStore } from "../app/src/storage/onedrive.js";

// ---------------------------------------------------------------- a pretend Google Drive

interface GFile { id: string; name: string; mimeType: string; parents: string[]; version: number; content: string; appProperties?: Record<string, string>; trashed?: boolean }

function fakeGoogle() {
  const files = new Map<string, GFile>();
  let n = 0;
  const add = (f: Omit<GFile, "id" | "version">) => {
    const id = `g${++n}`;
    files.set(id, { ...f, id, version: 1 });
    return id;
  };
  const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
  const out = (f: GFile) => ({ ...f, version: String(f.version) });
  const fetchFn = async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? "GET";
    const id = url.pathname.match(/\/files\/([^/]+)$/)?.[1];
    if (url.pathname === "/drive/v3/files" && method === "GET") {
      const q = url.searchParams.get("q") ?? "";
      let list = [...files.values()].filter((f) => !f.trashed);
      if (q.includes("stoutNotesRoot")) list = list.filter((f) => f.appProperties?.stoutNotesRoot === "1");
      return json({ files: list.map(out) });
    }
    if (url.pathname === "/drive/v3/files" && method === "POST") {
      const meta = JSON.parse(String(init.body));
      return json(out(files.get(add({ ...meta, parents: meta.parents ?? ["root"], content: "" }))!));
    }
    if (url.pathname.endsWith("/upload/drive/v3/files") && method === "POST") {
      const text = await (init.body as Blob).text();
      const meta = JSON.parse(text.split("\r\n\r\n")[1].split("\r\n--")[0]);
      const content = text.split("\r\n\r\n")[2].split("\r\n--")[0];
      return json(out(files.get(add({ ...meta, mimeType: "text/markdown", content }))!));
    }
    if (id && url.pathname.includes("/upload/") && method === "PATCH") {
      const f = files.get(id)!;
      f.content = String(init.body);
      f.version++;
      return json(out(f));
    }
    if (id && method === "GET") {
      const f = files.get(id)!;
      return url.searchParams.get("alt") === "media" ? new Response(f.content) : json(out(f));
    }
    if (id && method === "PATCH") {
      const f = files.get(id)!;
      Object.assign(f, JSON.parse(String(init.body)));
      const addP = url.searchParams.get("addParents");
      if (addP) f.parents = [addP];
      f.version++;
      return json(out(f));
    }
    return json({ error: `unexpected ${method} ${url}` }, 500);
  };
  return { files, fetchFn };
}

describe("Google Drive store", () => {
  let g: ReturnType<typeof fakeGoogle>;
  beforeEach(() => {
    g = fakeGoogle();
    vi.stubGlobal("fetch", g.fetchFn);
  });

  it("makes its folder, writes into subfolders and lists by path", async () => {
    const s = new GoogleDriveStore();
    await s.write("Sermons/Archive/2019/A.md", "hello");
    await s.add("Sermons/Archive/2019/attachments/p.png", new Uint8Array([1, 2]));
    const fresh = new GoogleDriveStore();
    const list = await fresh.list();
    expect(list.map((m) => m.path)).toEqual(["Sermons/Archive/2019/A.md"]);
    expect((await fresh.read("Sermons/Archive/2019/A.md")).text).toBe("hello");
    expect([...g.files.values()].filter((f) => f.mimeType.endsWith("folder")).length).toBe(5);
  });

  it("keeps both versions when another device saved first", async () => {
    const s = new GoogleDriveStore();
    const first = await s.write("N.md", "one");
    await new GoogleDriveStore().write("N.md", "two from iPad", first.rev);
    const mine = await s.write("N.md", "two from Mac", first.rev);
    expect(mine.conflictCopy).toBe("N (conflicted copy).md");
    expect((await s.read("N.md")).text).toBe("two from iPad");
  });

  it("moves, renaming when the name is taken, and deletes to the trash", async () => {
    const s = new GoogleDriveStore();
    await s.write("Sermons/Current series/X.md", "x");
    await s.write("Sermons/Archive/2026/X.md", "older");
    const moved = await s.move("Sermons/Current series/X.md", "Sermons/Archive/2026/X.md");
    expect(moved.path).toBe("Sermons/Archive/2026/X (2).md");
    await s.remove(moved.path);
    expect((await new GoogleDriveStore().list()).map((m) => m.path)).toEqual(["Sermons/Archive/2026/X.md"]);
  });
});

// ---------------------------------------------------------------- a pretend OneDrive

interface OItem { id: string; name: string; parent?: string; folder?: boolean; eTag: number; content: string }

function fakeOneDrive() {
  const items = new Map<string, OItem>([["root", { id: "root", name: "Stout Notes", folder: true, eTag: 1, content: "" }]]);
  let n = 0;
  const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
  const out = (i: OItem) => ({ id: i.id, name: i.name, eTag: `"e${i.eTag}"`, ...(i.folder ? { folder: {} } : { file: {} }), parentReference: { id: i.parent }, "@microsoft.graph.downloadUrl": `https://dl.example/${i.id}` });
  const child = (parent: string, name: string) => [...items.values()].find((i) => i.parent === parent && i.name === name);
  const resolve = (path: string, make = false): OItem | undefined => {
    let cur = items.get("root")!;
    for (const seg of path.split("/").filter(Boolean)) {
      let next = child(cur.id, seg);
      if (!next && make) items.set(`o${++n}`, (next = { id: `o${n}`, name: seg, parent: cur.id, folder: true, eTag: 1, content: "" }));
      if (!next) return undefined;
      cur = next;
    }
    return cur;
  };
  const fetchFn = async (input: string | URL, init: RequestInit = {}) => {
    const raw = String(input);
    const method = init.method ?? "GET";
    if (raw.startsWith("https://dl.example/")) return new Response(items.get(raw.slice(19))!.content);
    const url = new URL(raw);
    const p = decodeURIComponent(url.pathname);
    const pathMatch = p.match(/approot:\/(.*?):(\/content)?$/);
    const headers = (init.headers ?? {}) as Record<string, string>;
    if (p.endsWith("/approot") && method === "GET") return json(out(items.get("root")!));
    if (p.endsWith("/approot/delta")) return json({ value: [...items.values()].map(out) });
    if (pathMatch && pathMatch[2] && method === "PUT") {
      const parts = pathMatch[1].split("/");
      const name = parts.pop()!;
      const parent = resolve(parts.join("/"), true)!;
      const existing = child(parent.id, name);
      const behavior = url.searchParams.get("@microsoft.graph.conflictBehavior");
      if (existing && behavior === "fail") return json({ error: "nameAlreadyExists" }, 409);
      if (existing && headers["If-Match"] && headers["If-Match"] !== `"e${existing.eTag}"`) return json({ error: "precondition" }, 412);
      const body = init.body instanceof Uint8Array ? "(bytes)" : String(init.body);
      if (existing) {
        existing.content = body;
        existing.eTag++;
        return json(out(existing));
      }
      const it = { id: `o${++n}`, name, parent: parent.id, eTag: 1, content: body };
      items.set(it.id, it);
      return json(out(it), 201);
    }
    if (pathMatch && method === "GET") {
      const it = resolve(pathMatch[1]);
      return it ? json(out(it)) : json({ error: "itemNotFound" }, 404);
    }
    if (pathMatch && method === "DELETE") {
      const it = resolve(pathMatch[1]);
      if (it) items.delete(it.id);
      return new Response(null, { status: 204 });
    }
    const itemId = p.match(/\/items\/([^/]+)(\/children)?$/);
    if (itemId && itemId[2] && method === "POST") {
      const b = JSON.parse(String(init.body));
      const it = { id: `o${++n}`, name: b.name, parent: itemId[1], folder: true, eTag: 1, content: "" };
      items.set(it.id, it);
      return json(out(it), 201);
    }
    if (itemId && method === "PATCH") {
      const b = JSON.parse(String(init.body));
      const it = items.get(itemId[1])!;
      if (child(b.parentReference.id, b.name)) return json({ error: "nameAlreadyExists" }, 409);
      it.name = b.name;
      it.parent = b.parentReference.id;
      it.eTag++;
      return json(out(it));
    }
    return json({ error: `unexpected ${method} ${raw}` }, 500);
  };
  return { items, fetchFn };
}

describe("OneDrive store", () => {
  beforeEach(() => vi.stubGlobal("fetch", fakeOneDrive().fetchFn));

  it("writes, lists by path and reads back", async () => {
    const s = new OneDriveStore();
    await s.write("Sermons/Archive/2019/A.md", "hello");
    await s.add("Sermons/Archive/2019/attachments/p.png", new Uint8Array([1]));
    await expect(s.add("Sermons/Archive/2019/A.md", "again")).rejects.toThrow();
    expect((await s.list()).map((m) => m.path)).toEqual(["Sermons/Archive/2019/A.md"]);
    expect((await s.read("Sermons/Archive/2019/A.md")).text).toBe("hello");
  });

  it("keeps both versions when another device saved first", async () => {
    const s = new OneDriveStore();
    const first = await s.write("N.md", "one");
    await s.write("N.md", "two from iPad", first.rev);
    const mine = await s.write("N.md", "two from Mac", first.rev);
    expect(mine.conflictCopy).toBe("N (conflicted copy).md");
    expect((await s.read("N.md")).text).toBe("two from iPad");
  });

  it("moves into new folders, renaming when the name is taken, and deletes", async () => {
    const s = new OneDriveStore();
    await s.write("Sermons/Current series/X.md", "x");
    await s.write("Sermons/Archive/2026/X.md", "older");
    const moved = await s.move("Sermons/Current series/X.md", "Sermons/Archive/2026/X.md");
    expect(moved.path).toBe("Sermons/Archive/2026/X (2).md");
    await s.remove("Sermons/Archive/2026/X.md");
    expect((await s.list()).map((m) => m.path)).toEqual(["Sermons/Archive/2026/X (2).md"]);
  });
});
