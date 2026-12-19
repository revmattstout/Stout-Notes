// Turns Evernote notebooks (parsed ENEX) into the Stout Notes library:
// one Markdown file per sermon, attachments beside them, and the yearly sermon
// log rebuilt as preached dates on each sermon. Pure code: no file system,
// so the web app can run the same import in the browser.

import type { EnexNote, EnexResource } from "./enex.js";
import { enmlToMarkdown, MEDIA_SCHEME } from "./enml.js";
import { findScripture } from "./scripture.js";
import { findDate } from "./dates.js";
import { writeFrontMatter } from "./frontmatter.js";
import {
  PathAllocator,
  basename,
  dirname,
  extensionForMime,
  linkTarget,
  relativePath,
  safeFileName,
} from "./paths.js";

/**
 * What a notebook holds:
 * - current: sermons being written now (the current series)
 * - archive: sermons already preached
 * - log: the sermon log, one note per year linking each Sunday to a sermon
 * - other: any other notes, kept under Notes/<notebook name>/
 */
export type NotebookRole = "current" | "archive" | "log" | "other";

export interface NotebookInput {
  name: string;
  role: NotebookRole;
  notes: EnexNote[];
}

export interface OutputFile {
  path: string;
  data: string | Uint8Array;
}

export interface LogEntry {
  date: string;
  /** The words in the log line that name the sermon (link text or the line). */
  text: string;
  logNote: string;
  matchedPath?: string;
  how?: "exact title" | "close title" | "same link";
  /** The church, from the log note's title ("Mosaic UMC 2026" → "Mosaic UMC"). */
  church?: string;
  /** The bold series heading this line sits under in the log, if any. */
  series?: string;
  /** The italic line just under that heading, if any. */
  seriesDescription?: string;
}

export interface ImportReport {
  sermons: number;
  otherNotes: number;
  attachments: number;
  logEntries: LogEntry[];
  /** Archive sermons that no log entry pointed to; they keep their created date. */
  archiveWithoutLogDate: string[];
  withoutScripture: string[];
  missingAttachments: { note: string; hash: string }[];
  /** Attachments deliberately not imported (for example, over the size limit). */
  leftOut: { note: string; name: string; size: number }[];
  warnings: string[];
}

export interface ImportResult {
  files: OutputFile[];
  report: ImportReport;
}

/** What the planner needs to know about a note: everything but its body and attachments. */
export interface NoteMeta {
  title: string;
  created?: Date;
  updated?: Date;
  tags: string[];
  sourceUrl?: string;
}

interface Item {
  note: NoteMeta;
  role: Exclude<NotebookRole, "log">;
  notebook: string;
  preached: Set<string>;
  /** Each log line that named this note, for its church and series. */
  logHits: LogEntry[];
  scripture?: string;
  path?: string;
}

const SERMON_ROOT = "Sermons";
const LOG_DIR = "Sermon log";
const NOTES_DIR = "Notes";

export interface PlanInput {
  name: string;
  role: NotebookRole;
  /** For "log" notebooks, full notes; for the rest, metadata is enough. */
  notes: (NoteMeta | EnexNote)[];
}

/**
 * Where every note will go, decided before any body is converted. Large
 * exports are read twice: once for titles and dates (to build this plan and
 * match the sermon log), and once to write each note.
 */
export class ImportPlan {
  readonly report: ImportReport = {
    sermons: 0,
    otherNotes: 0,
    attachments: 0,
    logEntries: [],
    archiveWithoutLogDate: [],
    withoutScripture: [],
    missingAttachments: [],
    warnings: [],
    leftOut: [],
  };
  /** items[i][j] is note j of non-log notebook i, in input order. */
  private items: Item[][] = [];
  private alloc = new PathAllocator();
  private matcher: TitleMatcher;
  private logs: { note: EnexNote; md: string; year?: number; church: string; entries: LogEntry[] }[] = [];

