/**
 * The liturgical season for a date, and the accent color the app uses for it.
 * Follows the Revised Common Lectionary calendar and the colors in the
 * United Methodist Book of Worship. White days show as gold so the accent
 * stays visible on the app's white background.
 */
export interface Season {
  name: string;
  /** The liturgical color, as a word. */
  color: "purple" | "white" | "green" | "red" | "black";
  /** Accent for buttons, links and headings. */
  accent: string;
  /** A pale tint of the accent for highlights. */
  soft: string;
  /** A soft, near-neutral background for the header band that sits well with the accent. */
  header: string;
}

const COLORS: Record<Season["color"], { accent: string; soft: string; header: string }> = {
  purple: { accent: "#5b2a86", soft: "#efe7f6", header: "#f1f2f4" },
  white: { accent: "#9a7414", soft: "#f7f0dc", header: "#f6f3ec" },
  green: { accent: "#256b3a", soft: "#e4f1e7", header: "#eef2ef" },
  red: { accent: "#b1221c", soft: "#f9e3e1", header: "#f5efee" },
  black: { accent: "#222222", soft: "#ececec", header: "#f1f1f1" },
};

const DAY = 86_400_000;

function ymd(y: number, m: number, d: number): number {
  return Date.UTC(y, m - 1, d);
}

/** Western Easter Sunday (Anonymous Gregorian algorithm). */
export function easter(year: number): number {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return ymd(year, month, day);
}

/** First Sunday of Advent: the fourth Sunday before Christmas. */
export function adventStart(year: number): number {
  const christmas = ymd(year, 12, 25);
  const dow = new Date(christmas).getUTCDay();
  return christmas - (dow === 0 ? 7 : dow) * DAY - 21 * DAY;
}

function make(name: string, color: Season["color"]): Season {
  return { name, color, ...COLORS[color] };
}

export function seasonOf(date: Date = new Date()): Season {
  const y = date.getFullYear();
  const t = ymd(y, date.getMonth() + 1, date.getDate());
  const advent = adventStart(y);
  if (t >= ymd(y, 12, 25)) return make("Christmas", "white");
  if (t >= advent) return make("Advent", "purple");
  if (t <= ymd(y, 1, 5)) return make("Christmas", "white");

  const e = easter(y);
  const ash = e - 46 * DAY;
  const palm = e - 7 * DAY;
  const pentecost = e + 49 * DAY;
  const jan6 = ymd(y, 1, 6);
  const baptism = jan6 + (7 - new Date(jan6).getUTCDay()) * DAY; // Sunday after Jan 6
  const christKing = advent - 7 * DAY;

  if (t === jan6) return make("Epiphany", "white");
  if (t === baptism) return make("Baptism of the Lord", "white");
  if (t === ash - 3 * DAY) return make("Transfiguration Sunday", "white");
  if (t < ash) return make("Season after Epiphany", "green");
  if (t < palm) return make("Lent", "purple");
  if (t === e - 2 * DAY) return make("Good Friday", "black");
  if (t < e) return make("Holy Week", "red");
  if (t < pentecost) return make("Easter", "white");
  if (t === pentecost) return make("Pentecost", "red");
  if (t === pentecost + 7 * DAY) return make("Trinity Sunday", "white");
  if (t === ymd(y, 11, 1)) return make("All Saints", "white");
  if (t === christKing) return make("Christ the King", "white");
  return make("Season after Pentecost", "green");
}

/** Sets the app's accent colors for today's season. */
export function applySeason(date: Date = new Date()): Season {
  const s = seasonOf(date);
  const root = document.documentElement.style;
  root.setProperty("--accent", s.accent);
  root.setProperty("--accent-soft", s.soft);
  root.setProperty("--header-bg", s.header);
  document.documentElement.dataset.season = s.color;
  return s;
}

/** The app icon in the colors of the season. */
export function seasonIcon(date: Date = new Date()): string {
  return `${import.meta.env.BASE_URL}season/icon-${seasonOf(date).color}.svg`;
}

const ORDINALS = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth", "Tenth", "Eleventh", "Twelfth", "Thirteenth", "Fourteenth", "Fifteenth", "Sixteenth", "Seventeenth", "Eighteenth", "Nineteenth", "Twentieth", "Twenty-first", "Twenty-second", "Twenty-third", "Twenty-fourth", "Twenty-fifth", "Twenty-sixth", "Twenty-seventh", "Twenty-eighth", "Twenty-ninth"];
const ord = (n: number) => ORDINALS[n - 1] ?? `${n}th`;

