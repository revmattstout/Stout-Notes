import { describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { streamEnex } from "../src/enex-stream.js";
import { parseEnex } from "../src/enex.js";
import { importLibrary, ImportPlan } from "../src/importer.js";
import { enex, md5 } from "./enex-fixture.js";

const big = new Uint8Array(200_003).map((_, i) => (i * 7) % 251);
const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 9, 9]);
const xml = enex([
  {
    title: "First <sermon> & data",
    created: "20190310T150000Z",
    tags: ["grace"],
    html: `<div>Luke 15:11-32</div><div><en-media hash="${md5(png)}" type="image/png"/></div>`,
    resources: [
      { mime: "image/png", fileName: "a.png", bytes: png },
      { mime: "audio/mpeg", fileName: "sermon.mp3", bytes: big },
    ],
  },
  { title: "Second", created: "20190401T150000Z", html: "<div>Romans 8:28 text with <data-x>no</data-x></div>" },
]);

describe("streamEnex", () => {
  const dir = mkdtempSync(join(tmpdir(), "stream-test-"));
  const file = join(dir, "a.enex");
  writeFileSync(file, xml);

  it.each([3, 7, 64, 4096])("reads notes and attachments identically with %i-byte reads", async (chunkSize) => {
    const temp = mkdtempSync(join(dir, "t"));
    const got = [];
    for await (const s of streamEnex(file, { tempDir: temp, chunkSize })) got.push(s);
    const expected = parseEnex(xml);
    expect(got.map((g) => g.note.title)).toEqual(expected.map((n) => n.title));
    expect(got[0].note.content).toBe(expected[0].content);
    const res = got[0].note.resources;
    expect(res.map((r) => r.hash)).toEqual(expected[0].resources.map((r) => r.hash));
    expect(res.map((r) => r.fileName)).toEqual(["a.png", "sermon.mp3"]);
    expect(new Uint8Array(readFileSync(res[1].tempFile!))).toEqual(big);
    expect(res[1].size).toBe(big.length);
    expect(got[0].leftOut.size).toBe(0);
  });

  it("skips attachment bytes without a temp folder, and leaves out oversized ones", async () => {
    for await (const { note, leftOut } of streamEnex(file)) {
      expect(note.resources.every((r) => !r.tempFile)).toBe(true);
      expect(leftOut.size).toBe(note.resources.length);
    }
    const temp = mkdtempSync(join(dir, "t"));
    const [first] = await collect(streamEnex(file, { tempDir: temp, maxAttachmentBytes: 1000 }));
    expect(first.leftOut).toEqual(new Set([md5(big)]));
    expect(readdirSync(temp)).toHaveLength(1); // only the small image is kept
  });

  it("produces the same library as the in-memory import", async () => {
    const memory = importLibrary([{ name: "archive", role: "archive", notes: parseEnex(xml) }]);
    const notes = [];
    for await (const { note } of streamEnex(file)) notes.push(note);
    const plan = new ImportPlan([{ name: "archive", role: "archive", notes }]);
    const temp = mkdtempSync(join(dir, "t"));
    let j = 0;
    const streamed: { path: string; data: string | Uint8Array }[] = [];
    for await (const { note, leftOut } of streamEnex(file, { tempDir: temp })) {
      const { file: md, attachments } = plan.renderNote(0, j++, note, leftOut);
      for (const a of attachments) streamed.push({ path: a.path, data: new Uint8Array(readFileSync(a.resource.tempFile!)) });
      streamed.push(md);
    }
    streamed.push(...plan.finish());
    const norm = (fs: { path: string; data: string | Uint8Array }[]) =>
      fs.map((f) => [f.path, typeof f.data === "string" ? f.data : Buffer.from(f.data).toString("base64")]).sort();
    expect(norm(streamed)).toEqual(norm(memory.files));
  });
});

async function collect<T>(it: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const x of it) out.push(x);
  return out;
}
