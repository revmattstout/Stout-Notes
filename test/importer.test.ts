import { describe, expect, it } from "vitest";
import { parseEnex } from "../src/enex.js";
import { importLibrary } from "../src/importer.js";
import { readFrontMatter } from "../src/frontmatter.js";
import { enex, md5 } from "./enex-fixture.js";

const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
const pdf = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52]);

const archive = parseEnex(
  enex([
    {
      title: "The Prodigal's Brother",
      created: "20190310T150000Z",
      tags: ["grace", "Lost and Found"],
      html: `<div>Text: Luke 15:11-32</div><div><b>Big idea:</b> grace for the older brother.</div><div><en-media hash="${md5(png)}" type="image/png"/></div>`,
      resources: [
        { mime: "image/png", fileName: "slide.png", bytes: png },
        { mime: "application/pdf", fileName: "handout.pdf", bytes: pdf },
      ],
    },
    { title: "Love Is Patient (1 Cor. 13)", created: "20190401T150000Z", html: "<div>Love never fails.</div>" },
    { title: "Never Preached", created: "20180505T150000Z", html: "<div>Draft.</div>" },
  ]),
);
const current = parseEnex(
  enex([{ title: "Advent 1: Hope", created: "20261201T150000Z", html: "<div>Isaiah 9:2-7</div>" }]),
);
const log = parseEnex(
  enex([
    {
      title: "Sermon Log 2019",
      created: "20190101T120000Z",
      html: `<div>3/17 - <a href="evernote:///view/1/s1/11111111-2222-3333-4444-555555555555/11111111-2222-3333-4444-555555555555/">The Prodigal's Brother</a></div>
<div>March 24</div><div><a href="evernote:///view/1/s1/aaaaaaaa-2222-3333-4444-555555555555/aaaaaaaa-2222-3333-4444-555555555555/">Love is Patient (1 Cor 13)</a></div>
<div>3/31 - Guest preacher</div>
<div>4/7: <a href="evernote:///view/1/s1/bbbbbbbb-2222-3333-4444-555555555555/bbbbbbbb-2222-3333-4444-555555555555/">A Sermon That Was Deleted</a></div>
<div>9/1 - <a href="evernote:///view/1/s1/11111111-2222-3333-4444-555555555555/11111111-2222-3333-4444-555555555555/">Prodigal Brother repeat</a></div>`,
    },
  ]),
);

const result = importLibrary([
  { name: "Sermon Archive", role: "archive", notes: archive },
  { name: "Current Series", role: "current", notes: current },
  { name: "Sermon Log", role: "log", notes: log },
]);
const byPath = new Map(result.files.map((f) => [f.path, f.data]));
const textAt = (p: string) => {
  const d = byPath.get(p);
  if (typeof d !== "string") throw new Error(`no text file at ${p}; have:\n${[...byPath.keys()].join("\n")}`);
  return d;
};

