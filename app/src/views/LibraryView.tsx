import { useMemo, useState } from "preact/hooks";
import { serviceName } from "../storage/connection";
import { APP_NAME, BLANK } from "../edition";
import { comingSunday, seasonIcon, seasonLabel, seasonOf } from "../season";
import { currentSeriesName } from "../planning";
import { quoteOfTheDay } from "../dailyQuote";
import { go, href, useLibrary } from "../App";
import { docDate, formatDate, list, localIsoDate, str, type Doc, type Library } from "../library";
import { getPref, setPref } from "../prefs";
import { PdfCalendar } from "./PdfCalendar";

const BOOK_ORDER = [
  "Genesis", "Exodus", "Leviticus", "Numbers", "Deuteronomy", "Joshua", "Judges", "Ruth", "1 Samuel", "2 Samuel",
  "1 Kings", "2 Kings", "1 Chronicles", "2 Chronicles", "Ezra", "Nehemiah", "Esther", "Job", "Psalm", "Proverbs",
  "Ecclesiastes", "Song of Solomon", "Isaiah", "Jeremiah", "Lamentations", "Ezekiel", "Daniel", "Hosea", "Joel",
  "Amos", "Obadiah", "Jonah", "Micah", "Nahum", "Habakkuk", "Zephaniah", "Haggai", "Zechariah", "Malachi",
  "Matthew", "Mark", "Luke", "John", "Acts", "Romans", "1 Corinthians", "2 Corinthians", "Galatians", "Ephesians",
  "Philippians", "Colossians", "1 Thessalonians", "2 Thessalonians", "1 Timothy", "2 Timothy", "Titus", "Philemon",
  "Hebrews", "James", "1 Peter", "2 Peter", "1 John", "2 John", "3 John", "Jude", "Revelation",
];

export function bookOf(scripture: string): string | undefined {
  const m = /^((?:[123] )?[A-Za-z][A-Za-z ]*?) \d/.exec(scripture.trim());
  return m ? m[1] : undefined;
}

type GroupBy = "year" | "book" | "series";

export function LibraryView({ lib }: { lib: Library }) {
  useLibrary(lib);
  const [query, setQuery] = useState("");
  const [groupBy, setGroupBy] = useState<GroupBy>(() => (getPref("stout-notes:group") as GroupBy) || "year");
  const [creating, setCreating] = useState(false);

  const sermons = lib.sermons();
  const q = query.trim().toLowerCase();
  const matches = useMemo(
    () =>
      q
        ? sermons.filter((d) =>
            [str(d.data.title), str(d.data.scripture), str(d.data.series), list(d.data.tags).join(" "), d.body]
              .join("\n")
              .toLowerCase()
              .includes(q),
          )
        : sermons,
    [sermons, q],
  );

  const current = lib.currentSeries().filter((d) => matches.includes(d));
  const archive = matches.filter((d) => !current.includes(d));
  const groups = group(archive, groupBy);

  const newSermon = async () => {
    setCreating(true);
    try {
      const doc = await lib.createSermon("New sermon");
      go({ name: "edit", path: doc.path });
    } finally {
      setCreating(false);
    }
  };

  const [archiveOpen, setArchiveOpen] = useState(() => getPref("stout-notes:archive-open") !== "0");
  const showArchive = archiveOpen || !!q;
  const toggleArchive = () => {
    setArchiveOpen(!showArchive);
    setPref("stout-notes:archive-open", showArchive ? "0" : "1");
    if (q) setQuery("");
  };

  const setGroup = (g: GroupBy) => {
    setGroupBy(g);
    setPref("stout-notes:group", g);
  };

  return (
    <div class="page">
      <header class="topbar">
        <PageHeading lib={lib} title="Sermons" />
        <nav>
          <a href={href({ name: "log" })}>Sermon log</a>
          <a href={href({ name: "settings" })}>Settings</a>
          <button class="primary" onClick={newSermon} disabled={creating}>
            New sermon
          </button>
        </nav>
      </header>
      <StatusLine lib={lib} />
      <Tabs on="library" />
      <input
        class="search"
        type="search"
        placeholder="Search titles, passages, series, tags and text"
        value={query}
        onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
      />

      {current.length > 0 && (
        <section>
          <h2>Current series</h2>
          <CurrentList lib={lib} docs={current} searching={!!q} />
        </section>
      )}

      <section>
        <div class="section-head">
          <h2>
            <button class="section-toggle" aria-expanded={showArchive} onClick={() => toggleArchive()}>
              <span class="caret">{showArchive ? "▾" : "▸"}</span> Archive <span class="count">{archive.length}</span>
            </button>
          </h2>
          {showArchive && (
            <div class="segmented" role="group" aria-label="Group archive by">
              {(["year", "book", "series"] as GroupBy[]).map((g) => (
                <button key={g} class={groupBy === g ? "on" : ""} onClick={() => setGroup(g)}>
                  By {g}
                </button>
              ))}
            </div>
          )}
        </div>
        {showArchive && (
          <>
            {groups.map(([label, docs]) => (
              <details key={label} open={!!q || groups.length <= 3}>
                <summary>
                  {label} <span class="count">{docs.length}</span>
                </summary>
                <SermonList docs={docs} />
              </details>
            ))}
            {!archive.length && <p class="muted">{q ? "No sermons match." : "No archived sermons yet."}</p>}
          </>
        )}
      </section>

      {!q && <DailyQuoteCard lib={lib} />}
    </div>
  );
}

