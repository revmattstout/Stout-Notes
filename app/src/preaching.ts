// Each time a sermon was preached: the date, and the church it was preached at.
// Stored as two parallel lists in the front matter, `preached` (dates) and `preached_at`
// (churches). A date with no church of its own falls back to the sermon's Church field,
// and either may name two churches with a comma ("Mosaic UMC, Salem/Ray City") when the
// sermon was preached at both that day.

import type { FrontMatter } from "../../src/frontmatter";
import { list, str, type Doc } from "./library";

export interface Preaching {
  date: string;
  /** The church for this date as written on the sermon; blank means "see the Church field". */
  church: string;
}

/** Every time the sermon was preached, in date order. */
export function preachings(data: FrontMatter): Preaching[] {
  const dates = list(data.preached);
  const at = list(data.preached_at);
  return dates
    .map((date, i) => ({ date, church: (at[i] ?? "").trim() }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

function store(data: FrontMatter, all: Preaching[]): FrontMatter {
  const sorted = [...all].sort((a, b) => a.date.localeCompare(b.date));
  const out: FrontMatter = { ...data, preached: sorted.map((p) => p.date) };
  if (sorted.some((p) => p.church)) out.preached_at = sorted.map((p) => p.church);
  else delete out.preached_at;
  return out;
}

/** Adds (or updates) one preaching. */
export function withPreaching(data: FrontMatter, date: string, church: string): FrontMatter {
  const rest = preachings(data).filter((p) => p.date !== date);
  return store(data, [...rest, { date, church: church.trim() }]);
}

/** Changes the date or church of the preaching on `date`. */
export function editPreaching(data: FrontMatter, date: string, next: Preaching): FrontMatter {
  const rest = preachings(data).filter((p) => p.date !== date && p.date !== next.date);
  return store(data, [...rest, { date: next.date, church: next.church }]);
}

export function withoutPreaching(data: FrontMatter, date: string): FrontMatter {
  return store(
    data,
    preachings(data).filter((p) => p.date !== date),
  );
}

/** The churches a sermon was preached at on a date: that date's church, else its Church field, split at commas. */
export function churchesOn(doc: Doc, date: string): string[] {
  const own = preachings(doc.data).find((p) => p.date === date)?.church;
  return (own || str(doc.data.church))
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean);
}

/** Every church named on any sermon, for suggestions. Most used first. */
export function knownChurches(docs: Doc[]): string[] {
  const count = new Map<string, number>();
  for (const d of docs)
    for (const p of preachings(d.data))
      for (const c of churchesOn(d, p.date)) count.set(c, (count.get(c) ?? 0) + 1);
  for (const d of docs)
    for (const c of str(d.data.church).split(",").map((x) => x.trim()).filter(Boolean)) if (!count.has(c)) count.set(c, 0);
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([c]) => c);
}