  constructor(notebooks: PlanInput[]) {
    const logNotes: EnexNote[] = [];
    for (const nb of notebooks) {
      if (nb.role === "log") {
        logNotes.push(...(nb.notes as EnexNote[]));
        this.items.push([]);
        continue;
      }
      const role = nb.role;
      this.items.push(nb.notes.map((note) => ({ note, role, notebook: nb.name, preached: new Set<string>(), logHits: [] })));
    }
    this.matcher = new TitleMatcher(this.items.flat());

    // Read the sermon log and record each Sunday on the sermon it names.
    const matched: { entry: LogEntry; item: Item }[] = [];
    for (const note of logNotes) {
      const md = enmlToMarkdown(note.content).replace(/!\[[^\]]*\]\(stout-media:[0-9a-f]*\)/g, "");
      const year = logYear(note);
      const church = churchOf(note.title);
      const entries: LogEntry[] = [];
      for (const e of parseLog(md, year, note.title)) {
        if (church) e.entry.church = church;
        entries.push(e.entry);
        const hit = this.matcher.match(e.text, e.href, e.date);
        if (hit) {
          hit.item.preached.add(e.date);
          hit.item.logHits.push(e.entry);
          e.entry.how = hit.how;
          matched.push({ entry: e.entry, item: hit.item });
        }
        this.report.logEntries.push(e.entry);
      }
      this.logs.push({ note, md, year, church, entries });
    }

    // Decide where every note goes now that preached dates are known.
    for (const item of this.items.flat()) {
      const dates = [...item.preached].sort();
      const fileDate = dates[0] ?? isoDate(item.note.created) ?? "undated";
      const folder =
        item.role === "current"
          ? `${SERMON_ROOT}/Current series`
          : item.role === "archive"
            ? `${SERMON_ROOT}/Archive/${fileDate === "undated" ? "Undated" : fileDate.slice(0, 4)}`
            : `${NOTES_DIR}/${safeFileName(item.notebook)}`;
      const name = item.role === "other" ? safeFileName(item.note.title) : `${fileDate} ${safeFileName(item.note.title)}`;
      item.path = this.alloc.take(`${folder}/${name}.md`);
    }
    for (const m of matched) m.entry.matchedPath = m.item.path;
  }

  /** Path that note j of notebook i will be written to. */
  pathOf(notebook: number, note: number): string | undefined {
    return this.items[notebook]?.[note]?.path;
  }

  /**
   * Converts one note. Returns its Markdown file and where each attachment
   * goes; the caller writes the attachment bytes (from memory or a temp file).
   * `leftOut` names attachments the caller chose not to keep (e.g. too large).
   */
  renderNote(
    notebook: number,
    index: number,
    note: EnexNote,
    leftOut: Set<string> = new Set(),
  ): { file: OutputFile; attachments: { path: string; resource: EnexResource }[] } {
    const item = this.items[notebook]?.[index];
    if (!item?.path) throw new Error(`Note ${index} of notebook ${notebook} was not in the plan.`);
    const path = item.path;
    const { body, attachments } = placeAttachments(enmlToMarkdown(note.content), note.resources, path, this.alloc, this.report, leftOut);
    this.report.attachments += attachments.length;

    const linked = rewriteNoteLinks(body, dirname(path), this.matcher);
    const isSermon = item.role !== "other";
    // Church: every church the log says it was preached at, oldest first.
    // Series: from the most recent time it was preached.
    const hits = [...item.logHits].sort((a, b) => a.date.localeCompare(b.date));
    const church = [...new Set(hits.map((h) => h.church).filter((c): c is string => !!c))].join(", ");
    const latest = hits.filter((h) => h.series).at(-1);
    if (isSermon) {
      item.scripture = findScripture(note.title) ?? findScripture(body.slice(0, 600));
      this.report.sermons++;
      if (!item.scripture) this.report.withoutScripture.push(path);
      if (item.role === "archive" && item.preached.size === 0) this.report.archiveWithoutLogDate.push(path);
    } else {
      this.report.otherNotes++;
    }

    const fm = writeFrontMatter({
      title: note.title,
      type: isSermon ? "sermon" : "note",
      status: isSermon ? (item.role === "current" ? "in progress" : "preached") : undefined,
      preached: isSermon ? [...item.preached].sort() : undefined,
      scripture: isSermon ? (item.scripture ?? "") : undefined,
      series: isSermon ? (latest?.series ?? "") : undefined,
      series_description: isSermon && latest?.seriesDescription ? latest.seriesDescription : undefined,
      church: isSermon ? church : undefined,
      tags: note.tags,
      created: isoDate(note.created),
      updated: isoDate(note.updated),
      source_url: note.sourceUrl,
      evernote_notebook: item.notebook,
    });
    return { file: { path, data: fm + "\n" + linked }, attachments };
  }

  /** The log notes (links pointing at the new files) and the import report. */
  finish(): OutputFile[] {
    const files: OutputFile[] = [];
    for (const pl of this.logs) {
      const name = pl.year && pl.church ? `${pl.year} ${pl.church}` : pl.year ? String(pl.year) : pl.note.title;
      const path = this.alloc.take(`${LOG_DIR}/${safeFileName(name)}.md`);
      const body = rewriteNoteLinks(pl.md, LOG_DIR, this.matcher);
      // One list entry per dated log line, so the app can group each Sunday
      // under its church and series (guest preachers included).
      const series = [...new Map(pl.entries.filter((e) => e.series).map((e) => [e.series!, e.seriesDescription ?? ""])).entries()];
      const fm = writeFrontMatter({
        title: pl.note.title,
        type: "sermon log",
        year: pl.year ? String(pl.year) : undefined,
        church: pl.church || undefined,
        dates: pl.entries.map((e) => e.date),
        date_series: pl.entries.map((e) => e.series ?? ""),
        date_text: pl.entries.map((e) => e.text),
        series_names: series.map(([n]) => n),
        series_descriptions: series.map(([, d]) => d),
        created: isoDate(pl.note.created),
        updated: isoDate(pl.note.updated),
      });
      files.push({ path, data: fm + "\n" + body });
    }
    files.push({ path: "Import report.md", data: renderReport(this.report) });
    return files;
  }
}

