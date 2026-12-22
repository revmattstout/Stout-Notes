import { useEffect, useMemo, useState } from "preact/hooks";
import { marked } from "marked";
import { go, href, useLibrary } from "../App";
import { docDate, formatDate, str, type Doc, type Library } from "../library";
import { LOG_POPOUT, setPopout } from "../popout";
import { LogView } from "./LogView";

/** A note shown beside the rest of the app, read-only, so its text can be selected and copied. */
export function PopoutPanel({ lib, path }: { lib: Library; path: string }) {
  useLibrary(lib);
  const [small, setSmall] = useState(false);
  const isLog = path === LOG_POPOUT;
  const doc = path && !isLog ? lib.docs.get(path) : undefined;

  useEffect(() => {
    document.body.classList.add("has-popout");
    return () => document.body.classList.remove("has-popout");
  }, []);
  useEffect(() => {
    document.body.classList.toggle("popout-small", small);
    return () => document.body.classList.remove("popout-small");
  }, [small]);

  const html = useMemo(() => (doc ? (marked.parse(doc.body, { async: false, gfm: true }) as string) : ""), [doc?.body]);

  return (
    <aside class={`popout ${small ? "small" : ""}`} aria-label="Popped-out note">
      <header class="popout-bar">
        <button class="popout-min" title={small ? "Show the note" : "Shrink"} aria-label={small ? "Show the note" : "Shrink"} onClick={() => setSmall(!small)}>
          {small ? "▴" : "▾"}
        </button>
        <strong class="popout-title">{isLog ? "Sermon log" : doc ? str(doc.data.title) : "Pop out a note"}</strong>
        {isLog && (
          <>
            <button class="link" title="Show a note here instead" onClick={() => setPopout("")}>
              Change
            </button>
            <button class="link" title="Open the full sermon log" onClick={() => go({ name: "log" })}>
              Full page
            </button>
          </>
        )}
        {doc && (
          <>
            <button class="link" title="Show a different note here" onClick={() => setPopout("")}>
              Change
            </button>
            <button class="link" title="Open this note to edit it" onClick={() => go({ name: "edit", path: doc.path })}>
              Edit
            </button>
            <button
              class="link popout-window"
              title="Open this note in its own window"
              onClick={() => window.open(href({ name: "edit", path: doc.path }), "_blank", "popup,width=720,height=900")}
            >
              New window
            </button>
          </>
        )}
        <button class="popout-close" title="Close" aria-label="Close the popped-out note" onClick={() => setPopout(undefined)}>
          ×
        </button>
      </header>
      {!small && (
        <div class="popout-body">
          {isLog ? <LogView lib={lib} embedded /> : doc ? <div class="prose" dangerouslySetInnerHTML={{ __html: html }} /> : path ? <p class="muted">That note isn't in your library any more.</p> : <NotePicker lib={lib} />}
        </div>
      )}
    </aside>
  );
}

/** Search every note by title (and text), to choose one to pop out. */
function NotePicker({ lib }: { lib: Library }) {
  const [q, setQ] = useState("");
  const all = [...lib.docs.values()].filter((d) => d.path.endsWith(".md") && str(d.data.type) !== "sermon log" && str(d.data.type) !== "guest preachers");
  const hits = pickNotes(all, q).slice(0, 60);
  return (
    <div class="popout-picker">
      <input type="search" autoFocus placeholder="Search titles and text…" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
      <button class="popout-log-pick" onClick={() => setPopout(LOG_POPOUT)}>
        Sermon log
      </button>
      <ul class="popout-list">
        {hits.map((d) => (
          <li key={d.path}>
            <button class="link" onClick={() => setPopout(d.path)}>
              {str(d.data.title)}
            </button>
            <span class="muted small"> {kindOf(d)}{docDate(d) ? ` · ${formatDate(docDate(d))}` : ""}</span>
          </li>
        ))}
      </ul>
      {!hits.length && <p class="muted">Nothing matches.</p>}
    </div>
  );
}

export function pickNotes(docs: Doc[], q: string): Doc[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const scored = docs
    .map((d) => {
      const title = str(d.data.title).toLowerCase();
      const text = `${title} ${str(d.data.author)} ${str(d.data.scripture)} ${d.body}`.toLowerCase();
      if (!words.every((w) => text.includes(w))) return undefined;
      return { d, inTitle: words.every((w) => title.includes(w)) };
    })
    .filter((x): x is { d: Doc; inTitle: boolean } => !!x);
  return scored.sort((a, b) => Number(b.inTitle) - Number(a.inTitle) || docDate(b.d).localeCompare(docDate(a.d))).map((x) => x.d);
}

function kindOf(d: Doc): string {
  const t = str(d.data.type);
  return t === "readwise" ? "Readwise" : t === "occasion" ? "Wedding/funeral" : t === "reference" ? "Reference" : t === "sermon" ? "Sermon" : "Note";
}
