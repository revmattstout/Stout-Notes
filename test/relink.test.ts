import { describe, expect, it } from "vitest";
import { relinkBody } from "../app/src/library.js";

describe("relinkBody", () => {
  it("keeps images and file links pointing at the original files from the new folder", () => {
    const md = "![a](<attachments/2017-11-01 Slides/IMG 1.jpg>)\n[pdf](attachments/x/handout.pdf)\n[web](https://example.com) [top](#notes)";
    expect(relinkBody(md, "Sermons/Archive/2017", "Sermons/Current series")).toBe(
      "![a](<../Archive/2017/attachments/2017-11-01 Slides/IMG 1.jpg>)\n[pdf](../Archive/2017/attachments/x/handout.pdf)\n[web](https://example.com) [top](#notes)",
    );
  });
});