/** Imports notebooks held in memory (the browser path, for exports up to a few hundred MB). */
export function importLibrary(notebooks: NotebookInput[]): ImportResult {
  const plan = new ImportPlan(notebooks);
  const files: OutputFile[] = [];
  notebooks.forEach((nb, i) => {
    if (nb.role === "log") return;
    nb.notes.forEach((note, j) => {
      const { file, attachments } = plan.renderNote(i, j, note);
      files.push(...attachments.map((a) => ({ path: a.path, data: a.resource.data })), file);
    });
  });
  files.push(...plan.finish());
  return { files, report: plan.report };
}

// ---------------------------------------------------------------- sermon log

interface ParsedEntry {
  date: string;
  text: string;
  href?: string;
  entry: LogEntry;
}

/** "Mosaic UMC 2026" → "Mosaic UMC"; "VSU Wesley Fall 2025" → "VSU Wesley". */
export function churchOf(logTitle: string): string {
  return logTitle
    .replace(/\b(?:19|20)\d{2}\b/g, " ")
    .replace(/\b(?:spring|summer|fall|autumn|winter)\b/gi, " ")
    .replace(/\b(?:sermon|preaching)\s+log\b/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–—:|,]+|[\s\-–—:|,]+$/g, "")
    .trim();
}

function logYear(note: EnexNote): number | undefined {
  const m = /\b(19|20)\d{2}\b/.exec(note.title);
  if (m) return Number(m[0]);
  return note.created?.getUTCFullYear();
}

const MD_LINK = /\[([^\]]+)\]\(<?([^)>\s]+)>?\)/g;

/**
 * Reads a log note line by line. A line with a date and a link records that
 * sermon on that date. A link on a line with no date takes the date from the
 * line just above it (some logs put the date on its own line). A dated line
 * with no link is tried as a plain sermon title.
 */
