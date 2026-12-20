import { describe, expect, it } from "vitest";
import { groupCurrent } from "../app/src/views/LibraryView";
import type { Doc } from "../app/src/library";

const doc = (title: string, series = "", planned = ""): Doc => ({
  path: `${title}.md`,
  rev: "1",
  body: "",
  data: {
    title,
    ...(series ? { series } : {}),
    ...(planned ? { planned } : {}),
  },
});

describe("groupCurrent", () => {
  it("groups by series; one-off sermons stand alone; all in planned-date order", () => {
    const g = groupCurrent([
      doc("Christmas Eve", "", "2026-12-24"),
      doc("Lent 1", "Lent", "2027-02-21"),
      doc("Advent 4", "Advent", "2026-12-20"),
      doc("Epiphany", "", "2027-01-03"),
      doc("Community", "Star Word"),
      doc("Advent 5", "Advent", "2026-12-27"),
      doc("Someday"),
    ]);
    expect(g.map(([s, ds]) => [s, ds.map((d) => d.data.title)])).toEqual([
      ["Advent", ["Advent 4", "Advent 5"]],
      ["", ["Christmas Eve"]],
      ["", ["Epiphany"]],
      ["Lent", ["Lent 1"]],
      ["Star Word", ["Community"]],
      ["", ["Someday"]],
    ]);
  });
});
