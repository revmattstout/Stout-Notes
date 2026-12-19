// Finds dates the way a person writes them in a sermon log:
// "1/5", "1/5/20" (slashes only, so verse refs like 3.16 are not dates), "01/05/2020", "Jan 5", "January 5th, 2020", "5 January", "2020-01-05".

const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];
const MONTH_RE = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";

function monthIndex(name: string): number {
  const n = name.toLowerCase().replace(/\./g, "");
  return MONTHS.findIndex((m) => m.startsWith(n.slice(0, 3)));
}

export interface FoundDate {
  /** ISO date, YYYY-MM-DD. */
  date: string;
  /** Where the date text sits in the line, so the rest of the line can be read as a title. */
  index: number;
  length: number;
}

function iso(y: number, m: number, d: number): string | undefined {
  if (m < 0 || m > 11 || d < 1 || d > 31) return undefined;
  const dt = new Date(Date.UTC(y, m, d));
  if (dt.getUTCMonth() !== m) return undefined; // e.g. Feb 30
  return dt.toISOString().slice(0, 10);
}

function fullYear(y: string | undefined, fallback: number): number {
  if (!y) return fallback;
  const n = Number(y);
  return y.length <= 2 ? 2000 + n : n;
}

/**
 * Returns the first date in a line of text. A date without a year takes
 * `defaultYear` (the year of the log note it came from).
 */
export function findDate(line: string, defaultYear: number): FoundDate | undefined {
  const patterns: [RegExp, (m: RegExpExecArray) => string | undefined][] = [
    [/(?<!\d)(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/, (m) => iso(Number(m[1]), Number(m[2]) - 1, Number(m[3]))],
    [
      /(?<![\d/:])(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?(?![\d/])/,
      (m) => iso(fullYear(m[3], defaultYear), Number(m[1]) - 1, Number(m[2])),
    ],
    [
      new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4}))?`, "i"),
      (m) => iso(fullYear(m[3], defaultYear), monthIndex(m[1]), Number(m[2])),
    ],
    [
      new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_RE}(?:,?\\s+(\\d{4}))?\\b`, "i"),
      (m) => iso(fullYear(m[3], defaultYear), monthIndex(m[2]), Number(m[1])),
    ],
  ];
  let best: FoundDate | undefined;
  for (const [re, toIso] of patterns) {
    const m = re.exec(line);
    if (!m) continue;
    const date = toIso(m);
    if (!date) continue;
    if (!best || m.index < best.index) best = { date, index: m.index, length: m[0].length };
  }
  return best;
}
