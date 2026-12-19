// Parses Evernote's ENEX export format (one XML file per exported notebook).
// Pure code with no Node-only APIs, so the future web app can reuse it.

import { XMLParser } from "fast-xml-parser";
import SparkMD5 from "spark-md5";

export interface EnexResource {
  /** MD5 of the decoded bytes; ENML refers to attachments by this hash. */
  hash: string;
  mime: string;
  fileName?: string;
  /** The bytes, when held in memory. Streamed imports keep them in a temp file instead. */
  data: Uint8Array;
  /** Size in bytes (set by streamed imports, where data is empty). */
  size?: number;
  /** Streamed imports: where the decoded bytes were written. */
  tempFile?: string;
}

export interface EnexNote {
  title: string;
  /** ENML (Evernote's XHTML dialect) body of the note. */
  content: string;
  created?: Date;
  updated?: Date;
  tags: string[];
  author?: string;
  sourceUrl?: string;
  resources: EnexResource[];
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  // Keep text exactly as written; titles like "007" or "true" must stay strings.
  parseTagValue: false,
  trimValues: false,
  cdataPropName: false as unknown as string,
  isArray: (name) => ["note", "tag", "resource"].includes(name),
  processEntities: true,
  htmlEntities: true,
});

export function parseEnex(xml: string): EnexNote[] {
  const doc = parser.parse(xml);
  const root = doc["en-export"];
  if (!root) throw new Error("Not an Evernote export: no <en-export> element found.");
  const notes: unknown[] = root.note ?? [];
  return notes.map((n) => toNote(n as Record<string, unknown>));
}

function toNote(n: Record<string, unknown>): EnexNote {
  const attrs = (n["note-attributes"] ?? {}) as Record<string, unknown>;
  const resources = ((n.resource as unknown[]) ?? []).map((r) =>
    toResource(r as Record<string, unknown>),
  );
  return {
    title: text(n.title).trim() || "Untitled",
    content: text(n.content),
    created: parseEnexDate(text(n.created)),
    updated: parseEnexDate(text(n.updated)),
    tags: ((n.tag as unknown[]) ?? []).map((t) => text(t).trim()).filter(Boolean),
    author: text(attrs.author).trim() || undefined,
    sourceUrl: text(attrs["source-url"]).trim() || undefined,
    resources,
  };
}

function toResource(r: Record<string, unknown>): EnexResource {
  const dataNode = r.data;
  const b64 = text(dataNode).replace(/\s+/g, "");
  const data = base64ToBytes(b64);
  const attrs = (r["resource-attributes"] ?? {}) as Record<string, unknown>;
  return {
    hash: SparkMD5.ArrayBuffer.hash(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer),
    mime: text(r.mime).trim() || "application/octet-stream",
    fileName: text(attrs["file-name"]).trim() || undefined,
    data,
  };
}

/** Text content of a parsed node, whether it came back as a string or an object with attributes. */
function text(node: unknown): string {
  if (node == null) return "";
  if (typeof node === "string") return node;
  if (typeof node === "number" || typeof node === "boolean") return String(node);
  if (typeof node === "object" && "#text" in (node as object)) {
    return text((node as Record<string, unknown>)["#text"]);
  }
  return "";
}

/** ENEX dates look like 20190317T150000Z. */
export function parseEnexDate(s: string): Date | undefined {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(s.trim());
  if (!m) return undefined;
  const [, y, mo, d, h, mi, se] = m.map(Number);
  return new Date(Date.UTC(y, mo - 1, d, h, mi, se));
}

function base64ToBytes(b64: string): Uint8Array {
  if (!b64) return new Uint8Array();
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
