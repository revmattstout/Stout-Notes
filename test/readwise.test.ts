import { quoteWithSource } from "../app/src/readwise";
import { describe, expect, it } from "vitest";
import { highlightsOf, matchingHighlights, ownNotes, renderBook, type RwBook } from "../app/src/readwise.js";
import { snippet } from "../app/src/views/ReadwiseView.js";

const book: RwBook = {
  user_book_id: 42,
  title: "Life Together",
  author: "Dietrich Bonhoeffer",
  category: "books",
  source_url: "https://example.com/book",
  book_tags: [{ name: "community" }],
  highlights: [
    { id: 2, text: "Second thought", location: 20, location_type: "location", highlighted_at: "2025-03-04T10:00:00Z", updated_at: "2025-03-04T10:00:00Z" },
    { id: 1, text: "Christian brotherhood is not an ideal\nbut a divine reality.", note: "Use in Lent", location: 5, location_type: "page", updated_at: "2025-03-05T10:00:00Z" },
    { id: 3, text: "Gone", is_deleted: true, updated_at: "2025-03-06T10:00:00Z" },
  ],
};

describe("Readwise notes", () => {
  it("renders highlights in reading order with notes", () => {
    const { data, body } = renderBook(book);
    expect(data.title).toBe("Life Together");
    expect(data.readwise_id).toBe("42");
    expect(data.highlights).toBe("2");
    expect(data.tags).toEqual(["community"]);
    expect(data.readwise_updated).toBe("2025-03-06T10:00:00Z");
    expect(body.indexOf("Christian brotherhood")).toBeLessThan(body.indexOf("Second thought"));
    expect(body).toContain("> Christian brotherhood is not an ideal\n> but a divine reality.");
    expect(body).toContain("**Note:** Use in Lent");
    expect(body).toContain("Page 5");
    expect(body).not.toContain("Gone");
  });

  it("keeps what the person wrote above the highlights", () => {
    const first = renderBook(book);
    const edited = { path: "Readwise/Life Together.md", rev: "1", data: first.data, body: "My thoughts on this book.\n\n" + first.body.slice(first.body.indexOf("## Highlights")) };
    expect(ownNotes(edited.body)).toBe("My thoughts on this book.");
    const again = renderBook({ ...book, highlights: [...book.highlights, { id: 4, text: "New one", location: 30 }] }, edited);
    expect(again.body.startsWith("My thoughts on this book.")).toBe(true);
    expect(again.body).toContain("New one");
  });

  it("finds a snippet for search results", () => {
    const { body } = renderBook(book);
    expect(snippet(body, "divine")).toContain("divine reality");
  });

  it("lists each highlight that matches, not just the source", () => {
    const { body } = renderBook({ ...book, highlights: [...book.highlights, { id: 5, text: "A second divine word", location: 40 }] });
    expect(highlightsOf(body).map((h) => h.text)).toEqual([
      "Christian brotherhood is not an ideal\nbut a divine reality.",
      "Second thought",
      "A second divine word",
    ]);
    const found = matchingHighlights(body, "Divine");
    expect(found).toHaveLength(2);
    expect(found[0].note).toBe("Use in Lent");
    expect(found[0].meta).toContain("Page 5");
    expect(matchingHighlights(body, "lent")).toHaveLength(1);
  });
});

describe("quoteWithSource", () => {
  it("adds the author and book title", () => {
    expect(quoteWithSource("Grace is free.", { author: "C. S. Lewis", title: "Mere Christianity" })).toBe("Grace is free.\n— C. S. Lewis, Mere Christianity");
    expect(quoteWithSource("Just this.", {})).toBe("Just this.");
  });
});
