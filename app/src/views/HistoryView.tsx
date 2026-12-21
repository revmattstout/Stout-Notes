import { useState } from "preact/hooks";
import { href, useLibrary } from "../App";
import { formatDate, list, localIsoDate, str, type Doc, type Library } from "../library";
import { comingSunday, liturgicalDay, liturgicalDays, localDate, type LiturgicalDay } from "../season";
import { churchesOn } from "../preaching";
import { StatusLine, Tabs, PageHeading } from "./LibraryView";

interface Hit {
  doc: Doc;
  date: string;
  day: LiturgicalDay;
  /** The other day in the Christian year that this date also was (Christmas Eve on a Sunday, say). */
  also?: string;
}

/** Every time each sermon was preached, labelled with its day in the Christian year. */
export function preachedDays(docs: Doc[]): Hit[] {
  const hits: Hit[] = [];
  for (const doc of docs)
    for (const date of list(doc.data.preached)) {
      const d = localDate(date);
      const days = d ? liturgicalDays(d) : [];
      if (!days.length) continue;
      // A Sunday that is also a holy day (Dec 24, say): a sermon named for the holy day
      // ("Christmas Eve") goes there; any other sermon that day counts for the Sunday.
      const named = `${str(doc.data.title)} ${list(doc.data.tags).join(" ")}`.toLowerCase();
      const day = days.slice(1).find((h) => named.includes(h.key.toLowerCase().replace(/ of the lord$/, ""))) ?? days[0];
      hits.push({ doc, date, day, also: days.length > 1 ? days.find((o) => o !== day)?.name : undefined });
    }
  return hits.sort((a, b) => b.date.localeCompare(a.date));
}

/** Past sermons for this Sunday in the Christian year: the same lectionary year first, then the other two. */
export function HistoryView({ lib }: { lib: Library }) {
  useLibrary(lib);
  const [offset, setOffset] = useState(0);
  const sunday = comingSunday(new Date());
  sunday.setDate(sunday.getDate() + offset * 7);
  const day = liturgicalDay(sunday)!;
  const hits = preachedDays(lib.sermons()).filter((h) => h.day.key === day.key);
  const same = hits.filter((h) => h.day.year === day.year);
  const other = hits.filter((h) => h.day.year !== day.year);

  return (
    <div class="page">
      <header class="topbar">
        <PageHeading lib={lib} title="History" />
        <nav>
          <a href={href({ name: "log" })}>Sermon log</a>
          <a href={href({ name: "settings" })}>Settings</a>
        </nav>
      </header>
      <StatusLine lib={lib} />
      <Tabs on="history" />

      <div class="history-day">
        <button aria-label="Previous Sunday" onClick={() => setOffset((o) => o - 1)}>
          ←
        </button>
        <div>
          <div class="history-name">{day.name}</div>
          <div class="muted small">
            Year {day.year} · {formatDate(localIsoDate(sunday))}
            {offset !== 0 && (
              <>
                {" · "}
                <button class="link" onClick={() => setOffset(0)}>
                  Back to this Sunday
                </button>
              </>
            )}
          </div>
        </div>
        <button aria-label="Next Sunday" onClick={() => setOffset((o) => o + 1)}>
          →
        </button>
      </div>

      <section>
        <h2>Year {day.year}</h2>
        <HitList hits={same} empty={`You haven't preached on the ${day.name} in Year ${day.year} yet.`} />
      </section>
      <section>
        <h2>Other years</h2>
        <HitList hits={other} empty={`Nothing for this day in Year ${(["A", "B", "C"] as const).filter((y) => y !== day.year).join(" or ")}.`} showYear />
      </section>
    </div>
  );
}

function HitList({ hits, empty, showYear }: { hits: Hit[]; empty: string; showYear?: boolean }) {
  if (!hits.length) return <p class="muted">{empty}</p>;
  return (
    <ul class="sermons">
      {hits.map((h) => (
        <li key={h.doc.path + h.date}>
          <a href={href({ name: "edit", path: h.doc.path })}>
            <span class="title">{str(h.doc.data.title)}</span>
            <span class="meta">
              {[formatDate(h.date) + (h.also ? ` (also ${h.also})` : ""), showYear ? `Year ${h.day.year}` : "", str(h.doc.data.scripture), churchesOn(h.doc, h.date).join(", ")].filter(Boolean).join(" · ")}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}
