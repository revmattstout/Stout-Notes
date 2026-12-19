import { describe, expect, it } from "vitest";
import { findScripture } from "../src/scripture.js";
import { findDate } from "../src/dates.js";
import { enmlToMarkdown } from "../src/enml.js";
import { readFrontMatter, writeFrontMatter } from "../src/frontmatter.js";
import { relativePath, safeFileName, PathAllocator } from "../src/paths.js";

describe("findScripture", () => {
  it.each([
    ["The Prodigal's Brother (Luke 15:11-32)", "Luke 15:11-32"],
    ["1 Cor. 13 - Love", "1 Corinthians 13"],
    ["Psalm 23", "Psalm 23"],
    ["Ps. 119:105", "Psalm 119:105"],
    ["1st John 4:7-12", "1 John 4:7-12"],
    ["II Kings 5", "2 Kings 5"],
    ["Gen 1:1–2:3", "Genesis 1:1-2:3"],
    ["John 3:16, 18", "John 3:16, 18"],
    ["Matthew 5-7", "Matthew 5-7"],
    ["Week 3: Acts 2:42-47", "Acts 2:42-47"],
  ])("%s", (text, expected) => expect(findScripture(text)).toBe(expected));

  it("ignores titles with no passage", () => {
    expect(findScripture("Easter Sunday")).toBeUndefined();
    expect(findScripture("Mark my words")).toBeUndefined();
  });
});

describe("findDate", () => {
  it.each([
    ["1/5 - Title", "2020-01-05"],
    ["01/05/2021 Title", "2021-01-05"],
    ["1/5/21", "2021-01-05"],
    ["Jan. 5th: Title", "2020-01-05"],
    ["January 12, 2019 - x", "2019-01-12"],
    ["5 January", "2020-01-05"],
    ["2020-03-01", "2020-03-01"],
    ["Easter (4/12)", "2020-04-12"],
  ])("%s", (text, expected) => expect(findDate(text, 2020)?.date).toBe(expected));

  it("does not read a verse reference as a date", () => {
    expect(findDate("Luke 15:11-32", 2020)).toBeUndefined();
    expect(findDate("John 3.16", 2020)).toBeUndefined();
    expect(findDate("2/30", 2020)).toBeUndefined();
  });
});

describe("enmlToMarkdown", () => {
  it("converts Evernote formatting, checklists and attachments", () => {
    const md = enmlToMarkdown(
      `<en-note><div><b>Intro</b></div><div>Some <i>text</i>.</div><div><br/></div><div><en-todo checked="true"/>Done</div><div><en-todo/>Open</div><div><en-media hash="ABC" type="image/png"/></div><ul><li>one</li><li>two</li></ul></en-note>`,
    );
    expect(md).toBe("**Intro**\n\nSome *text*.\n\n- [x] Done\n- [ ] Open\n\n![](stout-media:abc)\n\n- one\n- two\n");
  });

  it("does not import encrypted text", () => {
    expect(enmlToMarkdown(`<en-note><en-crypt cipher="AES">abc</en-crypt></en-note>`)).toContain("Encrypted text");
  });
});

describe("front matter", () => {
  it("round-trips the fields the app writes", () => {
    const fm = { title: 'He said "Go", and she went', preached: ["2019-03-17", "2020-01-05"], tags: ["a, b", "c"], scripture: "" };
    const { data, body } = readFrontMatter(writeFrontMatter(fm) + "\nBody");
    expect(data).toEqual(fm);
    expect(body).toBe("\nBody");
  });
});

describe("paths", () => {
  it("makes safe, unique file names and relative links", () => {
    expect(safeFileName('What? Why: "Because"')).toBe("What Why Because");
    const a = new PathAllocator();
    expect(a.take("x/A.md")).toBe("x/A.md");
    expect(a.take("x/a.md")).toBe("x/a (2).md");
    expect(relativePath("Sermon log", "Sermons/Archive/2019/A.md")).toBe("../Sermons/Archive/2019/A.md");
    expect(relativePath("Sermons/Archive/2019", "Sermons/Archive/2019/attachments/A/x.png")).toBe("attachments/A/x.png");
  });
});