export function Tabs({ on }: { on: "library" | "reference" | "history" | "occasions" | "readwise" }) {
  return (
    <nav class="tabs" aria-label="Sections">
      <a href={href({ name: "library" })} class={on === "library" ? "on" : ""}>
        Sermons
      </a>
      <a href={href({ name: "reference" })} class={on === "reference" ? "on" : ""}>
        Reference material
      </a>
      <a href={href({ name: "history" })} class={on === "history" ? "on" : ""}>
        History
      </a>
      <a href={href({ name: "occasions" })} class={on === "occasions" ? "on" : ""}>
        Weddings &amp; funerals
      </a>
      <a href={href({ name: "readwise" })} class={on === "readwise" ? "on" : ""}>
        Readwise
      </a>
    </nav>
  );
}

/** Notes kept close at hand that aren't sermons: templates, calendars, checklists. */
export function ReferenceView({ lib }: { lib: Library }) {
  useLibrary(lib);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const q = query.trim().toLowerCase();
  const docs = lib
    .reference()
    .filter((d) => !q || [str(d.data.title), list(d.data.tags).join(" "), d.body].join("\n").toLowerCase().includes(q))
    .sort((a, b) => str(a.data.title).localeCompare(str(b.data.title)));

  const newNote = async () => {
    setCreating(true);
    try {
      const doc = await lib.createReference("New note");
      go({ name: "edit", path: doc.path });
    } finally {
      setCreating(false);
    }
  };

  return (
    <div class="page">
      <header class="topbar">
        <PageHeading lib={lib} title="Reference material" />
        <nav>
          <a href={href({ name: "log" })}>Sermon log</a>
          <a href={href({ name: "settings" })}>Settings</a>
          <button class="primary" onClick={newNote} disabled={creating}>
            New note
          </button>
        </nav>
      </header>
      <StatusLine lib={lib} />
      <Tabs on="reference" />
      <PdfCalendar lib={lib} docs={lib.reference()} />
      <input
        class="search"
        type="search"
        placeholder="Search reference material"
        value={query}
        onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
      />
      <ul class="sermons">
        {docs.map((d) => (
          <li key={d.path}>
            <a href={href({ name: "edit", path: d.path })}>
              <span class="title">{str(d.data.title)}</span>
              {list(d.data.tags).length > 0 && <span class="meta">{list(d.data.tags).join(", ")}</span>}
            </a>
          </li>
        ))}
      </ul>
      {!docs.length && <p class="muted">{q ? "Nothing matches." : "No reference material yet."}</p>}
    </div>
  );
}