export function parseLog(md: string, year: number | undefined, logTitle: string): ParsedEntry[] {
  const out: ParsedEntry[] = [];
  const fallbackYear = year ?? new Date().getUTCFullYear();
  let pendingDate: string | undefined;
  let series: string | undefined;
  let seriesDescription: string | undefined;
  let afterHeading = false;
  const tag = <T extends LogEntry>(e: T): T => {
    if (series) e.series = series;
    if (series && seriesDescription) e.seriesDescription = seriesDescription;
    return e;
  };
  for (const rawLine of md.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    // A line that is all bold starts a series ("**Living Hope**"); an all-italic
    // line right under it describes the series.
    const heading = /^(?:\*\*|__)([^*_]+?)(?:\*\*|__)$/.exec(line);
    if (heading && !findDate(heading[1], fallbackYear)) {
      series = cleanTitle(heading[1]) || undefined;
      seriesDescription = undefined;
      afterHeading = true;
      pendingDate = undefined;
      continue;
    }
    const italic = /^[*_]([^*_]+?)[*_]$/.exec(line);
    if (italic && afterHeading) {
      seriesDescription = italic[1].trim();
      afterHeading = false;
      continue;
    }
    afterHeading = false;
    const plain = line.replace(MD_LINK, (_m, t: string) => t);
    const links = [...line.matchAll(MD_LINK)].map((m) => ({ text: m[1], href: m[2] }));

    // Look for the date outside the link text, so a title like "1/2 of the Gospel" can't fool it.
    const outside = line.replace(MD_LINK, " ");
    const found = findDate(outside, fallbackYear);
    const date = found?.date ?? pendingDate;

    if (links.length && date) {
      for (const l of links) {
        const text = cleanTitle(l.text);
        if (!text) continue;
        out.push({ date, text, href: l.href, entry: tag({ date, text, logNote: logTitle }) });
      }
      pendingDate = undefined;
    } else if (found) {
      const rest = cleanTitle(
        outside.slice(0, found.index) + " " + outside.slice(found.index + found.length),
      );
      if (rest && /[A-Za-z]{3}/.test(rest)) {
        out.push({ date: found.date, text: rest, entry: tag({ date: found.date, text: rest, logNote: logTitle }) });
        pendingDate = undefined;
      } else {
        pendingDate = found.date;
      }
    } else if (!plain) {
      pendingDate = undefined;
    }
  }
  return out;
}

function cleanTitle(s: string): string {
  return s
    .replace(/[*_~`]/g, "")
    .replace(/^[\s\-–—:|.,)(]+|[\s\-–—:|.,(]+$/g, "")
    .replace(/^(?:sun(?:day)?|wed(?:nesday)?)\b[\s,:-]*/i, "")
    .trim();
}

// ---------------------------------------------------------------- matching

function normalizeTitle(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’‘`]/g, "'")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function shortTitle(s: string): string {
  return normalizeTitle(s.replace(/\([^)]*\)|\[[^\]]*\]/g, " "));
}

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) {
    const g = s.slice(i, i + 2);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const A = bigrams(a);
  const B = bigrams(b);
  let overlap = 0;
  for (const [g, n] of A) overlap += Math.min(n, B.get(g) ?? 0);
  return (2 * overlap) / (a.length - 1 + (b.length - 1));
}

class TitleMatcher {
  private byTitle = new Map<string, Item[]>();
  /** Titles without their bracketed parts, e.g. "Love Is Patient (1 Cor. 13)" -> "love is patient". */
  private byShortTitle = new Map<string, Item[]>();
  private byHref = new Map<string, Item>();

  constructor(private items: Item[]) {
    for (const item of items) {
      for (const [map, key] of [
        [this.byTitle, normalizeTitle(item.note.title)],
        [this.byShortTitle, shortTitle(item.note.title)],
      ] as const) {
        const list = map.get(key) ?? [];
        list.push(item);
        map.set(key, list);
      }
    }
  }

