// Brings Readwise highlights into the library: one note per book or article, in the Readwise folder.
// Uses Readwise's export API (https://readwise.io/api_deets) with the person's own access token,
// straight from the browser, so the token never leaves their device except to go to Readwise.

import { safeFileName } from "../../src/paths";
import { getPref, setPref } from "./prefs";
import { READWISE_DIR, formatDate, isReadwise, list, str, type Doc, type Library } from "./library";

export { READWISE_DIR, isReadwise };
const TOKEN_KEY = "stout-notes:readwise-token";
const API = "https://readwise.io/api/v2";
/** Everything above this heading is the person's own writing and survives a sync. */
export const HIGHLIGHTS_HEADING = "## Highlights";

export interface RwHighlight {
  id: number;
  text: string;
  note?: string | null;
  location?: number | null;
  location_type?: string | null;
  highlighted_at?: string | null;
  updated_at?: string | null;
  url?: string | null;
  readwise_url?: string | null;
  is_deleted?: boolean;
  tags?: { name: string }[];
}

export interface RwBook {
  user_book_id: number;
  title: string;
  readable_title?: string;
  author?: string | null;
  category?: string | null;
  source?: string | null;
  source_url?: string | null;
  unique_url?: string | null;
  cover_image_url?: string | null;
  readwise_url?: string | null;
  book_tags?: { name: string }[];
  highlights: RwHighlight[];
}

export function readwiseToken(): string {
  return getPref(TOKEN_KEY) ?? "";
}

export function setReadwiseToken(token: string | null) {
  setPref(TOKEN_KEY, token ? token.trim() : null);
}

async function call(token: string, path: string): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, { headers: { Authorization: `Token ${token}` } });
  } catch {
    throw new Error("Could not reach Readwise. Check your internet connection and try again.");
  }
  if (res.status === 401 || res.status === 403) throw new Error("Readwise didn't accept the access token. Copy it again from readwise.io/access_token.");
  return res;
}

/** True if Readwise accepts the token. */
export async function checkToken(token: string): Promise<boolean> {
  const res = await call(token, "/auth/");
  return res.status === 204;
}

