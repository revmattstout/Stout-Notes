// The sermon log: every Sunday of the year and what was preached, grouped by
// church and series. Imported years take their series headings (and guest
// preachers) from the old Evernote log notes; anything newer is grouped by
// each sermon's own series and church fields.

import { useMemo } from "preact/hooks";
import { marked } from "marked";
import { go, href, useLibrary } from "../App";
import { formatDate, list, localIsoDate, str, type Doc, type Library } from "../library";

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
}

export function LogView({ lib, year }: { lib: Library; year?: string }) {
  useLibrary(lib);
  const version = [...lib.docs.values()].map((d) => d.rev).join();
  const byDate = useMemo(() => {
    const m = new Map<string, Doc[]>();
    for (const d of lib.sermons()) for (const p of list(d.data.preached)) m.set(p, [...(m.get(p) ?? []), d]);
    return m;
  }, [lib.docs.size, lib.status.kind, version]);
  const oldLogs = useMemo(
    () => [...lib.docs.values()].filter((d) => str(d.data.type) === "sermon log").sort((a, b) => a.path.localeCompare(b.path)),
    [lib.docs.size, lib.status.kind, version],
  );

  const logYears = oldLogs.map((d) => str(d.data.year)).filter(Boolean);
  const years = [...new Set([...byDate.keys()].map((d) => d.slice(0, 4)).concat(logYears, String(new Date().getFullYear())))].sort().reverse();
  const y = year ?? years[0];
  const yearLogs = oldLogs.filter((d) => str(d.data.year) === y || d.path.startsWith(`Sermon log/${y}`));

  // What each old log says about each of its dates: church, series, and the line's text.
  const logged = new Map<string, { church: string; series: string; description: string; text: string }[]>();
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
      logged.set(date, [...(logged.get(date) ?? []), { church, series: s, description, text: texts[i] ?? "" }]);
    });
  }

  // Every Sunday of the year, plus any other day something was preached or logged.
  const days = new Set<string>();
  for (let d = new Date(Number(y), 0, 1); d.getFullYear() === Number(y); d.setDate(d.getDate() + 1)) {
    if (d.getDay() === 0) days.add(localIsoDate(d));
  }
  for (const k of [...byDate.keys(), ...logged.keys()]) if (k.startsWith(y)) days.add(k);

  // Group the days. Each church's run of a series stays together, even when
  // another church's days fall in between (a campus ministry on Mondays, say);
  // a series name used twice in a year ("Lectionary") makes two groups.
  const groups: Group[] = [];
  const openByChurch = new Map<string, Group>();
  let loose: Group | undefined;
  for (const date of [...days].sort()) {
    const docs = byDate.get(date) ?? [];
    for (const entry of logged.get(date) ?? [{ church: "", series: "", description: "", text: "" }]) {
      const doc = docs[0];
      let { church, series, description } = entry;
      if (!entry.text && doc) {
        // Not in an old log: use the sermon's own fields.
        church = str(doc.data.church).split(",").at(-1)!.trim();
        series = str(doc.data.series);
        description = str(doc.data.series_description);
      }
      // When two churches heard different sermons that day, show each its own.
      const named = entry.text ? docs.filter((d) => sameTitle(str(d.data.title), entry.text)) : [];
      const shown = named.length ? named : docs;
      const row: Row = { date, docs: shown, note: shown.length ? undefined : entry.text || undefined };
      if (!series && !church) {
        if (!loose) groups.push((loose = { key: `loose-${date}`, church: "", series: "", description: "", rows: [] }));
        loose.rows.push(row);
        continue;
      }
      loose = undefined;
      let g = openByChurch.get(church);
      if (!g || g.series !== series) {
        g = { key: `${church}\u0000${series}\u0000${date}`, church, series, description, rows: [] };
        openByChurch.set(church, g);
        groups.push(g);
      }
      if (!g.description && description) g.description = description;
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
        <select value={y} onChange={(e) => go({ name: "log", year: (e.target as HTMLSelectElement).value })}>
          {years.map((yr) => (
            <option key={yr}>{yr}</option>
          ))}
        </select>
      </header>
      {groups.map((g) => (
        <section key={g.key} class="log-group">
          {(g.series || g.church) && (
            <header class="log-series">
              <h2>{g.series || g.church}</h2>
              {g.description && <p class="description">{g.description}</p>}
              {g.series && g.church && <p class="muted church">{g.church}</p>}
            </header>
          )}
          <table class="log">
            <tbody>
              {g.rows.map((r) => (
                <tr key={r.date} class={r.docs.length || r.note ? "" : "empty"}>
                  <td class="date">{formatDate(r.date)}</td>
                  <td>
                    {r.docs.map((d) => (
                      <div key={d.path}>
                        <a href={href({ name: "edit", path: d.path })}>{str(d.data.title)}</a>
                        {str(d.data.scripture) && <span class="muted"> · {str(d.data.scripture)}</span>}
                      </div>
                    ))}
                    {r.note && <span class="muted">{r.note}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      {yearLogs.map((oldLog) => (
        <details class="old-log" key={oldLog.path}>
          <summary>Your {str(oldLog.data.title) || y} log from Evernote</summary>
          <div class="prose" dangerouslySetInnerHTML={{ __html: rewriteLinks(marked.parse(oldLog.body, { async: false }) as string, oldLog.path) }} />
        </details>
      ))}
    </div>
  );
}

function sameTitle(a: string, b: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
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
