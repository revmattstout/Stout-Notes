// The in-memory library: every sermon and note, parsed, kept in sync with the store.
// Files are cached in IndexedDB by revision, so opening the app only downloads
// what changed since last time (important with 500+ sermons on a phone).

import { readFrontMatter, writeFrontMatter, type FrontMatter } from "../../src/frontmatter";
import { isSessionOnly } from "./prefs";
import { dirname, linkTarget, relativePath, safeFileName } from "../../src/paths";
import type { LibraryStore } from "./storage/types";
import { isNetworkError } from "./offline";

export interface Doc {
  path: string;
  rev: string;
  data: FrontMatter;
  body: string;
}

export type Status =
  | { kind: "idle" }
  | { kind: "loading"; done: number; total: number }
  | { kind: "error"; message: string }
  /** No internet: showing the copy kept on this device. */
  | { kind: "offline" };

// ------------------------------------------------------------- IndexedDB cache

const DB_NAME = "stout-notes";
const STORE = "files";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("No IndexedDB"));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Removes the offline copy of the library from this browser. */
export function clearCache(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve();
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}

async function cacheGetAll(prefix: string): Promise<Map<string, { rev: string; text: string }>> {
  // On a public computer, keep no copy of the library on disk.
  if (isSessionOnly()) return new Map();
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const out = new Map<string, { rev: string; text: string }>();
    const req = db.transaction(STORE).objectStore(STORE).openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return resolve(out);
      const key = String(c.key);
      if (key.startsWith(prefix)) out.set(key.slice(prefix.length), c.value);
      c.continue();
    };
    req.onerror = () => reject(req.error);
  });
}

