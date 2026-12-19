// Reads and writes the YAML block at the top of each sermon file.
// Only the small subset of YAML the app writes is supported: strings, ISO dates,
// and flat lists of those. Strings are written JSON-quoted, which is valid YAML.

export type FrontValue = string | string[] | undefined;
export type FrontMatter = Record<string, FrontValue>;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function scalar(v: string): string {
  return DATE.test(v) ? v : JSON.stringify(v);
}

export function writeFrontMatter(fm: FrontMatter): string {
  const lines = ["---"];
  for (const [key, value] of Object.entries(fm)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) lines.push(`${key}: [${value.map(scalar).join(", ")}]`);
    else lines.push(`${key}: ${scalar(value)}`);
  }
  lines.push("---", "");
  return lines.join("\n");
}

/** Splits a file into its front matter and body. Files without front matter get an empty object. */
export function readFrontMatter(text: string): { data: FrontMatter; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { data: {}, body: text };
  const data: FrontMatter = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) continue;
    data[kv[1]] = parseValue(kv[2].trim());
  }
  return { data, body: text.slice(m[0].length) };
}

function parseValue(raw: string): FrontValue {
  if (raw === "") return "";
  if (raw.startsWith("[") && raw.endsWith("]")) {
    const inner = raw.slice(1, -1).trim();
    if (!inner) return [];
    return splitList(inner).map(parseScalar);
  }
  return parseScalar(raw);
}

function parseScalar(raw: string): string {
  const s = raw.trim();
  if (s.startsWith('"')) {
    try {
      return JSON.parse(s);
    } catch {
      return s.slice(1, -1);
    }
  }
  if (s.startsWith("'") && s.endsWith("'")) return s.slice(1, -1).replace(/''/g, "'");
  return s;
}

/** Splits "a, \"b, c\", d" on commas that are outside quotes. */
function splitList(s: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quote: string | null = null;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      cur += ch;
      if (ch === "\\" && quote === '"') {
        cur += s[++i] ?? "";
      } else if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}