  match(text: string, href?: string, onDate?: string): { item: Item; how: LogEntry["how"] } | undefined {
    const linkKey = href ? evernoteNoteKey(href) : undefined;
    if (linkKey && this.byHref.has(linkKey)) return { item: this.byHref.get(linkKey)!, how: "same link" };

    const key = normalizeTitle(text);
    let found: { item: Item; how: LogEntry["how"] } | undefined;
    const exact = this.byTitle.get(key);
    const short = this.byShortTitle.get(shortTitle(text));
    if (exact?.length) {
      found = { item: pickByDate(exact, onDate), how: "exact title" };
    } else if (short?.length && shortTitle(text).length >= 6) {
      found = { item: pickByDate(short, onDate), how: "close title" };
    } else if (key.length >= 4) {
      let best: Item | undefined;
      let bestScore = 0;
      let runnerUp = 0;
      for (const [k, list] of this.byTitle) {
        const score = similarity(key, k);
        if (score > bestScore) {
          runnerUp = bestScore;
          bestScore = score;
          best = pickByDate(list, onDate);
        } else if (score > runnerUp) runnerUp = score;
      }
      // Only accept a close match that clearly beats every other title.
      if (best && bestScore >= 0.85 && bestScore - runnerUp >= 0.05) found = { item: best, how: "close title" };
    }
    if (found && linkKey) this.byHref.set(linkKey, found.item);
    return found;
  }

  /** Path for a note link inside a note body, or undefined to leave it as is. */
  pathForLink(text: string, href: string): string | undefined {
    if (!evernoteNoteKey(href)) return undefined;
    return this.match(text, href)?.item.path;
  }
}

/** When two sermons share a title, prefer the one written closest before the date it was preached. */
function pickByDate(list: Item[], onDate?: string): Item {
  if (list.length === 1 || !onDate) return list[0];
  const target = Date.parse(onDate);
  let best = list[0];
  let bestGap = Infinity;
  for (const it of list) {
    const created = it.note.created?.getTime();
    if (created === undefined) continue;
    const gap = target - created;
    const score = gap >= 0 ? gap : Math.abs(gap) * 10;
    if (score < bestGap) {
      bestGap = score;
      best = it;
    }
  }
  return best;
}

/** Note links look like evernote:///view/123/s1/<guid>/<guid>/ or https://www.evernote.com/shard/s1/nl/123/<guid>. */
export function evernoteNoteKey(href: string): string | undefined {
  if (/^evernote:/i.test(href)) {
    const guid = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(href)?.[1];
    return guid ? guid.toLowerCase() : href;
  }
  if (/^https?:\/\/(www\.)?evernote\.com\/(shard|l)\//i.test(href)) {
    const guid = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(href)?.[1];
    return guid ? guid.toLowerCase() : href;
  }
  return undefined;
}

function rewriteNoteLinks(md: string, fromDir: string, matcher: TitleMatcher): string {
  return md.replace(MD_LINK, (whole, text: string, href: string) => {
    const target = matcher.pathForLink(cleanTitle(text), href);
    return target ? `[${text}](${linkTarget(relativePath(fromDir, target))})` : whole;
  });
}

// ---------------------------------------------------------------- attachments

