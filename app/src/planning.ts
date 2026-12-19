// Planning ahead in the sermon log. From December 1 the app starts next year's
// log (every Sunday, no sermons yet), and any Sunday without a sermon can be
// given a placeholder series and title.

import { list, localIsoDate, str, type Doc, type Library } from "./library";

/** Every Sunday of a year, as YYYY-MM-DD. */
export function sundaysOf(year: number): string[] {
  const out: string[] = [];
  for (let d = new Date(year, 0, 1); d.getFullYear() === year; d.setDate(d.getDate() + 1)) if (d.getDay() === 0) out.push(localIsoDate(d));
  return out;
}

export function logsFor(lib: Library, year: string): Doc[] {
  return [...lib.docs.values()].filter((d) => str(d.data.type) === "sermon log" && (str(d.data.year) === year || d.path.startsWith(`Sermon log/${year} `)));
}

/** The church preached at most in the latest year that has a log. */
export function currentChurch(lib: Library): string {
  const logs = [...lib.docs.values()].filter((d) => str(d.data.type) === "sermon log" && /^\d{4}$/.test(str(d.data.year)) && str(d.data.church));
  const latest = logs.map((d) => str(d.data.year)).sort().at(-1);
  const pick = logs.filter((d) => str(d.data.year) === latest).sort((a, b) => list(b.data.dates).length - list(a.data.dates).length)[0];
  return pick ? str(pick.data.church) : "";
}

export function newLog(year: number, church: string): Doc {
  const dates = sundaysOf(year);
  const name = church ? `${year} ${church.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim()}` : String(year);
  return {
    path: `Sermon log/${name}.md`,
    rev: "",
    data: {
      title: church ? `${church} ${year}` : `Sermon log ${year}`,
      type: "sermon log",
      source: "stout notes",
      year: String(year),
      church: church || undefined,
      dates,
      date_series: dates.map(() => ""),
      date_text: dates.map(() => ""),
      series_names: [],
      series_descriptions: [],
      created: localIsoDate(new Date()),
    },
    body: `Started by Stout Notes on ${localIsoDate(new Date())} for planning ${year}. Plan series from the sermon log in the app.\n`,
  };
}

/** From December 1 on, makes sure next year has a log to plan in. Returns the new log, if one was made. */
export async function ensureNextYearLog(lib: Library, today = new Date()): Promise<Doc | undefined> {
  if (today.getMonth() !== 11 || lib.status.kind !== "idle") return undefined;
  if (![...lib.docs.values()].some((d) => str(d.data.type) === "sermon log")) return undefined;
  const year = today.getFullYear() + 1;
  if (logsFor(lib, String(year)).length) return undefined;
  try {
    return (await lib.save(newLog(year, currentChurch(lib)))).doc;
  } catch {
    return undefined; // Another device made it first.
  }
}

/** The log a plan for this date goes in: the one that already lists the date, else the year's main log. */
function logForDate(lib: Library, date: string): Doc | undefined {
  const logs = logsFor(lib, date.slice(0, 4));
  return logs.find((d) => list(d.data.dates).includes(date)) ?? logs.sort((a, b) => list(b.data.dates).length - list(a.data.dates).length)[0];
}

/** Sets a placeholder series (and, for the first Sunday, a title) on a Sunday and the ones after it. */
export async function planSundays(lib: Library, first: string, count: number, series: string, title: string) {
  const dates: string[] = [];
  const d = new Date(Number(first.slice(0, 4)), Number(first.slice(5, 7)) - 1, Number(first.slice(8, 10)));
  for (let i = 0; i < Math.max(1, count); i++, d.setDate(d.getDate() + 7)) dates.push(localIsoDate(d));
  for (const year of [...new Set(dates.map((x) => x.slice(0, 4)))]) {
    const mine = dates.filter((x) => x.startsWith(year));
    let log = logForDate(lib, mine[0]);
    if (!log) log = newLog(Number(year), currentChurch(lib));
    await lib.save(withPlan(log, mine, series, mine[0] === first ? title : undefined));
  }
}

/** The log with these dates set to a series (title only changes where given). */
export function withPlan(log: Doc, dates: string[], series: string, title?: string): Doc {
  const all = [...list(log.data.dates)];
  const ser = [...list(log.data.date_series)];
  const txt = [...list(log.data.date_text)];
  while (ser.length < all.length) ser.push("");
  while (txt.length < all.length) txt.push("");
  for (const date of dates) {
    let i = all.indexOf(date);
    if (i < 0) {
      i = all.findIndex((x) => x > date);
      if (i < 0) i = all.length;
      all.splice(i, 0, date);
      ser.splice(i, 0, "");
      txt.splice(i, 0, "");
    }
    ser[i] = series;
    if (title !== undefined && date === dates[0]) txt[i] = title;
  }
  const names = [...list(log.data.series_names)];
  const descriptions = [...list(log.data.series_descriptions)];
  if (series && !names.includes(series)) {
    names.push(series);
    descriptions.push("");
  }
  return { ...log, data: { ...log.data, dates: all, date_series: ser, date_text: txt, series_names: names, series_descriptions: descriptions } };
}

/**
 * The series being preached now: the series of this coming Sunday's sermon (preached or
 * planned), else what the log plans for that Sunday, else the first current-series sermon's.
 */
export function currentSeriesName(lib: Library, sunday: string): string {
  const sermons = lib.sermons();
  const that = sermons.find((d) => list(d.data.preached).includes(sunday)) ?? sermons.find((d) => str(d.data.planned) === sunday);
  if (that && str(that.data.series)) return str(that.data.series);
  for (const log of logsFor(lib, sunday.slice(0, 4))) {
    const i = list(log.data.dates).indexOf(sunday);
    const s = i >= 0 ? list(log.data.date_series)[i] : "";
    if (s) return s;
  }
  return str(lib.currentSeries()[0]?.data.series);
}
