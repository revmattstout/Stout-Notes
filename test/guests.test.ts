import { describe, expect, it } from "vitest";
import { parse, serialize } from "../app/src/library";
import { GUESTS_FILE, readGuests, withGuest } from "../app/src/guests";

describe("guest preachers", () => {
  it("adds, changes and removes a Sunday, and survives a save", () => {
    let doc = withGuest(undefined, "2026-12-27", { name: "Rev. Jane Smith", note: "Christmas break" });
    doc = withGuest(doc, "2026-06-14", { name: "Bishop Lee", note: "" });
    doc = parse(GUESTS_FILE, "1", serialize(doc));
    expect([...readGuests(doc).keys()]).toEqual(["2026-06-14", "2026-12-27"]);
    expect(readGuests(doc).get("2026-12-27")).toEqual({ date: "2026-12-27", name: "Rev. Jane Smith", note: "Christmas break" });
    expect(doc.body).toContain("Dec 27, 2026: Rev. Jane Smith (Christmas break)");
    doc = withGuest(doc, "2026-06-14", { name: "Bishop Kim", note: "" });
    expect(readGuests(doc).get("2026-06-14")?.name).toBe("Bishop Kim");
    doc = withGuest(doc, "2026-12-27", undefined);
    expect([...readGuests(doc).keys()]).toEqual(["2026-06-14"]);
    expect(doc.rev).toBe("1");
  });
});