function group(docs: Doc[], by: GroupBy): [string, Doc[]][] {
  const map = new Map<string, Doc[]>();
  for (const d of docs) {
    const key =
      by === "year"
        ? docDate(d).slice(0, 4) || "Undated"
        : by === "book"
          ? bookOf(str(d.data.scripture)) ?? "No passage"
          : str(d.data.series) || "No series";
    const l = map.get(key) ?? [];
    l.push(d);
    map.set(key, l);
  }
  const entries = [...map.entries()];
  for (const [, l] of entries) l.sort((a, b) => docDate(b).localeCompare(docDate(a)));
  if (by === "year") entries.sort((a, b) => b[0].localeCompare(a[0]));
  else if (by === "book")
    entries.sort((a, b) => rank(a[0]) - rank(b[0]));
  else entries.sort((a, b) => a[0].localeCompare(b[0]));
  return entries;
}

function rank(book: string): number {
  const i = BOOK_ORDER.indexOf(book === "Psalms" ? "Psalm" : book);
  return i < 0 ? 999 : i;
}

/**
 * Current-series sermons grouped by series (each series in its preaching order). A sermon with no series stands on its own.
 * Groups and one-off sermons go in date order by their earliest planned date; those with no planned date follow, in preaching order.
 */
export function groupCurrent(docs: Doc[]): [string, Doc[]][] {
  const groups: [string, Doc[]][] = [];
  const bySeries = new Map<string, Doc[]>();
  for (const d of docs) {
    const s = str(d.data.series);
    if (!s) groups.push(["", [d]]);
    else if (bySeries.has(s)) bySeries.get(s)!.push(d);
    else {
      const list = [d];
      bySeries.set(s, list);
      groups.push([s, list]);
    }
  }
  // Within a series, sermons with a planned date go in date order; undated ones follow in the order they were arranged.
  for (const [, list] of groups)
    list.sort((a, b) => {
      const pa = str(a.data.planned), pb = str(b.data.planned);
      return pa && pb ? pa.localeCompare(pb) : pa ? -1 : pb ? 1 : 0;
    });
  const firstPlanned = (list: Doc[]) => list.map((d) => str(d.data.planned)).filter(Boolean).sort()[0] ?? "";
  const keyed = groups.map((g, i) => ({ g, i, date: firstPlanned(g[1]) }));
  keyed.sort((a, b) => (a.date && b.date ? a.date.localeCompare(b.date) : a.date ? -1 : b.date ? 1 : 0) || a.i - b.i);
  return keyed.map((k) => k.g);
}

const CLOSED_PREF = "stout-notes:current-closed";

