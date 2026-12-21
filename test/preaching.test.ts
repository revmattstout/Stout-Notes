import { describe, expect, it } from "vitest";
import { churchesOn, editPreaching, preachings, withPreaching, withoutPreaching } from "../app/src/preaching";
import type { Doc } from "../app/src/library";

const doc = (data: Doc["data"]): Doc => ({ path: "x.md", rev: "1", body: "", data });

describe("preaching dates with churches", () => {
  it("reads old sermons with dates only", () => {
    expect(preachings({ preached: ["2024-12-24"] })).toEqual([{ date: "2024-12-24", church: "" }]);
  });

  it("adds dates in order, each with its church", () => {
    let data = withPreaching({ preached: ["2026-03-01"], church: "Mosaic UMC" }, "2026-01-04", "Salem/Ray City");
    data = withPreaching(data, "2026-05-10", "Mosaic UMC");
    expect(data.preached).toEqual(["2026-01-04", "2026-03-01", "2026-05-10"]);
    expect(data.preached_at).toEqual(["Salem/Ray City", "", "Mosaic UMC"]);
  });

  it("edits and removes a date, dropping the church list when no date has one", () => {
    let data = withPreaching({}, "2026-01-04", "Salem");
    data = editPreaching(data, "2026-01-04", { date: "2026-01-11", church: "" });
    expect(data).toEqual({ preached: ["2026-01-11"] });
    data = withoutPreaching(withPreaching(data, "2026-02-01", "Mosaic"), "2026-01-11");
    expect(data).toEqual({ preached: ["2026-02-01"], preached_at: ["Mosaic"] });
  });

  it("finds the churches for a date, falling back to the Church field", () => {
    const d = doc({ preached: ["2026-01-04", "2026-07-12"], preached_at: ["Salem/Ray City", ""], church: "Mosaic UMC, Salem/Ray City" });
    expect(churchesOn(d, "2026-01-04")).toEqual(["Salem/Ray City"]);
    expect(churchesOn(d, "2026-07-12")).toEqual(["Mosaic UMC", "Salem/Ray City"]);
  });
});
