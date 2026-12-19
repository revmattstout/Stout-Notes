// Finds a Bible passage reference such as "Luke 15:11-32" or "1 Cor. 13" in a
// sermon title or the start of its text, and returns it in a standard form.

const BOOKS: [string, string[]][] = [
  ["Genesis", ["Gen", "Gn"]],
  ["Exodus", ["Exod", "Exo", "Ex"]],
  ["Leviticus", ["Lev", "Lv"]],
  ["Numbers", ["Num", "Nm"]],
  ["Deuteronomy", ["Deut", "Dt"]],
  ["Joshua", ["Josh", "Jos"]],
  ["Judges", ["Judg", "Jdg"]],
  ["Ruth", ["Rth"]],
  ["1 Samuel", ["1 Sam", "1 Sa", "I Samuel", "First Samuel"]],
  ["2 Samuel", ["2 Sam", "2 Sa", "II Samuel", "Second Samuel"]],
  ["1 Kings", ["1 Kgs", "1 Ki", "I Kings", "First Kings"]],
  ["2 Kings", ["2 Kgs", "2 Ki", "II Kings", "Second Kings"]],
  ["1 Chronicles", ["1 Chron", "1 Chr", "I Chronicles"]],
  ["2 Chronicles", ["2 Chron", "2 Chr", "II Chronicles"]],
  ["Ezra", ["Ezr"]],
  ["Nehemiah", ["Neh"]],
  ["Esther", ["Esth", "Est"]],
  ["Job", []],
  ["Psalms", ["Psalm", "Pss", "Psa", "Ps"]],
  ["Proverbs", ["Prov", "Prv", "Pr"]],
  ["Ecclesiastes", ["Eccles", "Eccl", "Ecc", "Qoh"]],
  ["Song of Solomon", ["Song of Songs", "Song of Sol", "Song"]],
  ["Isaiah", ["Isa"]],
  ["Jeremiah", ["Jer"]],
  ["Lamentations", ["Lam"]],
  ["Ezekiel", ["Ezek", "Eze"]],
  ["Daniel", ["Dan", "Dn"]],
  ["Hosea", ["Hos"]],
  ["Joel", []],
  ["Amos", []],
  ["Obadiah", ["Obad", "Ob"]],
  ["Jonah", ["Jon"]],
  ["Micah", ["Mic"]],
  ["Nahum", ["Nah"]],
  ["Habakkuk", ["Hab"]],
  ["Zephaniah", ["Zeph"]],
  ["Haggai", ["Hag"]],
  ["Zechariah", ["Zech"]],
  ["Malachi", ["Mal"]],
  ["Matthew", ["Matt", "Mt"]],
  ["Mark", ["Mk"]],
  ["Luke", ["Lk"]],
  ["John", ["Jn"]],
  ["Acts", []],
  ["Romans", ["Rom"]],
  ["1 Corinthians", ["1 Cor", "I Corinthians", "First Corinthians"]],
  ["2 Corinthians", ["2 Cor", "II Corinthians", "Second Corinthians"]],
  ["Galatians", ["Gal"]],
  ["Ephesians", ["Eph"]],
  ["Philippians", ["Phil", "Php"]],
  ["Colossians", ["Col"]],
  ["1 Thessalonians", ["1 Thess", "1 Thes", "I Thessalonians"]],
  ["2 Thessalonians", ["2 Thess", "2 Thes", "II Thessalonians"]],
  ["1 Timothy", ["1 Tim", "I Timothy", "First Timothy"]],
  ["2 Timothy", ["2 Tim", "II Timothy", "Second Timothy"]],
  ["Titus", ["Tit"]],
  ["Philemon", ["Philem", "Phlm"]],
  ["Hebrews", ["Heb"]],
  ["James", ["Jas"]],
  ["1 Peter", ["1 Pet", "1 Pt", "I Peter", "First Peter"]],
  ["2 Peter", ["2 Pet", "2 Pt", "II Peter", "Second Peter"]],
  ["1 John", ["1 Jn", "I John", "First John"]],
  ["2 John", ["2 Jn", "II John"]],
  ["3 John", ["3 Jn", "III John"]],
  ["Jude", []],
  ["Revelation", ["Revelations", "Rev"]],
];

/** Lookup from a lower-cased name (spaces collapsed, no dots) to the standard name. */
const LOOKUP = new Map<string, string>();
for (const [name, alts] of BOOKS) {
  for (const n of [name, ...alts]) LOOKUP.set(normalizeBook(n), name);
  // "1Cor", "1 Corinthians" and "1st Corinthians" all appear in real titles.
  const m = /^([123]) (.+)$/.exec(name);
  if (m) {
    const ord = ["", "1st", "2nd", "3rd"][Number(m[1])];
    LOOKUP.set(normalizeBook(`${ord} ${m[2]}`), name);
  }
}

function normalizeBook(s: string): string {
  return s.toLowerCase().replace(/\./g, "").replace(/\s+/g, " ").replace(/^([123]) ?/, "$1 ").trim();
}

const bookAlternation = [...new Set(BOOKS.flatMap(([n, a]) => [n, ...a]))]
  .flatMap((n) => {
    const m = /^([123]) (.+)$/.exec(n);
    return m ? [n, `${["", "1st", "2nd", "3rd"][Number(m[1])]} ${m[2]}`] : [n];
  })
  .sort((a, b) => b.length - a.length)
  .map((n) => n.replace(/ /g, "\\s*").replace(/^([123])\\s\*/, "$1\\s*"))
  .join("|");

// Book, optional dot, chapter, then optional verses: "15:11-32", "15:11-16:2", "3:16, 18".
const REF = new RegExp(
  `(?<![A-Za-z])(${bookAlternation})\\.?\\s*(\\d{1,3})(?:\\s*[:.]\\s*(\\d{1,3}(?:\\s*[-–—]\\s*\\d{1,3}(?:\\s*[:.]\\s*\\d{1,3})?)?(?:\\s*,\\s*\\d{1,3}(?:\\s*[-–—]\\s*\\d{1,3})?)*))?(?:\\s*[-–—]\\s*(\\d{1,3})(?![:.\\d]))?(?![A-Za-z\\d])`,
  "i",
);

/** Returns the first passage in the text, e.g. "Luke 15:11-32", or undefined. */
export function findScripture(text: string): string | undefined {
  const m = REF.exec(text);
  if (!m) return undefined;
  const book = LOOKUP.get(normalizeBook(m[1]));
  if (!book) return undefined;
  const chapter = Number(m[2]);
  if (chapter < 1 || chapter > 150) return undefined;
  // One psalm is "Psalm 23"; "Psalms" reads wrong in a single reference.
  let ref = `${book === "Psalms" ? "Psalm" : book} ${chapter}`;
  if (m[3]) ref += `:${m[3].replace(/\s+/g, "").replace(/[–—]/g, "-").replace(/,/g, ", ")}`;
  else if (m[4]) ref += `-${m[4]}`;
  return ref;
}