async function cachePut(prefix: string, path: string, rev: string, text: string) {
  if (isSessionOnly()) return;
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put({ rev, text }, prefix + path);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function cacheGet<T>(key: string): Promise<T | undefined> {
  if (isSessionOnly()) return undefined;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function cacheSet(key: string, value: unknown) {
  if (isSessionOnly()) return;
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function cacheDelete(prefix: string, path: string) {
  const db = await openDb().catch(() => undefined);
  if (!db) return;
  return new Promise<void>((resolve) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(prefix + path);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

// ------------------------------------------------------------- library

export class Library {
  docs = new Map<string, Doc>();
  status: Status = { kind: "idle" };
  private listeners = new Set<() => void>();
  private prefix: string;

  constructor(public store: LibraryStore) {
    this.prefix = store.kind + ":";
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  /** Sermons saved on this device while offline, waiting to go up to Dropbox: path → the rev it was based on. */
  private pending = new Map<string, string>();
  private pendingLoaded = false;
  /** After an offline save goes up: the rev an open editor still holds → the rev Dropbox gave it. */
  private uploaded = new Map<string, { from: string; to: string }>();

  private async loadPending() {
    if (this.pendingLoaded) return;
    this.pendingLoaded = true;
    const saved = await cacheGet<Record<string, string>>(`pending:${this.prefix}`).catch(() => undefined);
    for (const [path, rev] of Object.entries(saved ?? {})) this.pending.set(path, rev);
  }

  private async storePending() {
    await cacheSet(`pending:${this.prefix}`, Object.fromEntries(this.pending)).catch(() => undefined);
  }

  /** How many saves are waiting for the internet. */
  get pendingCount(): number {
    return this.pending.size;
  }

  /** Uploads sermons saved while offline. Another device's newer edits are kept; ours go to a copy beside them. */
  private async flushPending() {
    await this.loadPending();
    for (const [path, rev] of [...this.pending]) {
      const doc = this.docs.get(path);
      if (!doc) {
        this.pending.delete(path);
        continue;
      }
      const text = serialize(doc);
      const r = await this.store.write(path, text, rev || undefined);
      this.pending.delete(path);
      await this.storePending();
      const saved: Doc = { ...doc, path: r.path, rev: r.rev };
      if (!r.conflictCopy) this.uploaded.set(path, { from: doc.rev, to: r.rev });
      if (r.conflictCopy) {
        // Ours went to a copy; the original will be downloaded fresh below.
        this.docs.delete(path);
        void cacheDelete(this.prefix, path);
      }
      this.docs.set(saved.path, saved);
      await cachePut(this.prefix, saved.path, saved.rev, text).catch(() => undefined);
    }
  }

  /** Loads everything, showing cached copies at once and then fetching what changed. */
  async refresh(): Promise<void> {
    try {
      const cached = await cacheGetAll(this.prefix).catch(() => new Map<string, { rev: string; text: string }>());
      if (!this.docs.size) {
        for (const [path, c] of cached) this.docs.set(path, parse(path, c.rev, c.text));
        if (this.docs.size) this.emit();
      }
      await this.flushPending();
      const metas = await this.store.list();
      const live = new Set(metas.map((m) => m.path));
      for (const path of [...this.docs.keys()]) {
        if (!live.has(path)) {
          this.docs.delete(path);
          void cacheDelete(this.prefix, path);
        }
      }
      const stale = metas.filter((m) => this.docs.get(m.path)?.rev !== m.rev);
      let done = 0;
      this.status = { kind: "loading", done, total: stale.length };
      this.emit();
      // A few downloads at a time: fast, without tripping Dropbox's rate limits.
      const queue = [...stale];
      const worker = async () => {
        for (let m = queue.shift(); m; m = queue.shift()) {
          const { text, rev } = await this.store.read(m.path);
          this.docs.set(m.path, parse(m.path, rev || m.rev, text));
          await cachePut(this.prefix, m.path, rev || m.rev, text).catch(() => undefined);
          done++;
          this.status = { kind: "loading", done, total: stale.length };
          if (done % 10 === 0 || done === stale.length) this.emit();
        }
      };
      await Promise.all(Array.from({ length: 6 }, worker));
      this.status = { kind: "idle" };
      this.emit();
    } catch (err) {
      this.status = isNetworkError(err) ? { kind: "offline" } : { kind: "error", message: err instanceof Error ? err.message : String(err) };
      this.emit();
    }
  }

  /** Saves a document. Returns the path it ended up at (a conflict copy if another device saved first). */
  async save(doc: Doc): Promise<{ doc: Doc; conflictCopy?: string; offline?: boolean }> {
    // An editor left open through an offline spell still holds the old rev; its save went up since.
    const up = this.uploaded.get(doc.path);
    if (up && up.from === doc.rev) doc = { ...doc, rev: up.to };
    const text = serialize(doc);
    await this.loadPending();
    let r;
    try {
      // Already waiting to upload: keep it queued, so changes go up in one piece with the right base.
      if (this.pending.has(doc.path)) throw new TypeError("still offline");
      r = await this.store.write(doc.path, text, doc.rev || undefined);
    } catch (e) {
      if (!isNetworkError(e) || isSessionOnly()) throw e;
      // No internet: keep it on this device and upload it when the connection is back.
      if (!this.pending.has(doc.path)) this.pending.set(doc.path, doc.rev);
      await this.storePending();
      this.docs.set(doc.path, doc);
      await cachePut(this.prefix, doc.path, doc.rev, text).catch(() => undefined);
      if (this.status.kind !== "offline") this.status = { kind: "offline" };
      this.emit();
      return { doc, offline: true };
    }
    const saved: Doc = { ...doc, path: r.path, rev: r.rev };
    this.docs.set(saved.path, saved);
    await cachePut(this.prefix, saved.path, saved.rev, text).catch(() => undefined);
    this.emit();
    return { doc: saved, conflictCopy: r.conflictCopy };
  }

  /** Reads an attachment (e.g. the calendar PDF), falling back to the copy kept on this device when offline. */
  async readBytes(path: string): Promise<Uint8Array> {
    const key = `bytes:${this.prefix}${path}`;
    try {
      const bytes = await this.store.readBytes(path);
      void cacheSet(key, bytes).catch(() => undefined);
      return bytes;
    } catch (e) {
      const kept = isNetworkError(e) ? await cacheGet<Uint8Array>(key).catch(() => undefined) : undefined;
      if (kept) return kept;
      throw e;
    }
  }

  async move(doc: Doc, to: string): Promise<Doc> {
    const m = await this.store.move(doc.path, to);
    this.docs.delete(doc.path);
    void cacheDelete(this.prefix, doc.path);
    const moved: Doc = { ...doc, path: m.path, rev: m.rev };
    this.docs.set(moved.path, moved);
    await cachePut(this.prefix, moved.path, moved.rev, serialize(moved)).catch(() => undefined);
    this.emit();
    return moved;
  }

  async remove(doc: Doc): Promise<void> {
    await this.store.remove(doc.path);
    this.docs.delete(doc.path);
    void cacheDelete(this.prefix, doc.path);
    this.emit();
  }

  /** Current-series sermons in the order they were arranged (then by when they were started). */
  currentSeries(): Doc[] {
    return this.sermons()
      .filter((d) => d.path.startsWith("Sermons/Current series/") || str(d.data.status) === "in progress")
      .sort((a, b) => orderOf(a) - orderOf(b) || str(a.data.created).localeCompare(str(b.data.created)));
  }

  private reordering = false;

  /**
   * Swaps a current-series sermon with the next undated one up or down in its own series.
   * Sermons with a planned date go by that date, so only undated ones are moved by hand.
   * One move at a time: a second tap while saves are still going is ignored.
   */
  async reorderCurrent(doc: Doc, delta: -1 | 1): Promise<void> {
    if (this.reordering) return;
    this.reordering = true;
    try {
      const movable = (d: Doc) => !str(d.data.planned) && str(d.data.series) === str(doc.data.series);
      const list = this.currentSeries().filter(movable);
      const i = list.findIndex((d) => d.path === doc.path);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      for (const [n, d] of list.entries()) {
        // Always save on top of the newest copy, so a save never trips over one made a moment ago.
        const current = this.docs.get(d.path) ?? d;
        if (str(current.data.order) === String(n + 1)) continue;
        await this.save({ ...current, data: { ...current.data, order: String(n + 1) } });
      }
    } finally {
      this.reordering = false;
    }
  }

  /** Every series name used on a sermon, newest first. */
  seriesNames(): string[] {
    const latest = new Map<string, string>();
    for (const d of this.sermons()) {
      const s = str(d.data.series);
      if (s && (latest.get(s) ?? "") < docDate(d)) latest.set(s, docDate(d));
    }
    return [...latest.entries()].sort((a, b) => b[1].localeCompare(a[1])).map(([s]) => s);
  }

  /** The description most recently given to a series, if any. */
  seriesDescription(series: string): string {
    let best: Doc | undefined;
    for (const d of this.sermons())
      if (str(d.data.series) === series && str(d.data.series_description) && (!best || docDate(d) > docDate(best))) best = d;
    return best ? str(best.data.series_description) : "";
  }

  async createSermon(title: string): Promise<Doc> {
    const today = localIsoDate(new Date());
    // A new sermon joins the series the current series is in (the last one in the list).
    const last = this.currentSeries().at(-1);
    const doc: Doc = {
      path: uniquePath(this, `Sermons/Current series/${today} ${safeFileName(title || "New sermon")}.md`),
      rev: "",
      data: {
        title: title || "New sermon",
        type: "sermon",
        status: "in progress",
        preached: [],
        scripture: "",
        series: last ? str(last.data.series) : "",
        series_description: last ? str(last.data.series_description) : "",
        church: last ? (str(last.data.church).split(",").at(-1) ?? "").trim() : "",
        tags: [],
        created: today,
      },
      body: "",
    };
    return (await this.save(doc)).doc;
  }

  /**
   * Copies a sermon into the current series as a new, unpreached draft: same
   * text, title, scripture, series and tags. Links to its images and files
   * are rewritten to point at the originals, which stay where they are.
   */
  async copyToCurrentSeries(doc: Doc): Promise<Doc> {
    const today = localIsoDate(new Date());
    const title = str(doc.data.title) || "Untitled";
    const path = uniquePath(this, `Sermons/Current series/${today} ${safeFileName(title)}.md`);
    const { preached: _p, preached_at: _pa, status: _s, church: _c, created: _cr, updated: _u, ...keep } = doc.data;
    const copy: Doc = {
      path,
      rev: "",
      data: { ...keep, title, type: "sermon", status: "in progress", preached: [], church: "", created: today, copied_from: doc.path },
      body: relinkBody(doc.body, dirname(doc.path), dirname(path)),
    };
    return (await this.save(copy)).doc;
  }

  sermons(): Doc[] {
    return [...this.docs.values()].filter((d) => str(d.data.type) === "sermon" && !isReference(d.path) && !isReadwise(d.path));
  }

  /** Wedding and funeral services and notes. */
  occasions(): Doc[] {
    return [...this.docs.values()].filter((d) => isOccasion(d.path) && d.path.endsWith(".md"));
  }

  async createOccasion(title: string, kind: OccasionKind | ""): Promise<Doc> {
    const doc: Doc = {
      path: uniquePath(this, `${OCCASIONS_DIR}/${safeFileName(title || "New note")}.md`),
      rev: "",
      data: { title: title || "New note", type: "occasion", kind: kind || undefined, tags: [], created: localIsoDate(new Date()) },
      body: "",
    };
    return (await this.save(doc)).doc;
  }

  /** Notes made from Readwise highlights, one per book or article. */
  readwise(): Doc[] {
    return [...this.docs.values()].filter((d) => isReadwise(d.path) && d.path.endsWith(".md"));
  }

  /** A path like this one that no note uses yet. */
  freePath(path: string): string {
    return uniquePath(this, path);
  }

  /** Notes kept for reference (templates, calendars, checklists): everything in the Reference folder. */
  reference(): Doc[] {
    return [...this.docs.values()].filter((d) => isReference(d.path) && d.path.endsWith(".md"));
  }

  async createReference(title: string): Promise<Doc> {
    const doc: Doc = {
      path: uniquePath(this, `${REFERENCE_DIR}/${safeFileName(title || "New note")}.md`),
      rev: "",
      data: { title: title || "New note", type: "reference", tags: [], created: localIsoDate(new Date()) },
      body: "",
    };
    return (await this.save(doc)).doc;
  }
}

/** Rewrites relative links and images in Markdown so they still point at the same files from another folder. */
export const REFERENCE_DIR = "Reference";

function orderOf(d: Doc): number {
  const n = Number(str(d.data.order));
  return str(d.data.order) && Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
}

export function isReference(path: string): boolean {
  return path.startsWith(`${REFERENCE_DIR}/`);
}

export const READWISE_DIR = "Readwise";
export const OCCASIONS_DIR = "Weddings and Funerals";

export function isOccasion(path: string): boolean {
  return path.startsWith(`${OCCASIONS_DIR}/`);
}

export type OccasionKind = "wedding" | "funeral" | "other";

const WEDDING_WORDS = /\b(wedding|marriage|married|vows?|bride|groom|rehearsal|union|dearly beloved|husband and wife)\b/i;
const FUNERAL_WORDS = /\b(funeral|memorial|celebration of life|graveside|committal|eulogy|obituary|homegoing|witness to the resurrection|in memory|interment|burial|buried|visitation|death|died|dying)\b/i;

/** Wedding, funeral or other: the note's own `kind`, or a guess from its title and tags. */
export function occasionKind(d: Pick<Doc, "data"> & { body?: string }): OccasionKind {
  const k = str(d.data.kind);
  if (k === "wedding" || k === "funeral" || k === "other") return k;
  const text = [str(d.data.title), list(d.data.tags).join(" ")].join(" ");
  if (FUNERAL_WORDS.test(text)) return "funeral";
  if (WEDDING_WORDS.test(text)) return "wedding";
  // Nothing in the title: look at how the note begins.
  const start = (d.body ?? "").slice(0, 1500);
  if (FUNERAL_WORDS.test(start)) return "funeral";
  if (WEDDING_WORDS.test(start)) return "wedding";
  return "other";
}

export function isReadwise(path: string): boolean {
  return path.startsWith(`${READWISE_DIR}/`);
}

export function relinkBody(md: string, fromDir: string, toDir: string): string {
  if (fromDir === toDir) return md;
  return md.replace(/(\]\()(<[^>]+>|[^)\s]+)/g, (whole, open: string, target: string) => {
    const bare = target.startsWith("<") ? target.slice(1, -1) : target;
    if (/^(?:[a-z][a-z0-9+.-]*:|#|\/)/i.test(bare)) return whole;
    const parts = fromDir ? fromDir.split("/") : [];
    for (const seg of bare.split("/")) {
      if (seg === "..") parts.pop();
      else if (seg !== "." && seg !== "") parts.push(seg);
    }
    return open + linkTarget(relativePath(toDir, parts.join("/")));
  });
}

function uniquePath(lib: Library, path: string): string {
  let p = path;
  for (let n = 2; lib.docs.has(p); n++) p = path.replace(/\.md$/, ` (${n}).md`);
  return p;
}

export function parse(path: string, rev: string, text: string): Doc {
  const { data, body } = readFrontMatter(text);
  if (!data.title) data.title = path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");
  if (!data.type) data.type = isReference(path) ? "reference" : isReadwise(path) ? "readwise" : isOccasion(path) ? "occasion" : path.startsWith("Sermons/") ? "sermon" : path.startsWith("Sermon log/") ? "sermon log" : "note";
  return { path, rev, data, body: body.replace(/^\n/, "") };
}

export function serialize(doc: Doc): string {
  return writeFrontMatter(doc.data) + "\n" + doc.body.replace(/\s*$/, "\n");
}

export function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

export function list(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

export function localIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The coming Sunday (or today, if today is Sunday). */
export function nextSunday(from = new Date()): string {
  const d = new Date(from);
  d.setDate(d.getDate() + ((7 - d.getDay()) % 7));
  return localIsoDate(d);
}

/** Last preached date, or created date, for sorting and display. */
export function docDate(d: Doc): string {
  const p = list(d.data.preached).sort();
  return p[p.length - 1] ?? str(d.data.created) ?? "";
}

export function formatDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}
