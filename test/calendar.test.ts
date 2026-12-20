import { describe, expect, it } from "vitest";
import { calendarYear, findCalendar, monthOfText, patchReadableStream, startPage } from "../app/src/views/PdfCalendar.js";

const months = ["2027-01", "2027-02", "2027-03", "2027-04", "2027-05", "2027-06", "2027-07", "2027-08", "2027-09", "2027-10", "2027-11", "2027-12"];

describe("lectionary calendar", () => {
  it("reads the month from a page", () => {
    expect(monthOfText("— WORSHIP PLANNING CALENDAR — January 2027 SUNDAY")).toBe("2027-01");
    expect(monthOfText("no month here")).toBeUndefined();
  });

  it("opens to this month, the first month before the calendar starts, and the last after it ends", () => {
    expect(startPage(months, new Date(2027, 5, 10))).toBe(6);
    expect(startPage(months, new Date(2026, 11, 19))).toBe(1);
    expect(startPage(months, new Date(2028, 1, 1))).toBe(12);
  });

  it("picks the latest year's calendar and finds its PDF", () => {
    const doc = (title: string, body: string, path: string) => ({ path, rev: "1", data: { title }, body });
    const cal = findCalendar([
      doc("Lectionary Calendar 2026", "[a](<attachments/x/a.pdf>)", "Reference/2025-10-01 Lectionary Calendar 2026.md"),
      doc("Lectionary Calendar 2027", "[b](<attachments/2026-11-03 Lectionary Calendar 2027/b 12MO.pdf>)", "Reference/2026-11-03 Lectionary Calendar 2027.md"),
      doc("Exegesis Template", "", "Reference/x.md"),
    ]);
    expect(cal?.year).toBe(2027);
    expect(cal?.pdf).toBe("Reference/attachments/2026-11-03 Lectionary Calendar 2027/b 12MO.pdf");
  });
});

describe("patchReadableStream", () => {
  it("lets for-await read a stream when the browser lacks it", async () => {
    class Plain {
      getReader() {
        const items = [1, 2, 3];
        return { read: async () => (items.length ? { done: false, value: items.shift() } : { done: true, value: undefined }), releaseLock() {} };
      }
    }
    patchReadableStream(Plain.prototype);
    const got: unknown[] = [];
    for await (const v of new Plain() as unknown as AsyncIterable<unknown>) got.push(v);
    expect(got).toEqual([1, 2, 3]);
  });
});

describe("calendarYear", () => {
  it("uses the year most pages name", () => {
    expect(calendarYear(["2027-12", "2028-01", "2028-02", undefined], "x.pdf", 2000)).toBe(2028);
  });
  it("falls back to the file name, then the given year", () => {
    expect(calendarYear([undefined], "UMC Calendar 2028 final.pdf", 2000)).toBe(2028);
    expect(calendarYear([], "calendar.pdf", 2029)).toBe(2029);
  });
});
