// Reads an ENEX export of any size, one note at a time (Node only).
//
// Evernote exports hold attachments as base64 inside the XML, so a notebook
// with recordings can run to gigabytes. Here the attachment data never sits in
// memory: it is decoded as it streams past and either skipped or written to a
// temp file, and only the rest of each note (a few KB) is parsed.

import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, type WriteStream } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { parseEnex, type EnexNote } from "./enex.js";

export interface StreamOptions {
  /** Folder for attachment temp files. Without it, attachment bytes are skipped (fast metadata pass). */
  tempDir?: string;
  /** Attachments larger than this many bytes are not kept. */
  maxAttachmentBytes?: number;
  /** Read size in bytes (tests use tiny chunks to cover tags split across reads). */
  chunkSize?: number;
}

export interface StreamedNote {
  note: EnexNote;
  /** Hashes of attachments that were not kept (too large, or no tempDir). */
  leftOut: Set<string>;
}

class DataSink {
  private hash = createHash("md5");
  private carry = "";
  size = 0;
  private out?: WriteStream;
  tooBig = false;

  constructor(
    public tempFile: string | undefined,
    private max: number,
  ) {
    if (tempFile) this.out = createWriteStream(tempFile);
  }

  /** Feeds base64 text (any length, whitespace allowed). */
  async write(b64: string) {
    const clean = this.carry + b64.replace(/[^A-Za-z0-9+/=]/g, "");
    const usable = clean.length - (clean.length % 4);
    this.carry = clean.slice(usable);
    if (!usable) return;
    const bytes = Buffer.from(clean.slice(0, usable), "base64");
    this.hash.update(bytes);
    this.size += bytes.length;
    if (this.out && !this.tooBig) {
      if (this.size > this.max) {
        this.tooBig = true;
        this.out.destroy();
        return;
      }
      if (!this.out.write(bytes)) await new Promise((r) => this.out!.once("drain", r));
    }
  }

  async close(): Promise<string> {
    if (this.carry) await this.write("====".slice(this.carry.length % 4 || 4));
    if (this.out && !this.tooBig) await new Promise<void>((res, rej) => this.out!.end((e?: Error | null) => (e ? rej(e) : res())));
    if (this.tooBig && this.tempFile) await rm(this.tempFile, { force: true });
    return this.hash.digest("hex");
  }
}

/** Yields each note of an ENEX file in order. */
export async function* streamEnex(file: string, opts: StreamOptions = {}): AsyncGenerator<StreamedNote> {
  const max = opts.maxAttachmentBytes ?? Infinity;
  const input = createReadStream(file, { encoding: "utf8", highWaterMark: opts.chunkSize ?? 4 * 1024 * 1024 });
  let pending = "";
  let mode: "outside" | "note" | "data" = "outside";
  let noteBuf = "";
  let sinks: DataSink[] = [];
  let sink: DataSink | undefined;
  let tempCount = 0;

  const finishNote = async (): Promise<StreamedNote> => {
    const [note] = parseEnex(`<en-export>${noteBuf}</en-export>`);
    if (!note) throw new Error("A note in the export could not be read.");
    const leftOut = new Set<string>();
    note.resources.forEach((r, i) => {
      const s = sinks[i] as (DataSink & { digest?: string }) | undefined;
      if (!s) return;
      r.hash = s.digest!;
      r.size = s.size;
      if (s.tempFile && !s.tooBig) r.tempFile = s.tempFile;
      else leftOut.add(r.hash);
    });
    noteBuf = "";
    sinks = [];
    return { note, leftOut };
  };

  for await (const chunk of input as AsyncIterable<string>) {
    pending += chunk;
    for (;;) {
      if (mode === "outside") {
        const i = pending.indexOf("<note>");
        if (i < 0) {
          pending = pending.slice(-6);
          break;
        }
        pending = pending.slice(i);
        mode = "note";
        noteBuf = "";
      } else if (mode === "note") {
        const end = pending.indexOf("</note>");
        const data = findDataTag(pending);
        if (data >= 0 && (end < 0 || data < end)) {
          const gt = pending.indexOf(">", data);
          if (gt < 0) break; // the tag continues in the next chunk
          noteBuf += pending.slice(0, data) + `<data ref="${sinks.length}"/>`;
          const selfClosing = pending[gt - 1] === "/";
          pending = pending.slice(gt + 1);
          const tempFile = opts.tempDir ? join(opts.tempDir, `stout-${process.pid}-${tempCount++}.part`) : undefined;
          sink = new DataSink(tempFile, max);
          sinks.push(sink);
          if (selfClosing) {
            (sink as DataSink & { digest?: string }).digest = await sink.close();
          } else mode = "data";
        } else if (end >= 0) {
          noteBuf += pending.slice(0, end + 7);
          pending = pending.slice(end + 7);
          mode = "outside";
          yield await finishNote();
        } else {
          // Keep a tail in case "</note>" or "<data" is split across chunks.
          const keep = 8;
          noteBuf += pending.slice(0, Math.max(0, pending.length - keep));
          pending = pending.slice(Math.max(0, pending.length - keep));
          break;
        }
      } else {
        const end = pending.indexOf("</data>");
        if (end < 0) {
          const keep = 7;
          await sink!.write(pending.slice(0, Math.max(0, pending.length - keep)));
          pending = pending.slice(Math.max(0, pending.length - keep));
          break;
        }
        await sink!.write(pending.slice(0, end));
        (sink as DataSink & { digest?: string }).digest = await sink!.close();
        pending = pending.slice(end + 7);
        mode = "note";
      }
    }
  }
  if (mode !== "outside") throw new Error(`${file} ends in the middle of a note; the export may be incomplete.`);
}

/** Position of a "<data" open tag (not "<data-..."), or -1. */
function findDataTag(s: string): number {
  let from = 0;
  for (;;) {
    const i = s.indexOf("<data", from);
    if (i < 0) return -1;
    const next = s[i + 5];
    if (next === undefined) return -1; // need more text to decide; caller keeps a tail
    if (next === ">" || next === " " || next === "/" || next === "\n" || next === "\t" || next === "\r") return i;
    from = i + 5;
  }
}
