import { useState } from "preact/hooks";
import { go, href, useLibrary } from "../App";
import { docDate, formatDate, list, occasionKind, str, type Doc, type Library, type OccasionKind } from "../library";
import { StatusLine, Tabs, PageHeading } from "./LibraryView";

type Filter = OccasionKind | "all";

const FILTERS: [Filter, string][] = [
  ["all", "All"],
  ["wedding", "Weddings"],
  ["funeral", "Funerals"],
  ["other", "Other"],
];

/** Wedding and funeral services, newest first, filterable and searchable. */
export function OccasionsView({ lib }: { lib: Library }) {
  useLibrary(lib);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [creating, setCreating] = useState(false);
  const q = query.trim().toLowerCase();
  const all = lib.occasions();
  const docs = all
    .filter((d) => filter === "all" || occasionKind(d) === filter)
    .filter((d) => !q || [str(d.data.title), list(d.data.tags).join(" "), d.body].join("\n").toLowerCase().includes(q))
    .sort((a, b) => docDate(b).localeCompare(docDate(a)) || str(a.data.title).localeCompare(str(b.data.title)));
  const count = (f: Filter) => (f === "all" ? all.length : all.filter((d) => occasionKind(d) === f).length);

  const create = async () => {
    setCreating(true);
    try {
      const kind = filter === "all" ? "" : filter;
      const title = kind === "wedding" ? "New wedding" : kind === "funeral" ? "New funeral" : "New note";
      const doc = await lib.createOccasion(title, kind);
      go({ name: "edit", path: doc.path });
    } finally {
      setCreating(false);
    }
  };

  return (
    <div class="page">
      <header class="topbar">
        <PageHeading lib={lib} title="Weddings & funerals" />
        <nav>
          <a href={href({ name: "log" })}>Sermon log</a>
          <a href={href({ name: "settings" })}>Settings</a>
          <button class="primary" onClick={() => void create()} disabled={creating}>
            {filter === "wedding" ? "New wedding" : filter === "funeral" ? "New funeral" : "New note"}
          </button>
        </nav>
      </header>
      <StatusLine lib={lib} />
      <Tabs on="occasions" />
      <input
        class="search"
        type="search"
        placeholder="Search weddings and funerals"
        value={query}
        onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
      />
      <div class="segmented occasion-filter" role="group" aria-label="Show">
        {FILTERS.map(([f, label]) => (
          <button key={f} class={filter === f ? "on" : ""} onClick={() => setFilter(f)}>
            {label} <span class="muted">{count(f)}</span>
          </button>
        ))}
      </div>
      <ul class="sermons">
        {docs.map((d) => (
          <li key={d.path}>
            <a href={href({ name: "edit", path: d.path })}>
              <span class="title">{str(d.data.title)}</span>
              <span class="meta">{meta(d)}</span>
            </a>
          </li>
        ))}
      </ul>
      {!docs.length && <p class="muted">{q || filter !== "all" ? "Nothing matches." : "No weddings or funerals yet."}</p>}
    </div>
  );
}

function meta(d: Doc): string {
  const kind = { wedding: "Wedding", funeral: "Funeral", other: "" }[occasionKind(d)];
  const date = docDate(d);
  return [kind, date && formatDate(date), list(d.data.tags).join(", ")].filter(Boolean).join(" · ");
}
