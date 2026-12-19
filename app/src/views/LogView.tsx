// The sermon log: every Sunday of the year and what was preached, grouped by
// church and series. Imported years take their series headings (and guest
// preachers) from the old Evernote log notes; anything newer is grouped by
// each sermon's own series and church fields.

import { useMemo, useState } from "preact/hooks";
import { marked } from "marked";
import { go, href, useLibrary } from "../App";
import { planSundays } from "../planning";
import {
  formatDate,
  list,
  localIsoDate,
  str,
  type Doc,
  type Library,
} from "../library";
import {
  describeGuest,
  guestsDoc,
  isGuestsDoc,
  readGuests,
  saveGuest,
  type Guest,
} from "../guests";

interface Row {
  date: string;
  docs: Doc[];
  /** What the old log said for this day, when no sermon file matches (a guest preacher, say). */
  note?: string;
}

interface Group {
  key: string;
  church: string;
  series: string;
  description: string;
  rows: Row[];
  /** The series name the old log used for these days, so guest Sundays stay with their series after a rename. */
  logSeries: Set<string>;
}

export function LogView({ lib, year }: { lib: Library; year?: string }) {
  useLibrary(lib);
  const version = [...lib.docs.values()].map((d) => d.rev).join();
  const byDate = useMemo(() => {
    const m = new Map<string, Doc[]>();
    for (const d of lib.sermons())
      for (const p of list(d.data.preached)) m.set(p, [...(m.get(p) ?? []), d]);
    // Sermons planned for a Sunday show there too, so the year ahead can be laid out.
    for (const d of lib.currentSeries()) {
      const p = str(d.data.planned);
      if (p && !list(d.data.preached).includes(p)) m.set(p, [...(m.get(p) ?? []), d]);
    }
    return m;
  }, [lib.docs.size, lib.status.kind, version]);
  const oldLogs = useMemo(
    () =>
      [...lib.docs.values()]
        .filter((d) => str(d.data.type) === "sermon log" && !isGuestsDoc(d))
        .sort((a, b) => a.path.localeCompare(b.path)),
    [lib.docs.size, lib.status.kind, version],
  );

  const guests = readGuests(guestsDoc(lib));
  const logYears = oldLogs.map((d) => str(d.data.year)).filter(Boolean);
  const years = [
    ...new Set(
      [...byDate.keys()]
        .map((d) => d.slice(0, 4))
        .concat(logYears, String(new Date().getFullYear())),
    ),
  ]
    .sort()
    .reverse();
  const thisYear = String(new Date().getFullYear());
  const y = year ?? (years.includes(thisYear) ? thisYear : years[0]);
  const yearLogs = oldLogs.filter(
    (d) => str(d.data.year) === y || d.path.startsWith(`Sermon log/${y}`),
  );

  // What each old log says about each of its dates: church, series, and the line's text.
  const logged = new Map<
    string,
    { church: string; series: string; description: string; text: string }[]
  >();
  for (const d of yearLogs) {
    const church = str(d.data.church);
    const dates = list(d.data.dates);
    const series = list(d.data.date_series);
    const texts = list(d.data.date_text);
    const names = list(d.data.series_names);
    const descriptions = list(d.data.series_descriptions);
    dates.forEach((date, i) => {
      const s = series[i] ?? "";
      const description = descriptions[names.indexOf(s)] ?? "";
      logged.set(date, [
        ...(logged.get(date) ?? []),
        { church, series: s, description, text: texts[i] ?? "" },
      ]);
    });
  }

  // Every Sunday of the year, plus any other day something was preached or logged.
  const days = new Set<string>();
  for (
    let d = new Date(Number(y), 0, 1);
    d.getFullYear() === Number(y);
    d.setDate(d.getDate() + 1)
  ) {
    if (d.getDay() === 0) days.add(localIsoDate(d));
  }
  for (const k of [...byDate.keys(), ...logged.keys(), ...guests.keys()])
    if (k.startsWith(y)) days.add(k);

  // Group the days: every Sunday with the same series (at the same church)
  // goes under one heading for the year, placed where the series first appears.
  const groups: Group[] = [];
  const byKey = new Map<string, Group>();
  // The old log's series name → the series its sermons now carry, so guest Sundays follow a rename.
  const renamed = new Map<string, string>();
  let loose: Group | undefined;
  for (const date of [...days].sort()) {
    const docs = byDate.get(date) ?? [];
    for (const entry of logged.get(date) ?? [
      { church: "", series: "", description: "", text: "" },
    ]) {
      // When two churches heard different sermons that day, show each its own.
      const named = entry.text
        ? docs.filter((d) => sameTitle(str(d.data.title), entry.text))
        : [];
      const shown = named.length ? named : docs;
      const doc = shown[0];
      const row: Row = {
        date,
        docs: shown,
        note: shown.length ? undefined : entry.text || undefined,
      };
      // A sermon's own Series field decides its group, so editing the note moves it in the log.
      // The old log supplies the church, and the series for days with no sermon (guest preachers).
      let { church, series, description } = entry;
      if (doc) {
        if (!entry.text)
          church = str(doc.data.church).split(",").at(-1)!.trim();
        series = str(doc.data.series);
        description =
          str(doc.data.series_description) ||
          (series === entry.series ? entry.description : "");
        if (entry.series) renamed.set(`${church}\u0000${entry.series}`, series);
      } else if (entry.series) {
        series = renamed.get(`${church}\u0000${entry.series}`) ?? series;
      }
      // Sundays with no series yet stay in date order, in runs, so a run can be given a series.
      if (!series) {
        if (!loose || loose.church !== church)
          groups.push(
            (loose = {
              key: `loose-${date}-${church}`,
              church,
              series: "",
              description: "",
              rows: [],
              logSeries: new Set<string>(),
            }),
          );
        loose.logSeries.add(entry.series);
        loose.rows.push(row);
        continue;
      }
      loose = undefined;
      const key = `${church}\u0000${series}`;
      let g = byKey.get(key);
      if (!g) {
        g = {
          key,
          church,
          series,
          description,
          rows: [],
          logSeries: new Set<string>(),
        };
        byKey.set(key, g);
        groups.push(g);
      }
      if (!g.description && description) g.description = description;
      g.logSeries.add(entry.series);
      g.rows.push(row);
    }
  }

  return (
    <div class="page">
      <header class="topbar">
        <a href="#/" class="back">
          ← Sermons
        </a>
        <h1>Sermon log</h1>
        <select
          value={y}
          onChange={(e) =>
            go({ name: "log", year: (e.target as HTMLSelectElement).value })
          }
        >
          {years.map((yr) => (
            <option key={yr}>{yr}</option>
          ))}
        </select>
      </header>
      {groups.map((g) => (
        <section key={g.key} class="log-group">
          {(g.series || g.church) && (
            <SeriesHeader lib={lib} group={g} logs={yearLogs} />
          )}
          <table class="log">
            <tbody>
              {g.rows.map((r) => (
                <LogRow
                  key={r.date}
                  lib={lib}
                  row={r}
                  guest={guests.get(r.date)}
                  series={g.series}
                />
              ))}
            </tbody>
          </table>
        </section>
      ))}
      {yearLogs.filter((d) => str(d.data.source) !== "stout notes").map((oldLog) => (
        <details class="old-log" key={oldLog.path}>
          <summary>
            Your {str(oldLog.data.title) || y} log from Evernote
          </summary>
          <div
            class="prose"
            dangerouslySetInnerHTML={{
              __html: rewriteLinks(
                marked.parse(oldLog.body, { async: false }) as string,
                oldLog.path,
              ),
            }}
          />
        </details>
      ))}
    </div>
  );
}

