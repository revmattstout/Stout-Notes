import { describe, expect, it } from "vitest";
import { faithQuotes, quoteOfTheDay } from "../app/src/dailyQuote";

const note = (title: string, quotes: string[]) => ({
  path: `Readwise/${title}.md`,
  rev: "1",
  data: { title, type: "readwise", author: "Someone" },
  body: `## Highlights\n\n${quotes.map((q) => `> ${q}\n\n*Page 1*`).join("\n\n---\n\n")}\n`,
});

describe("quote for today", () => {
  const docs = [
    note("Cooking at Home", ["Salt early and often, and taste the food as you go along.", "Preaching is like cooking for a crowd of hungry people."]),
    note("Life Together", ["We are bound together by what Christ has done for us, not by our feelings."]),
    note("Short", ["God is."]),
  ];
  it("keeps only quotes about faith or preaching", () => {
    const texts = faithQuotes(docs).map((q) => q.text);
    expect(texts).toContain("Preaching is like cooking for a crowd of hungry people.");
    expect(texts).toContain("We are bound together by what Christ has done for us, not by our feelings.");
    expect(texts).not.toContain("Salt early and often, and taste the food as you go along.");
    expect(texts).not.toContain("God is.");
  });
  it("picks the same quote all day", () => {
    const a = quoteOfTheDay(docs, new Date(2026, 11, 20, 8));
    const b = quoteOfTheDay(docs, new Date(2026, 11, 20, 22));
    expect(a?.text).toBe(b?.text);
    expect(quoteOfTheDay([])).toBeUndefined();
  });
});
