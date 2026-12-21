import { describe, expect, it } from "vitest";
import { churchKey, churchSlots, churchTabs } from "../app/src/views/LogView";
import type { Doc } from "../app/src/library";

const doc = (title: string, church = ""): Doc => ({ path: `${title}.md`, rev: "1", body: "", data: { title, ...(church ? { church } : {}) } });
const entry = (church: string, text: string, series = "") => ({ church, text, series, description: "" });

describe("church tabs in the sermon log", () => {
  it("treats UMC suffixes and case as the same church", () => {
    expect(churchKey("Mosaic UMC")).toBe(churchKey("mosaic"));
    expect(churchTabs(["Mosaic", "Mosaic UMC", "", "Salem/Ray City"])).toEqual([
      { key: "mosaic", name: "Mosaic UMC" },
      { key: "salem/ray city", name: "Salem/Ray City" },
    ]);
  });

  it("puts a sermon preached at two churches under both", () => {
    const d = doc("Shalom in the Fire", "Mosaic UMC, Salem/Ray City");
    const slots = churchSlots(
      ["2026-07-12"],
      new Map([["2026-07-12", [d]]]),
      new Map([["2026-07-12", [entry("Mosaic UMC", "Shalom in the Fire", "Shalom"), entry("Salem/Ray City", "Shalom in the Fire")]]]),
    );
    expect(slots.map((s) => [s.church, s.docs.map((x) => x.data.title), s.entry.series])).toEqual([
      ["Mosaic UMC", ["Shalom in the Fire"], "Shalom"],
      ["Salem/Ray City", ["Shalom in the Fire"], ""],
    ]);
  });

  it("keeps different sermons at different churches apart, and empty Sundays with the main church", () => {
    const a = doc("Morning");
    const b = doc("Evening");
    const slots = churchSlots(
      ["2026-01-04", "2026-01-11"],
      new Map([["2026-01-04", [a, b]]]),
      new Map([["2026-01-04", [entry("Mosaic UMC", "Morning"), entry("Salem", "Evening")]]]),
    );
    expect(slots.map((s) => [s.date, s.church, s.docs.map((x) => x.data.title)])).toEqual([
      ["2026-01-04", "Mosaic UMC", ["Morning"]],
      ["2026-01-04", "Salem", ["Evening"]],
      ["2026-01-11", "", []],
    ]);
  });
});

describe("several churches on one date", () => {
  it("files the sermon under every church named for that date", () => {
    const d: Doc = { path: "a.md", rev: "1", body: "", data: { title: "Christmas Eve", preached: ["2026-12-24"], preached_at: ["Mosaic UMC, Ray City UMC, Salem UMC"] } };
    const slots = churchSlots(["2026-12-24"], new Map([["2026-12-24", [d]]]), new Map());
    expect(slots.map((s) => s.church)).toEqual(["Mosaic UMC", "Ray City UMC", "Salem UMC"]);
    expect(churchTabs(slots.map((s) => s.church)).map((t) => t.name)).toEqual(["Mosaic UMC", "Ray City UMC", "Salem UMC"]);
  });
});

describe("old log lines for moved sermons", () => {
  it("drops a church's old line when the sermon it names is now filed elsewhere", () => {
    const d: Doc = { path: "a.md", rev: "1", body: "", data: { title: "Shalom in the Fire", preached: ["2026-07-12"], preached_at: ["Mosaic UMC"] } };
    const slots = churchSlots(
      ["2026-07-12"],
      new Map([["2026-07-12", [d]]]),
      new Map([["2026-07-12", [entry("Mosaic UMC", "Shalom in the Fire", "Shalom"), entry("Salem/Ray City", "Shalom in the Fire")]]]),
    );
    expect(slots.map((s) => [s.church, s.entry.series, s.docs.length])).toEqual([["Mosaic UMC", "Shalom", 1]]);
  });
});