function placeAttachments(
  markdown: string,
  resources: EnexResource[],
  path: string,
  alloc: PathAllocator,
  report: ImportReport,
  leftOut: Set<string>,
): { body: string; attachments: { path: string; resource: EnexResource }[] } {
  const dir = `${dirname(path)}/attachments/${basename(path, ".md")}`;
  const byHash = new Map<string, { res: EnexResource; path: string }>();
  const skipped = new Map<string, EnexResource>();
  const attachments: { path: string; resource: EnexResource }[] = [];
  resources.forEach((res, i) => {
    if (byHash.has(res.hash) || skipped.has(res.hash)) return;
    const name = safeFileName(res.fileName ?? `attachment ${i + 1}.${extensionForMime(res.mime)}`);
    if (leftOut.has(res.hash)) {
      skipped.set(res.hash, res);
      report.leftOut.push({ note: path, name, size: res.size ?? res.data.length });
      return;
    }
    const p = alloc.take(`${dir}/${name}`);
    byHash.set(res.hash, { res, path: p });
    attachments.push({ path: p, resource: res });
  });

  const used = new Set<string>();
  let body = markdown.replace(/!\[[^\]]*\]\(stout-media:([0-9a-f]*)\)/g, (_m, hash: string) => {
    const left = skipped.get(hash);
    if (left) return `*[Attachment left out of the import: ${safeFileName(left.fileName ?? left.mime)}]*`;
    const hit = byHash.get(hash);
    if (!hit) {
      report.missingAttachments.push({ note: path, hash });
      return "*[Missing attachment]*";
    }
    used.add(hash);
    const label = basename(hit.path);
    const target = linkTarget(relativePath(dirname(path), hit.path));
    return hit.res.mime.startsWith("image/") ? `![${label}](${target})` : `[${label}](${target})`;
  });
  if (body.includes(MEDIA_SCHEME)) report.warnings.push(`${path}: an attachment reference could not be converted.`);

  const unused = [...byHash.entries()].filter(([h]) => !used.has(h));
  if (unused.length) {
    body =
      body.trimEnd() +
      "\n\n## Attachments\n\n" +
      unused
        .map(([, a]) => `- [${basename(a.path)}](${linkTarget(relativePath(dirname(path), a.path))})`)
        .join("\n") +
      "\n";
  }
  return { body, attachments };
}

// ---------------------------------------------------------------- helpers

function isoDate(d?: Date): string | undefined {
  return d ? d.toISOString().slice(0, 10) : undefined;
}

function renderReport(r: ImportReport): string {
  const matched = r.logEntries.filter((e) => e.matchedPath);
  const unmatched = r.logEntries.filter((e) => !e.matchedPath);
  const close = matched.filter((e) => e.how === "close title");
  const lines = [
    "# Evernote import report",
    "",
    `- Sermons imported: ${r.sermons}`,
    `- Other notes imported: ${r.otherNotes}`,
    `- Attachments saved: ${r.attachments}`,
    `- Sermon log entries: ${r.logEntries.length} (${matched.length} matched to a sermon, ${unmatched.length} not matched)`,
    "",
  ];
  const section = (title: string, intro: string, rows: string[]) => {
    if (!rows.length) return;
    lines.push(`## ${title} (${rows.length})`, "", intro, "", ...rows, "");
  };
  section(
    "Log entries with no matching sermon",
    "These Sundays are in the sermon log, but no imported sermon has that title. Add the date to the right sermon's `preached` list by hand.",
    unmatched.map((e) => `- ${e.date}: ${e.text} (log: ${e.logNote})`),
  );
  section(
    "Log entries matched by a similar title",
    "Worth a quick check that each points at the right sermon.",
    close.map((e) => `- ${e.date}: \"${e.text}\" → ${e.matchedPath}`),
  );
  section(
    "Archived sermons with no date in the log",
    "Their file names use the date the note was created instead.",
    r.archiveWithoutLogDate.map((p) => `- ${p}`),
  );
  section(
    "Sermons with no scripture passage found",
    "No passage was found in the title or opening lines; fill in `scripture` when convenient.",
    r.withoutScripture.map((p) => `- ${p}`),
  );
  section(
    "Missing attachments",
    "The note refers to an attachment that was not in the export.",
    r.missingAttachments.map((m) => `- ${m.note}`),
  );
  section(
    "Attachments left out",
    "These were not imported (for example, larger than the size limit). They are still in Evernote and in the export file.",
    r.leftOut.map((l) => `- ${l.note}: ${l.name} (${Math.round(l.size / 1e6)} MB)`),
  );
  section("Other warnings", "", r.warnings.map((w) => `- ${w}`));
  return lines.join("\n");
}
