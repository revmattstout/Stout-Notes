import { describe, expect, it } from "vitest";
import { occasionKind } from "../app/src/library.js";

const k = (title: string, extra: Record<string, string | string[]> = {}) => occasionKind({ data: { title, ...extra } });

describe("weddings and funerals", () => {
  it("guesses the kind from the title and tags", () => {
    expect(k("Smith-Jones Wedding")).toBe("wedding");
    expect(k("Service of Christian Marriage - Ann & Bo")).toBe("wedding");
    expect(k("Funeral for Mary Lou")).toBe("funeral");
    expect(k("Celebration of Life: Tom Brown")).toBe("funeral");
    expect(k("Graveside service")).toBe("funeral");
    expect(k("Pastoral care notes")).toBe("other");
    expect(k("Ruth Adams", { tags: ["memorial"] })).toBe("funeral");
  });
  it("lets the note's own kind win", () => {
    expect(k("Funeral planning checklist", { kind: "other" })).toBe("other");
  });
});
