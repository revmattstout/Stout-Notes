import { describe, expect, it } from "vitest";
import { list, parse, serialize } from "../app/src/library";
import { newLog, sundaysOf, withPlan } from "../app/src/planning";

describe("planning ahead", () => {
  it("starts next year's log with every Sunday", () => {
    const log = newLog(2027, "Mosaic UMC");
    expect(log.path).toBe("Sermon log/2027 Mosaic UMC.md");
    expect(sundaysOf(2027)).toHaveLength(52);
    expect(list(log.data.dates)[0]).toBe("2027-01-03");
    expect(list(log.data.date_series).every((s) => s === "")).toBe(true);
    expect(newLog(2027, "Salem/Ray City").path).toBe("Sermon log/2027 Salem Ray City.md");
  });

  it("plans a series over several Sundays and survives a save", () => {
    let log = withPlan(newLog(2027, "Mosaic UMC"), ["2027-01-03", "2027-01-10", "2027-01-17"], "Star Words", "Star Word: Hope");
    log = parse(log.path, "1", serialize(log));
    const dates = list(log.data.dates);
    const series = list(log.data.date_series);
    const text = list(log.data.date_text);
    expect(series.slice(0, 4)).toEqual(["Star Words", "Star Words", "Star Words", ""]);
    expect(text[0]).toBe("Star Word: Hope");
    expect(text[1]).toBe("");
    expect(list(log.data.series_names)).toEqual(["Star Words"]);
    expect(dates).toHaveLength(52);
  });

  it("adds a date the log didn't list, in order", () => {
    const log = { path: "Sermon log/2026 X.md", rev: "1", body: "", data: { dates: ["2026-12-06", "2026-12-13"], date_series: ["A", "A"], date_text: ["a", "b"] } };
    const out = withPlan(log, ["2026-12-20", "2026-12-27"], "Christmas", "");
    expect(list(out.data.dates)).toEqual(["2026-12-06", "2026-12-13", "2026-12-20", "2026-12-27"]);
    expect(list(out.data.date_series)).toEqual(["A", "A", "Christmas", "Christmas"]);
    expect(list(out.data.date_text)).toEqual(["a", "b", "", ""]);
  });
});