/** Reads every page of the export, waiting out Readwise's rate limit when asked to. */
export async function fetchExport(token: string, opts: { updatedAfter?: string; ids?: number[] } = {}): Promise<RwBook[]> {
  const books: RwBook[] = [];
  let cursor: string | undefined;
  do {
    const q = new URLSearchParams();
    if (opts.updatedAfter) q.set("updatedAfter", opts.updatedAfter);
    if (opts.ids?.length) q.set("ids", opts.ids.join(","));
    if (cursor) q.set("pageCursor", cursor);
    const res = await call(token, `/export/?${q}`);
    if (res.status === 429) {
      const wait = Number(res.headers.get("Retry-After")) || 60;
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    if (!res.ok) throw new Error(`Readwise answered ${res.status}. Try again in a minute.`);
    const page = (await res.json()) as { results: RwBook[]; nextPageCursor?: string | null };
    books.push(...page.results);
    cursor = page.nextPageCursor ?? undefined;
  } while (cursor);
  return books;
}

function locationLabel(h: RwHighlight): string {
  if (h.location == null || h.location_type === "order" || h.location_type === "time_offset") return "";
  const kind = h.location_type === "page" ? "Page" : "Location";
  return `${kind} ${h.location}`;
}

/** Keeps a highlight's text from breaking out of its quote. */
function quote(text: string): string {
  return text
    .trim()
    .split(/\r?\n/)
    .map((l) => `> ${l}`.trimEnd())
    .join("\n");
}

/** The note for one book: front matter, then the person's own notes, then every highlight in reading order. */
export function renderBook(book: RwBook, existing?: Doc): Pick<Doc, "data" | "body"> {
  const highlights = book.highlights
    .filter((h) => !h.is_deleted && h.text?.trim())
    .sort((a, b) => (a.location ?? 0) - (b.location ?? 0) || str(a.highlighted_at).localeCompare(str(b.highlighted_at)));
  const updated = book.highlights.map((h) => str(h.updated_at)).sort().pop() ?? "";
  const title = book.readable_title || book.title || "Untitled";

  const parts = highlights.map((h) => {
    const lines = [quote(h.text)];
    if (h.note?.trim()) lines.push("", `**Note:** ${h.note.trim()}`);
    const meta = [
      locationLabel(h),
      h.highlighted_at ? formatDate(h.highlighted_at.slice(0, 10)) : "",
      (h.tags ?? []).map((t) => `#${t.name}`).join(" "),
    ].filter(Boolean);
    const link = h.readwise_url ? ` · [Open in Readwise](${h.readwise_url})` : "";
    if (meta.length || link) lines.push("", `*${meta.join(" · ") || "Highlight"}*${link}`);
    return lines.join("\n");
  });

  const own = existing ? ownNotes(existing.body) : "";
  const head = [
    book.author ? `**${book.author}**` : "",
    book.source_url ? `[Original source](${book.source_url})` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const body = [
    own || head,
    `${HIGHLIGHTS_HEADING}`,
    parts.length ? parts.join("\n\n---\n\n") : "_No highlights yet._",
  ]
    .filter(Boolean)
    .join("\n\n");

  return {
    data: {
      ...(existing?.data ?? {}),
      title,
      type: "readwise",
      author: book.author ?? "",
      category: book.category ?? "",
      source_url: book.source_url ?? "",
      readwise_url: book.readwise_url ?? "",
      cover: book.cover_image_url ?? "",
      tags: (book.book_tags ?? []).map((t) => t.name),
      highlights: String(highlights.length),
      readwise_id: String(book.user_book_id),
      readwise_updated: updated || str(existing?.data.readwise_updated),
      created: str(existing?.data.created) || new Date().toISOString().slice(0, 10),
    },
    body: body + "\n",
  };
}

/** What the person wrote above the highlights. */
export function ownNotes(body: string): string {
  const i = body.indexOf(HIGHLIGHTS_HEADING);
  return (i < 0 ? "" : body.slice(0, i)).trim();
}

export interface SyncResult {
  books: number;
  created: number;
  updated: number;
}

/**
 * Brings the library up to date with Readwise. The first sync reads everything; later
 * ones ask only for books with highlights changed since the newest one already here,
 * then fetch those books whole so their notes come out complete.
 */
export async function syncReadwise(lib: Library, token: string, progress: (msg: string) => void = () => undefined): Promise<SyncResult> {
  const notes = lib.readwise();
  const byId = new Map(notes.map((d) => [str(d.data.readwise_id), d]));
  const since = notes.map((d) => str(d.data.readwise_updated)).sort().pop();

  progress("Asking Readwise for your highlights…");
  let books = await fetchExport(token, since ? { updatedAfter: since } : {});
  if (since && books.length) {
    const ids = books.map((b) => b.user_book_id);
    books = [];
    for (let i = 0; i < ids.length; i += 100) {
      progress(`Reading ${Math.min(i + 100, ids.length)} of ${ids.length} books…`);
      books.push(...(await fetchExport(token, { ids: ids.slice(i, i + 100) })));
    }
  }

  const result: SyncResult = { books: books.length, created: 0, updated: 0 };
  for (const [n, book] of books.entries()) {
    progress(`Saving ${n + 1} of ${books.length}: ${book.readable_title || book.title}`);
    const existing = byId.get(String(book.user_book_id));
    const { data, body } = renderBook(book, existing);
    if (existing) {
      if (existing.body.trim() === body.trim() && list(existing.data.tags).join() === list(data.tags).join() && str(existing.data.highlights) === str(data.highlights)) continue;
      await lib.save({ ...existing, data, body });
      result.updated++;
    } else {
      const path = lib.freePath(`${READWISE_DIR}/${safeFileName(str(data.title)).slice(0, 120) || "Untitled"}.md`);
      await lib.save({ path, rev: "", data, body });
      result.created++;
    }
  }
  return result;
}

const LAST_SYNC_KEY = "stout-notes:readwise-last-sync";
/** How often the app syncs Readwise on its own. */
export const AUTO_SYNC_MS = 24 * 60 * 60 * 1000;

/** When this device last finished a Readwise sync (ms since 1970), or 0. */
export function lastReadwiseSync(): number {
  return Number(getPref(LAST_SYNC_KEY)) || 0;
}

export function readwiseSyncDue(now = Date.now()): boolean {
  return now - lastReadwiseSync() >= AUTO_SYNC_MS;
}

let running: Promise<SyncResult> | undefined;

/** Runs one sync at a time; a second call while one is running waits for that one. */
export function runReadwiseSync(lib: Library, token: string, progress?: (msg: string) => void): Promise<SyncResult> {
  running ??= syncReadwise(lib, token, progress)
    .then((r) => {
      setPref(LAST_SYNC_KEY, String(Date.now()));
      return r;
    })
    .finally(() => {
      running = undefined;
    });
  return running;
}

/**
 * Syncs in the background when it has been 24 hours since the last sync on this device.
 * Called once the library has loaded, when the app comes back to the front, and hourly while open.
 */
export async function autoSyncReadwise(lib: Library): Promise<void> {
  const token = readwiseToken();
  if (!token || running || !readwiseSyncDue() || lib.status.kind !== "idle" || !lib.docs.size) return;
  try {
    await runReadwiseSync(lib, token);
  } catch {
    /* tried again at the next check; the Readwise tab shows errors when synced by hand */
  }
}

export interface FoundHighlight {
  /** The highlighted passage, as plain text. */
  text: string;
  /** Your note on it, if any. */
  note: string;
  /** Where it is in the source and when, e.g. "Page 12 · Mar 3, 2024". */
  meta: string;
}

/** Every highlight in a Readwise note, as plain text. */
export function highlightsOf(body: string): FoundHighlight[] {
  const at = body.indexOf(HIGHLIGHTS_HEADING);
  if (at < 0) return [];
  return body
    .slice(at + HIGHLIGHTS_HEADING.length)
    .split(/\n\s*---\s*\n/)
    .map((block) => {
      const lines = block.trim().split("\n");
      const text = lines.filter((l) => /^>/.test(l)).map((l) => l.replace(/^>\s?/, "")).join("\n").trim();
      const note = (lines.find((l) => l.startsWith("**Note:**")) ?? "").replace(/^\*\*Note:\*\*\s*/, "");
      const metaLine = lines.find((l) => /^\*[^*].*\*/.test(l)) ?? "";
      const meta = metaLine.replace(/\s*·\s*\[Open in Readwise\]\([^)]*\)/, "").replace(/^\*|\*$/g, "").replace(/^Highlight$/, "");
      return { text, note, meta };
    })
    .filter((h) => h.text);
}

/** The highlights whose passage or note contains the search words. */
export function matchingHighlights(body: string, q: string): FoundHighlight[] {
  const needle = q.trim().toLowerCase();
  if (!needle) return [];
  return highlightsOf(body).filter((h) => `${h.text}\n${h.note}`.toLowerCase().includes(needle));
}

/** A highlight ready to paste elsewhere: the quote, then "— Author, Book title". */
export function quoteWithSource(text: string, data: Record<string, unknown>): string {
  const by = [data.author, data.title].map((v) => (typeof v === "string" ? v.trim() : "")).filter(Boolean);
  return by.length ? `${text}\n— ${by.join(", ")}` : text;
}
