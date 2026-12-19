import { describe, expect, it } from "vitest";
import { liturgicalDay, localDate } from "../app/src/season";
import { preachedDays } from "../app/src/views/HistoryView";

const day = (iso: string) => liturgicalDay(localDate(iso)!);

describe("liturgicalDay", () => {
  it("names this Sunday and its lectionary year", () => {
    expect(day("2026-12-20")).toMatchObject({ key: "Fourth Sunday of Advent", year: "B" });
    expect(day("2023-12-24")?.key).toBe("Christmas Eve");
    expect(day("2020-12-20")).toMatchObject({ key: "Fourth Sunday of Advent", year: "B" });
    expect(day("2025-12-21")).toMatchObject({ key: "Fourth Sunday of Advent", year: "A" });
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
  });
});