/** One day in the log. "Guest" marks (or unmarks) a guest preacher for that day. */
function LogRow({
  lib,
  row: r,
  guest,
  series,
}: {
  lib: Library;
  row: Row;
  guest?: Guest;
  series: string;
}) {
  const [editing, setEditing] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const save = async (value: { name: string; note: string } | undefined) => {
    setBusy(true);
    setError(undefined);
    try {
      await saveGuest(lib, r.date, value);
      setEditing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <tr class={r.docs.length || r.note || guest ? "" : "empty"}>
      <td class="date">{formatDate(r.date)}</td>
      <td colSpan={editing || planning ? 2 : 1}>
        {r.docs.map((d) => (
          <div key={d.path}>
            <a href={href({ name: "edit", path: d.path })}>
              {str(d.data.title)}
            </a>
            {str(d.data.scripture) && (
              <span class="muted"> · {str(d.data.scripture)}</span>
            )}
            {str(d.data.planned) === r.date && !list(d.data.preached).includes(r.date) && (
              <span class="planned-tag"> · planned</span>
            )}
          </div>
        ))}
        {planning && <PlanEditor lib={lib} row={r} series={series} onDone={() => setPlanning(false)} />}
        {guest && !editing && <div class="guest">{describeGuest(guest)}</div>}
        {r.note && !guest && !planning && <span class="muted">{r.note}</span>}
        {editing && (
          <div class="guest-edit">
            <label>
              Guest preacher
              <input
                value={name}
                autoFocus
                onInput={(e) => setName((e.target as HTMLInputElement).value)}
                placeholder="Name, e.g. Rev. Jane Smith"
              />
            </label>
            <label>
              Note (optional)
              <input
                value={note}
                onInput={(e) => setNote((e.target as HTMLInputElement).value)}
                placeholder="e.g. Bishop's visit, I was on vacation"
              />
            </label>
            {error && <p class="error">{error}</p>}
            <div class="row">
              <button
                class="primary"
                disabled={busy}
                onClick={() => void save({ name, note })}
              >
                {busy ? "Saving…" : "Save"}
              </button>
              {guest && (
                <button disabled={busy} onClick={() => void save(undefined)}>
                  Remove guest
                </button>
              )}
              <button disabled={busy} onClick={() => setEditing(false)}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </td>
      {!editing && !planning && (
        <td class="guest-cell">
          {!r.docs.length && !guest && (
            <button class="edit-series" title="Give this Sunday a placeholder series and title" onClick={() => setPlanning(true)}>
              Plan
            </button>
          )}
          {
            <button
              class="edit-series"
              title={
                guest
                  ? "Change or remove the guest preacher"
                  : "Mark a guest preacher for this Sunday"
              }
              onClick={() => {
                setName(guest?.name ?? (r.docs.length ? "" : (r.note ?? "")));
                setNote(guest?.note ?? "");
                setEditing(true);
              }}
            >
              {guest ? "Edit guest" : "Guest"}
            </button>
          }
        </td>
      )}
    </tr>
  );
}

/** Plans a Sunday with no sermon yet: a placeholder series (for it and the Sundays after) and title. */
function PlanEditor({ lib, row: r, series: current, onDone }: { lib: Library; row: Row; series: string; onDone: () => void }) {
  const [series, setSeries] = useState(current);
  const [title, setTitle] = useState(r.note ?? "");
  const [weeks, setWeeks] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const save = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await planSundays(lib, r.date, weeks, series.trim(), title.trim());
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="guest-edit">
      <label>
        Series
        <input value={series} autoFocus list="plan-series" onInput={(e) => setSeries((e.target as HTMLInputElement).value)} placeholder="e.g. Advent 2027" />
        <datalist id="plan-series">
          {lib.seriesNames().map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
      </label>
      <label>
        Working title (optional)
        <input value={title} onInput={(e) => setTitle((e.target as HTMLInputElement).value)} placeholder="A placeholder for this Sunday" />
      </label>
      <label>
        Number of Sundays in this series, starting here
        <input type="number" min={1} max={52} value={weeks} onInput={(e) => setWeeks(Math.max(1, Number((e.target as HTMLInputElement).value) || 1))} />
      </label>
      {error && <p class="error">{error}</p>}
      <div class="row">
        <button class="primary" disabled={busy} onClick={() => void save()}>
          {busy ? "Saving…" : "Save"}
        </button>
        <button disabled={busy} onClick={onDone}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/** A series heading; Edit renames the series (and its description) on every sermon in the group and in the old log. */
function SeriesHeader({
  lib,
  group: g,
  logs,
}: {
  lib: Library;
  group: Group;
  logs: Doc[];
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(g.series);
  const [description, setDescription] = useState(g.description);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const save = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await renameSeries(lib, g, logs, name.trim(), description.trim());
      setEditing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (!editing)
    return (
      <header class="log-series">
        <div class="log-series-title">
          <h2>{g.series || g.church}</h2>
          <button
            class="edit-series"
            onClick={() => {
              setName(g.series);
              setDescription(g.description);
              setEditing(true);
            }}
          >
            {g.series ? "Edit" : "Add series"}
          </button>
        </div>
        {g.description && <p class="description">{g.description}</p>}
        {g.series && g.church && <p class="muted church">{g.church}</p>}
      </header>
    );
  return (
    <header class="log-series editing">
      <label>
        Series
        <input
          value={name}
          onInput={(e) => setName((e.target as HTMLInputElement).value)}
          placeholder="Series title"
        />
      </label>
      <label>
        Description
        <input
          value={description}
          onInput={(e) => setDescription((e.target as HTMLInputElement).value)}
          placeholder="A series on…"
        />
      </label>
      <p class="muted">
        Changes the series on the {g.rows.filter((r) => r.docs.length).length}{" "}
        sermons below.
      </p>
      {error && <p class="error">{error}</p>}
      <div class="row">
        <button class="primary" disabled={busy} onClick={() => void save()}>
          {busy ? "Saving…" : "Save"}
        </button>
        <button disabled={busy} onClick={() => setEditing(false)}>
          Cancel
        </button>
      </div>
    </header>
  );
}

async function renameSeries(
  lib: Library,
  g: Group,
  logs: Doc[],
  name: string,
  description: string,
) {
  const docs = [
    ...new Map(g.rows.flatMap((r) => r.docs).map((d) => [d.path, d])).values(),
  ];
  for (const d of docs) {
    const current = lib.docs.get(d.path) ?? d;
    if (
      str(current.data.series) === name &&
      str(current.data.series_description) === description
    )
      continue;
    await lib.save({
      ...current,
      data: { ...current.data, series: name, series_description: description },
    });
  }
  // Keep the old log's own record in step, so guest Sundays in this run move with it.
  const days = new Set(g.rows.map((r) => r.date));
  for (const log of logs) {
    if (g.church && str(log.data.church) !== g.church) continue;
    const dates = list(log.data.dates);
    if (!dates.some((d) => days.has(d))) continue;
    const dateSeries = [...list(log.data.date_series)];
    dates.forEach((d, i) => {
      if (days.has(d) && g.logSeries.has(dateSeries[i] ?? ""))
        dateSeries[i] = name;
    });
    const names = [...list(log.data.series_names)];
    const descriptions = [...list(log.data.series_descriptions)];
    const at = names.indexOf(name);
    if (at >= 0) descriptions[at] = description;
    else {
      names.push(name);
      descriptions.push(description);
    }
    const current = lib.docs.get(log.path) ?? log;
    await lib.save({
      ...current,
      data: {
        ...current.data,
        date_series: dateSeries,
        series_names: names,
        series_descriptions: descriptions,
      },
    });
  }
}

function sameTitle(a: string, b: string): boolean {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  return norm(a) === norm(b);
}

/** Links in the old log point at files ("../Sermons/…md"); send them to the editor instead. */
function rewriteLinks(html: string, fromPath: string): string {
  const dir = fromPath.split("/").slice(0, -1);
  return html.replace(/href="([^"]+\.md)"/g, (_m, target: string) => {
    const parts = [...dir];
    for (const seg of decodeURIComponent(target).split("/")) {
      if (seg === "..") parts.pop();
      else if (seg !== ".") parts.push(seg);
    }
    return `href="${href({ name: "edit", path: parts.join("/") })}"`;
  });
}
