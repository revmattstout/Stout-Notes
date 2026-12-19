import { describe, expect, it } from "vitest";
import { adventStart, easter, seasonOf } from "../app/src/season.js";

const d = (s: string) => new Date(`${s}T12:00:00`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

describe("liturgical season", () => {
  it("finds Easter and Advent", () => {
    expect(iso(easter(2026))).toBe("2026-04-05");
    expect(iso(easter(2027))).toBe("2027-03-28");
    expect(iso(adventStart(2026))).toBe("2026-11-29");
    expect(iso(adventStart(2027))).toBe("2027-11-28");
  });
  it("names the season and color", () => {
    const cases: [string, string, string][] = [
      ["2026-12-19", "Advent", "purple"],
      ["2026-12-25", "Christmas", "white"],
      ["2027-01-03", "Christmas", "white"],
      ["2027-01-06", "Epiphany", "white"],
      ["2027-01-10", "Baptism of the Lord", "white"],
      ["2027-01-20", "Season after Epiphany", "green"],
      ["2027-02-07", "Transfiguration Sunday", "white"],
      ["2027-02-10", "Lent", "purple"],
      ["2027-03-21", "Holy Week", "red"],
      ["2027-03-26", "Good Friday", "black"],
      ["2027-03-28", "Easter", "white"],
      ["2027-05-16", "Pentecost", "red"],
      ["2027-05-23", "Trinity Sunday", "white"],
      ["2027-07-04", "Season after Pentecost", "green"],
      ["2027-11-21", "Christ the King", "white"],
      ["2027-11-28", "Advent", "purple"],
    ];
    for (const [date, name, color] of cases) expect([date, seasonOf(d(date)).name, seasonOf(d(date)).color]).toEqual([date, name, color]);
  });
});

describe("Sunday names and lectionary year", () => {
  it("names the coming Sunday", async () => {
    const { seasonLabel, sundayName, lectionaryYear } = await import("../app/src/season.js");
    expect(seasonLabel(d("2026-12-19"))).toBe("Fourth Sunday of Advent · Year B");
    expect(seasonLabel(d("2026-11-28"))).toBe("First Sunday of Advent · Year B");
    expect(seasonLabel(d("2026-11-20"))).toBe("Christ the King Sunday · Year A");
    expect(lectionaryYear(d("2025-11-30"))).toBe("A");
    expect(lectionaryYear(d("2024-12-01"))).toBe("C");
    const cases: [string, string][] = [
      ["2026-12-27", "First Sunday after Christmas Day"],
      ["2027-01-03", "Second Sunday after Christmas Day"],
      ["2027-01-10", "Baptism of the Lord"],
      ["2027-01-17", "Second Sunday after the Epiphany"],
      ["2027-02-07", "Transfiguration Sunday"],
      ["2027-02-14", "First Sunday in Lent"],
      ["2027-03-14", "Fifth Sunday in Lent"],
      ["2027-03-21", "Palm/Passion Sunday"],
      ["2027-03-28", "Easter Sunday"],
      ["2027-04-04", "Second Sunday of Easter"],
      ["2027-05-09", "Seventh Sunday of Easter"],
      ["2027-05-16", "Day of Pentecost"],
      ["2027-05-23", "Trinity Sunday"],
      ["2027-05-30", "Second Sunday after Pentecost"],
      ["2027-11-21", "Christ the King Sunday"],
    ];
    for (const [date, name] of cases) expect([date, sundayName(d(date))]).toEqual([date, name]);
  });
});
