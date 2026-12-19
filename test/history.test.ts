import { describe, expect, it } from "vitest";
import { liturgicalDay, liturgicalDays, localDate } from "../app/src/season";
import { preachedDays } from "../app/src/views/HistoryView";
import { str } from "../app/src/library";

const day = (iso: string) => liturgicalDay(localDate(iso)!);

describe("liturgicalDay", () => {
  it("names this Sunday and its lectionary year", () => {
    expect(day("2026-12-20")).toMatchObject({ key: "Fourth Sunday of Advent", year: "B" });
    expect(day("2026-12-24")?.key).toBe("Christmas Eve");
    expect(day("2020-12-20")).toMatchObject({ key: "Fourth Sunday of Advent", year: "B" });
    expect(day("2025-12-21")).toMatchObject({ key: "Fourth Sunday of Advent", year: "A" });
  });
  it("counts Dec 24 on a Sunday as both Advent 4 and Christmas Eve", () => {
    expect(day("2017-12-24")).toMatchObject({ key: "Fourth Sunday of Advent", year: "B" });
    expect(day("2023-12-24")).toMatchObject({ key: "Fourth Sunday of Advent", year: "B" });
    expect(liturgicalDays(localDate("2023-12-24")!).map((d) => d.key)).toEqual(["Fourth Sunday of Advent", "Christmas Eve"]);
  });
  it("uses Proper numbers after Pentecost so different years line up", () => {
    expect(day("2026-07-19")?.key).toBe("Proper 11");
    expect(day("2025-07-20")?.key).toBe("Proper 11");
    expect(day("2026-07-19")?.name).toMatch(/Sunday after Pentecost \(Proper 11\)/);
  });
  it("keeps holy weekdays and skips ordinary ones", () => {
    expect(day("2026-02-18")?.key).toBe("Ash Wednesday");
    expect(day("2026-04-03")?.key).toBe("Good Friday");
    expect(day("2026-12-16")).toBeUndefined();
  });
});

describe("preachedDays", () => {
  it("lists every preached date, newest first", () => {
    const doc = (title: string, preached: string[]) => ({ path: `/${title}.md`, data: { title, preached }, body: "" }) as any;
    const hits = preachedDays([doc("A", ["2020-12-20", "2014-12-21"]), doc("B", ["2026-12-16"])]);
    expect(hits.map((h) => h.date)).toEqual(["2020-12-20", "2014-12-21"]);
    expect(hits.every((h) => h.day.key === "Fourth Sunday of Advent")).toBe(true);
    const eve = preachedDays([doc("You Gotta Get Up: One More Sleep", ["2023-12-24"]), doc("Christmas Eve", ["2023-12-24"])]);
    expect(eve.map((h) => [str(h.doc.data.title), h.day.key])).toEqual([
      ["You Gotta Get Up: One More Sleep", "Fourth Sunday of Advent"],
      ["Christmas Eve", "Christmas Eve"],
    ]);
    expect(eve[0].also).toBe("Christmas Eve");
  });
});