describe("Evernote import", () => {
  it("files archived sermons by first preached date, with every preached date recorded", () => {
    const file = textAt("Sermons/Archive/2019/2019-03-17 The Prodigal's Brother.md");
    const { data, body } = readFrontMatter(file);
    expect(data.preached).toEqual(["2019-03-17", "2019-09-01"]);
    expect(data.scripture).toBe("Luke 15:11-32");
    expect(data.status).toBe("preached");
    expect(data.tags).toEqual(["grace", "Lost and Found"]);
    expect(body).toContain("**Big idea:** grace for the older brother.");
  });

  it("matches a log date written on the line above its link, and a slightly different title", () => {
    const { data } = readFrontMatter(textAt("Sermons/Archive/2019/2019-03-24 Love Is Patient (1 Cor. 13).md"));
    expect(data.preached).toEqual(["2019-03-24"]);
    expect(data.scripture).toBe("1 Corinthians 13");
  });

  it("saves attachments beside the sermon and links them", () => {
    const base = "Sermons/Archive/2019/attachments/2019-03-17 The Prodigal's Brother";
    expect(byPath.get(`${base}/slide.png`)).toEqual(png);
    expect(byPath.get(`${base}/handout.pdf`)).toEqual(pdf);
    const body = textAt("Sermons/Archive/2019/2019-03-17 The Prodigal's Brother.md");
    expect(body).toContain("![slide.png](<attachments/2019-03-17 The Prodigal's Brother/slide.png>)");
    // The PDF was not placed in the text, so it is listed at the end.
    expect(body).toContain("## Attachments");
    expect(body).toContain("[handout.pdf](<attachments/2019-03-17 The Prodigal's Brother/handout.pdf>)");
  });

  it("puts the current series in its own folder as in progress", () => {
    const { data } = readFrontMatter(textAt("Sermons/Current series/2026-12-01 Advent 1 Hope.md"));
    expect(data.status).toBe("in progress");
    expect(data.scripture).toBe("Isaiah 9:2-7");
  });

  it("keeps archived sermons missing from the log, dated by when they were written", () => {
    expect(byPath.has("Sermons/Archive/2018/2018-05-05 Never Preached.md")).toBe(true);
    expect(result.report.archiveWithoutLogDate).toEqual(["Sermons/Archive/2018/2018-05-05 Never Preached.md"]);
  });

  it("rewrites the log's Evernote links to the new files and reports what it could not match", () => {
    const logFile = textAt("Sermon log/2019.md");
    expect(logFile).toContain("[The Prodigal's Brother](<../Sermons/Archive/2019/2019-03-17 The Prodigal's Brother.md>)");
    expect(logFile).toContain("Guest preacher");
    const unmatched = result.report.logEntries.filter((e) => !e.matchedPath).map((e) => e.text);
    expect(unmatched).toEqual(["Guest preacher", "A Sermon That Was Deleted"]);
    expect(textAt("Import report.md")).toContain("A Sermon That Was Deleted");
  });

  it("matches a log link that leaves off the passage in brackets", () => {
    const r = importLibrary([
      { name: "A", role: "archive", notes: parseEnex(enex([{ title: "Love Is Patient (1 Cor. 13)", html: "<div>x</div>" }])) },
      { name: "L", role: "log", notes: parseEnex(enex([{ title: "2021", html: `<div>5/2 - <a href="evernote:///view/1/s1/z/z/">Love is patient</a></div>` }])) },
    ]);
    expect(r.report.logEntries[0].matchedPath).toBe("Sermons/Archive/2021/2021-05-02 Love Is Patient (1 Cor. 13).md");
  });

  it("fills church and series from the log's title and series headings", () => {
    const sermons = parseEnex(
      enex([
        { title: "Living Hope: Born Anew", html: "<div>1 Peter 1:3-9</div>" },
        { title: "Shalom in the Fire", html: "<div>Daniel 3</div>" },
        { title: "Old Favorite", html: "<div>x</div>" },
      ]),
    );
    const logs = parseEnex(
      enex([
        {
          title: "Mosaic UMC 2026",
          html:
            `<div><b>Living Hope</b></div><div><i>A series on the 1 Peter lectionary readings</i></div>` +
            `<div>April 19 - <a href="https://share.evernote.com/note/a">Living Hope: Born Anew</a></div>` +
            `<div>April 26 - Tracy Rose Preached</div>` +
            `<div><b>Shalom</b></div><div>July 12 - <a href="https://share.evernote.com/note/b">Shalom in the Fire</a></div>`,
        },
        { title: "Salem/Ray City 2026", html: `<div>July 12 - <a href="https://share.evernote.com/note/b">Shalom in the Fire</a></div>` },
        { title: "Alpha UMC Fall 2017", html: `<div><b>Classics</b></div><div>Sept 3 - Old Favorite</div>` },
        { title: "Garden City UMC 2023", html: `<div><b>Repeats</b></div><div><i>Old ones again</i></div><div>Jan 8 - Old Favorite</div>` },
      ]),
    );
    const r = importLibrary([
      { name: "archive", role: "archive", notes: sermons },
      { name: "log", role: "log", notes: logs },
    ]);
    const at = (p: string) => readFrontMatter(r.files.find((f) => f.path === p)!.data as string).data;

    const hope = at("Sermons/Archive/2026/2026-04-19 Living Hope Born Anew.md");
    expect(hope.church).toBe("Mosaic UMC");
    expect(hope.series).toBe("Living Hope");
    expect(hope.series_description).toBe("A series on the 1 Peter lectionary readings");

    const shalom = at("Sermons/Archive/2026/2026-07-12 Shalom in the Fire.md");
    expect(shalom.church).toBe("Mosaic UMC, Salem/Ray City");
    expect(shalom.series).toBe("Shalom");
    expect(shalom.series_description).toBeUndefined();

    // Preached twice: every church, oldest first; the series from the latest time.
    const old = at("Sermons/Archive/2017/2017-09-03 Old Favorite.md");
    expect(old.church).toBe("Alpha UMC, Garden City UMC");
    expect(old.series).toBe("Repeats");

    const log = at("Sermon log/2026 Mosaic UMC.md");
    expect(log.church).toBe("Mosaic UMC");
    expect(log.dates).toEqual(["2026-04-19", "2026-04-26", "2026-07-12"]);
    expect(log.date_series).toEqual(["Living Hope", "Living Hope", "Shalom"]);
    expect(log.date_text).toEqual(["Living Hope: Born Anew", "Tracy Rose Preached", "Shalom in the Fire"]);
    expect(log.series_names).toEqual(["Living Hope", "Shalom"]);
    expect(log.series_descriptions).toEqual(["A series on the 1 Peter lectionary readings", ""]);
    expect(r.files.some((f) => f.path === "Sermon log/2017 Alpha UMC.md")).toBe(true);
  });
});