function utcDay(date: Date): number {
  return ymd(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

/** The Revised Common Lectionary year (A, B or C), which turns over on the First Sunday of Advent. */
export function lectionaryYear(date: Date = new Date()): "A" | "B" | "C" {
  const t = utcDay(date);
  const y = date.getFullYear();
  const start = t >= adventStart(y) ? y : y - 1;
  return (["C", "A", "B"] as const)[(start + 1) % 3];
}

/** Today if it's Sunday, otherwise the Sunday coming up. */
export function comingSunday(date: Date = new Date()): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() + ((7 - d.getDay()) % 7));
  return d;
}

/** The name of a Sunday in the Christian year, as the lectionary gives it. */
export function sundayName(sunday: Date): string {
  const y = sunday.getFullYear();
  const t = utcDay(sunday);
  const weeks = (from: number) => Math.round((t - from) / (7 * DAY));
  const advent = adventStart(y);
  if (t >= advent && t < ymd(y, 12, 25)) return `${ord(weeks(advent) + 1)} Sunday of Advent`;
  if (t === ymd(y, 12, 25)) return "Christmas Day";
  if (t > ymd(y, 12, 25)) return "First Sunday after Christmas Day";
  if (t <= ymd(y, 1, 5)) return "Second Sunday after Christmas Day";
  const jan6 = ymd(y, 1, 6);
  if (t === jan6) return "Epiphany of the Lord";
  const baptism = jan6 + (7 - new Date(jan6).getUTCDay()) * DAY;
  const e = easter(y);
  const ash = e - 46 * DAY;
  const pentecost = e + 49 * DAY;
  if (t === baptism) return "Baptism of the Lord";
  if (t === ash - 3 * DAY) return "Transfiguration Sunday";
  if (t < ash) return `${ord(weeks(baptism) + 1)} Sunday after the Epiphany`;
  if (t === e - 7 * DAY) return "Palm/Passion Sunday";
  if (t < e) return `${ord(weeks(ash + 4 * DAY) + 1)} Sunday in Lent`;
  if (t === e) return "Easter Sunday";
  if (t < pentecost) return `${ord(weeks(e) + 1)} Sunday of Easter`;
  if (t === pentecost) return "Day of Pentecost";
  if (t === pentecost + 7 * DAY) return "Trinity Sunday";
  if (t === advent - 7 * DAY) return "Christ the King Sunday";
  return `${ord(weeks(pentecost))} Sunday after Pentecost`;
}

/** What the app shows at the top: the coming Sunday and the lectionary year. */
export function seasonLabel(date: Date = new Date()): string {
  const sunday = comingSunday(date);
  return `${sundayName(sunday)} · Year ${lectionaryYear(sunday)}`;
}

export interface LiturgicalDay {
  /** Same for every year's instance of this day, e.g. "Fourth Sunday of Advent" or "Proper 11". */
  key: string;
  name: string;
  year: "A" | "B" | "C";
}

/** RCL Proper number for a Sunday after Trinity: Proper 4 is the Sunday between May 29 and June 4. */
function properOf(t: number, y: number): number {
  return 4 + Math.floor((t - ymd(y, 5, 29)) / (7 * DAY));
}

/**
 * The day in the Christian year for a date when sermons are preached: any Sunday, plus the
 * weekday holy days. Other weekdays give undefined.
 */
export function liturgicalDay(date: Date): LiturgicalDay | undefined {
  return liturgicalDays(date)[0];
}

/**
 * Every day in the Christian year that a date can be: a Sunday first, then a holy day that
 * falls on it (Dec 24 on a Sunday is both the Fourth Sunday of Advent and Christmas Eve).
 * Ordinary weekdays give an empty list.
 */
export function liturgicalDays(date: Date): LiturgicalDay[] {
  const y = date.getFullYear();
  const t = utcDay(date);
  const year = lectionaryYear(date);
  const e = easter(y);
  const day = (name: string, key = name): LiturgicalDay => ({ key, name, year });
  const days: LiturgicalDay[] = [];
  if (date.getDay() === 0) {
    const name = sundayName(date);
    if (name.endsWith("Sunday after Pentecost")) {
      const p = properOf(t, y);
      days.push(day(`${name} (Proper ${p})`, `Proper ${p}`));
    } else days.push(day(name));
  }
  const holy =
    t === ymd(y, 12, 24) ? "Christmas Eve"
    : t === ymd(y, 12, 25) ? "Christmas Day"
    : t === ymd(y, 1, 6) ? "Epiphany of the Lord"
    : t === e - 46 * DAY ? "Ash Wednesday"
    : t === e - 3 * DAY ? "Holy Thursday"
    : t === e - 2 * DAY ? "Good Friday"
    : t === ymd(y, 11, 1) ? "All Saints Day"
    : undefined;
  if (holy && !days.some((d) => d.key === holy)) days.push(day(holy));
  return days;
}

/** Parses "YYYY-MM-DD" as a local date. */
export function localDate(iso: string): Date | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : undefined;
}
