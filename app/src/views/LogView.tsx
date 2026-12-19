// The sermon log, built from each sermon's preached dates: every Sunday of the
// year, and what was preached. Replaces the hand-kept yearly log notes.

import { useMemo } from "preact/hooks";
import { marked } from "marked";
import { go, href, useLibrary } from "../App";
import { formatDate, list, localIsoDate, str, type Doc, type Library } from "../library";

export function LogView({ lib, year }: { lib: Library; year?: string }) {
  useLibrary(lib);
  const byDate = useMemo(() => {
    const m = new Map<string, Doc[]>();
    for (const d of lib.sermons()) for (const p of list(d.data.preached)) m.set(p, [...(m.get(p) ?? []), d]);
    return m;
  }, [lib.docs.size, lib.status.kind, [...lib.docs.values()].map((d) => d.rev).join()]);

  const years = [...new Set([...byDate.keys()].map((d) => d.slice(0, 4)).concat(String(new Date().getFullYear())))].sort().reverse();
  const y = year ?? years[0];

  // Every Sunday of the year, plus any other day something was preached.
  const days = new Set<string>();
  for (let d = new Date(Number(y), 0, 1); d.getFullYear() === Number(y); d.setDate(d.getDate() + 1)) {
    if (d.getDay() === 0) days.add(localIsoDate(d));
  }
  for (const k of byDate.keys()) if (k.startsWith(y)) days.add(k);
  const rows = [...days].sort();

  // Notes carried over from the old Evernote log for this year (guest preachers, special services).
  const oldLog = [...lib.docs.values()].find((d) => str(d.data.type) === "sermon log" && (str(d.data.year) === y || d.path === `Sermon log/${y}.md`));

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
      <table class="log">
        <tbody>
          {rows.map((date) => {
            const docs = byDate.get(date) ?? [];
            return (
              <tr key={date} class={docs.length ? "" : "empty"}>
                <td class="date">{formatDate(date)}</td>
                <td>
                  {docs.map((d) => (
                    <div key={d.path}>
                      <a href={href({ name: "edit", path: d.path })}>{str(d.data.title)}</a>
                      {str(d.data.scripture) && <span class="muted"> · {str(d.data.scripture)}</span>}
                    </div>
                  ))}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {oldLog && (
        <details class="old-log">
          <summary>Your {y} log from Evernote</summary>
          <div class="prose" dangerouslySetInnerHTML={{ __html: rewriteLinks(marked.parse(oldLog.body, { async: false }) as string, oldLog.path) }} />
        </details>
      )}
    </div>
  );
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
