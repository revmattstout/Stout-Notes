import { describe, expect, it } from "vitest";
import { countWords, preachMinutes } from "../app/src/views/EditorView.js";

describe("word count", () => {
  it("counts words like a word processor", () => {
    expect(countWords("")).toBe(0);
    expect(countWords("God isn't finished — not yet.")).toBe(5);
    expect(countWords("Isaiah 11:1-10 speaks")).toBe(4);
  });
  it("estimates preaching time", () => {
    expect(preachMinutes(0)).toBe(0);
    expect(preachMinutes(40)).toBe(1);
    expect(preachMinutes(2600)).toBe(20);
  });
});
