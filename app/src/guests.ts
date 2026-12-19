// Guest preachers, marked by hand on Sundays in the sermon log. Kept in one
// note, "Sermon log/Guest preachers.md", so every device sees the same list.

import { formatDate, list, str, type Doc, type Library } from "./library";

export const GUESTS_FILE = "Sermon log/Guest preachers.md";

export interface Guest {
  date: string;
  name: string;
  note: string;
}

export function guestsDoc(lib: Library): Doc | undefined {
  return lib.docs.get(GUESTS_FILE);
}

/** Every guest preacher by date. */
export function readGuests(doc: Doc | undefined): Map<string, Guest> {
  const m = new Map<string, Guest>();
  if (!doc) return m;
  const dates = list(doc.data.guest_dates);
  const names = list(doc.data.guest_names);
  const notes = list(doc.data.guest_notes);
  dates.forEach((date, i) => m.set(date, { date, name: names[i] ?? "", note: notes[i] ?? "" }));
  return m;
}

/** The guests note with one date set (or cleared, when guest is undefined). */
export function withGuest(doc: Doc | undefined, date: string, guest: Omit<Guest, "date"> | undefined): Doc {
  const all = readGuests(doc);
  if (guest && (guest.name.trim() || guest.note.trim())) all.set(date, { date, name: guest.name.trim(), note: guest.note.trim() });
  else all.delete(date);
  const rows = [...all.values()].sort((a, b) => a.date.localeCompare(b.date));
  return {
    path: GUESTS_FILE,
    rev: doc?.rev ?? "",
    data: {
      ...(doc?.data ?? {}),
      title: "Guest preachers",
      type: "guest preachers",
      guest_dates: rows.map((g) => g.date),
      guest_names: rows.map((g) => g.name),
      guest_notes: rows.map((g) => g.note),
    },
    body:
      "Sundays when someone else preached. Edit them from the sermon log in Stout Notes.\n\n" +
      rows.map((g) => `- ${formatDate(g.date)}: ${g.name || "Guest preacher"}${g.note ? ` (${g.note})` : ""}`).join("\n") +
      "\n",
  };
}

export async function saveGuest(lib: Library, date: string, guest: Omit<Guest, "date"> | undefined): Promise<void> {
  await lib.save(withGuest(guestsDoc(lib), date, guest));
}

export function describeGuest(g: Guest): string {
  return `Guest preacher${g.name ? `: ${g.name}` : ""}${g.note ? ` · ${g.note}` : ""}`;
}

export function isGuestsDoc(d: Doc): boolean {
  return d.path === GUESTS_FILE || str(d.data.type) === "guest preachers";
}
