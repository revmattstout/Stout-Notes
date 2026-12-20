import { describe, expect, it } from "vitest";
import { groupCurrent } from "../app/src/views/LibraryView";
import type { Doc } from "../app/src/library";

const doc = (title: string, series = ""): Doc => ({ path: `${title}.md`, rev: "1", body: "", data: { title, ...(series ? { series } : {}) } });

describe("groupCurrent", () => {
  it("groups by series in order, unnamed last", () => {
    const g = groupCurrent([doc("a", "Advent"), doc("b"), doc("c", "Epiphany"), doc("d", "Advent")]);
    expect(g.map(([s, ds]) => [s, ds.map((d) => d.data.title)])).toEqual([
      ["Advent", ["a", "d"]],
      ["Epiphany", ["c"]],
      ["", ["b"]],
    ]);
  });
});