/** The current series, grouped by series (each one folds). Planned sermons go by date; undated ones have arrows to arrange them. */
function CurrentList({ lib, docs, searching }: { lib: Library; docs: Doc[]; searching: boolean }) {
  const [busy, setBusy] = useState(false);
  const [closed, setClosed] = useState<string[]>(() => {
    try {
      return JSON.parse(getPref(CLOSED_PREF) || "[]") as string[];
    } catch {
      return [];
    }
  });
  const toggle = (series: string) => {
    const next = closed.includes(series) ? closed.filter((s) => s !== series) : [...closed, series];
    setClosed(next);
    setPref(CLOSED_PREF, JSON.stringify(next));
  };
  const move = async (d: Doc, delta: -1 | 1) => {
    setBusy(true);
    try {
      await lib.reorderCurrent(d, delta);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {groupCurrent(docs).map(([series, list]) => {
        const open = searching || !closed.includes(series);
        const undated = list.filter((d) => !str(d.data.planned));
        return (
          <div class={series ? "series-group" : "series-group one-off"} key={series || list[0].path}>
            {series && (
              <h3>
              <button class="section-toggle" aria-expanded={open} onClick={() => toggle(series)}>
                <span class="caret">{open ? "▾" : "▸"}</span> {series || "No series"} <span class="count">{list.length}</span>
              </button>
              </h3>
            )}
            {(open || !series) && (
              <ul class="sermons current">
                {list.map((d) => (
                  <li key={d.path}>
                    <a href={href({ name: "edit", path: d.path })}>
                      <span class="title">{str(d.data.title)}</span>
                      {str(d.data.scripture) && <span class="meta">{str(d.data.scripture)}</span>}
                      {str(d.data.planned) && <span class="planned-tag">Planned for {formatDate(str(d.data.planned))}</span>}
                    </a>
                    {!searching && !str(d.data.planned) && undated.length > 1 && (
                      <span class="reorder">
                        <button aria-label={`Move ${str(d.data.title)} up`} disabled={busy || d === undated[0]} onClick={() => void move(d, -1)}>
                          ↑
                        </button>
                        <button aria-label={`Move ${str(d.data.title)} down`} disabled={busy || d === undated[undated.length - 1]} onClick={() => void move(d, 1)}>
                          ↓
                        </button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </>
  );
}

function SermonList({ docs }: { docs: Doc[] }) {
  return (
    <ul class="sermons">
      {docs.map((d) => (
        <li key={d.path}>
          <a href={href({ name: "edit", path: d.path })}>
            <span class="title">{str(d.data.title)}</span>
            <span class="meta">
              {[str(d.data.scripture), str(d.data.series), docDate(d) && formatDate(docDate(d))].filter(Boolean).join(" · ")}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** The page title with the season's logo, this Sunday's place in the Christian year, and the current preaching series. */
export function PageHeading({ lib, title }: { lib: Library; title: string }) {
  const series = currentSeriesName(lib, localIsoDate(comingSunday()));
  return (
    <div class="heading">
      <h1 class="with-logo">
        <img class="logo" src={seasonIcon()} alt="Stout Notes" width={40} height={40} />
        {title}
      </h1>
      <span class="season-tag" title={`This Sunday in the Christian year. Today is in ${seasonOf().name}, which sets the app's colors.`}>
        {seasonLabel()}
      </span>
      {series && <span class="series-tag">{series}</span>}
    </div>
  );
}

export function StatusLine({ lib }: { lib: Library }) {
  const s = lib.status;
  const where =
    lib.store.kind !== "demo"
      ? ""
      : BLANK
        ? `Welcome to ${APP_NAME}! These are sample sermons, kept only in this browser so you can look around. When you're ready, connect Dropbox, Google Drive or OneDrive in Settings: your own sermons then live there, as files you own, and sync to all your devices.`
        : "Sample library in this browser. Connect your cloud service in Settings to use your sermons.";
  if (s.kind === "loading" && s.total > 0)
    return (
      <p class="status">
        Syncing from {serviceName(lib.store.kind)}: {s.done} of {s.total}
      </p>
    );
  if (s.kind === "error") return <p class="status error">{s.message}</p>;
  if (s.kind === "offline")
    return (
      <p class="status offline">
        No internet: showing the copy saved on this device.
        {lib.pendingCount > 0 && ` ${lib.pendingCount === 1 ? "1 change" : `${lib.pendingCount} changes`} will upload when you're back online.`}
      </p>
    );
  return where ? <p class="status">{where}</p> : null;
}

/** A quote a day from Readwise about faith or preaching, under the archive. */
function DailyQuoteCard({ lib }: { lib: Library }) {
  const quote = useMemo(() => quoteOfTheDay(lib.readwise()), [lib.docs.size, lib.status.kind, localIsoDate(new Date())]);
  const [copied, setCopied] = useState(false);
  if (!quote) return null;
  const by = [str(quote.doc.data.author), str(quote.doc.data.title)].filter(Boolean);
  return (
    <section class="daily-quote">
      <h2>Quote for today</h2>
      <figure>
        <blockquote>{quote.text}</blockquote>
        <figcaption>
          — {by.join(", ")}
          {quote.meta ? <span class="muted"> · {quote.meta.split(" · ")[0]}</span> : null}
        </figcaption>
      </figure>
      <div class="row">
        <a href={href({ name: "edit", path: quote.doc.path })}>Open in Readwise notes</a>
        <button
          class="link"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(`${quote.text}\n— ${by.join(", ")}`);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } catch {
              /* select the text instead */
            }
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </section>
  );
}
