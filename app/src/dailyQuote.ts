// A quote a day from Readwise, chosen from highlights about Christianity,
// faith or preaching. The same quote shows all day on every device.

import { localIsoDate, str, type Doc } from "./library";
import { highlightsOf, type FoundHighlight } from "./readwise";

const FAITH =
  /\b(god|god's|jesus|christ|christian\w*|church|gospel|faith\w*|believ\w*|preach\w*|sermon\w*|pulpit|pastor\w*|minist\w*|pray\w*|prayer\w*|grace|holy|spirit|scripture\w*|bible|biblical|theolog\w*|salvation|saviou?r|resurrect\w*|cross|kingdom|disciple\w*|sin|sins|forgive\w*|worship\w*|lord|apostle\w*|prophet\w*|sacrament\w*|baptis\w*|eucharist|communion|incarnat\w*|redeem\w*|redemption|wesley\w*|methodis\w*|hope|mercy)\b/i;

export interface DailyQuote extends FoundHighlight {
  doc: Doc;
}

/** Highlights about faith: the passage itself says so, or it comes from a book about it. */
export function faithQuotes(docs: Doc[]): DailyQuote[] {
  const out: DailyQuote[] = [];
  for (const doc of docs) {
    const source = [str(doc.data.title), str(doc.data.author), ...(Array.isArray(doc.data.tags) ? doc.data.tags : [])].join(" ");
    const faithSource = FAITH.test(source);
    for (const h of highlightsOf(doc.body)) {
      if (h.text.length < 40 || h.text.length > 600) continue;
      if (faithSource || FAITH.test(h.text) || FAITH.test(h.note)) out.push({ ...h, doc });
    }
  }
  return out.sort((a, b) => a.doc.path.localeCompare(b.doc.path) || a.text.localeCompare(b.text));
}

/** Today's quote: picked by the date, so it stays put all day and changes tomorrow. */
export function quoteOfTheDay(docs: Doc[], date = new Date()): DailyQuote | undefined {
  const quotes = faithQuotes(docs);
  if (!quotes.length) return undefined;
  let h = 2166136261;
  for (const c of localIsoDate(date)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return quotes[(h >>> 0) % quotes.length];
}
