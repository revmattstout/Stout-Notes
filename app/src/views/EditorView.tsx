import { editPreaching, knownChurches, preachings, withPreaching, withoutPreaching } from "../preaching";
import type { ComponentChildren } from "preact";
import { trashName } from "../storage/connection";
import { useEffect, useRef, useState } from "preact/hooks";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Placeholder } from "@tiptap/extension-placeholder";
import { Markdown } from "@tiptap/markdown";
import { Typography } from "@tiptap/extension-typography";
import { findScripture } from "../../../src/scripture";
import { safeFileName } from "../../../src/paths";
import { setPopout } from "../popout";
import { go, href, useLibrary } from "../App";
import { formatDate, isOccasion, isReadwise, isReference, list, occasionKind, nextSunday, str, type Doc, type Library } from "../library";

type SaveState = "saved" | "unsaved" | "saving" | "error" | "offline";

export function EditorView({ lib, path }: { lib: Library; path: string }) {
  useLibrary(lib);
  const loaded = lib.docs.get(path);
  const [doc, setDoc] = useState<Doc | undefined>(loaded);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [notice, setNotice] = useState<string>();
  const docRef = useRef(doc);
  const timer = useRef<number | undefined>(undefined);
  const saving = useRef<Promise<void>>(Promise.resolve());

  // The library may still be loading when the page opens.
  useEffect(() => {
    if (!doc && loaded) setDoc(loaded);
  }, [loaded, doc]);

  docRef.current = doc;

  const save = () => {
    window.clearTimeout(timer.current);
    saving.current = saving.current.then(async () => {
      const d = docRef.current;
      if (!d) return;
      setSaveState("saving");
      try {
        let { doc: saved, conflictCopy, offline } = await lib.save(d);
        // A sermon being written is named after its title; keep the file name in step when the title changes.
        const wanted = `Sermons/Current series/${str(saved.data.created) || saved.path.slice(23, 33)} ${safeFileName(str(saved.data.title))}.md`;
        if (!conflictCopy && !offline && saved.path.startsWith("Sermons/Current series/") && saved.path !== wanted) {
          saved = await lib.move(saved, wanted);
          history.replaceState(null, "", href({ name: "edit", path: saved.path }));
        }
        // Keep typing smooth: only take the new path and revision, not the text.
        docRef.current = { ...docRef.current!, path: saved.path, rev: saved.rev };
        setDoc(docRef.current);
        if (conflictCopy) {
          setNotice(
            "This sermon was changed on another device while you were editing. Your version was saved as a separate copy, so nothing was lost.",
          );
          history.replaceState(null, "", href({ name: "edit", path: saved.path }));
        }
        setSaveState(offline ? "offline" : "saved");
      } catch (e) {
        setSaveState("error");
        setNotice(e instanceof Error ? e.message : String(e));
      }
    });
    return saving.current;
  };

  const update = (change: (d: Doc) => Doc) => {
    if (!docRef.current) return;
    docRef.current = change(docRef.current);
    setDoc(docRef.current);
    setSaveState("unsaved");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(save, 1200);
  };

  // Save when leaving the page or the app.
  useEffect(() => {
    const flush = () => {
      if (timer.current) {
        window.clearTimeout(timer.current);
        timer.current = undefined;
        void save();
      }
    };
    const onHidden = () => document.visibilityState === "hidden" && flush();
    document.addEventListener("visibilitychange", onHidden);
    addEventListener("pagehide", flush);
    return () => {
      flush();
      document.removeEventListener("visibilitychange", onHidden);
      removeEventListener("pagehide", flush);
    };
  }, []);

  if (!doc) {
    return (
      <div class="page">
        <a href="#/">← Sermons</a>
        <p class="muted">{lib.status.kind === "loading" || !lib.docs.size ? "Loading…" : "This sermon could not be found."}</p>
      </div>
    );
  }

  const setField = (key: string, value: string | string[]) => update((d) => ({ ...d, data: { ...d.data, [key]: value } }));
  const preached = list(doc.data.preached).sort();
  const isCurrent = doc.path.startsWith("Sermons/Current series/");
  const planned = str(doc.data.planned);
  const fromReadwise = isReadwise(doc.path);
  const forOccasion = isOccasion(doc.path);
  const isRef = isReference(doc.path) || fromReadwise || forOccasion;
  const home = fromReadwise ? "readwise" : forOccasion ? "occasions" : isRef ? "reference" : "library";

  const churches = knownChurches(lib.sermons());

  const markPreached = async (date: string, church: string) => {
    if (!date) return;
    const dates = [...new Set([...preached, date])].sort();
    update((d) => {
      const { planned: _planned, ...data } = d.data;
      return { ...d, data: { ...withPreaching(data, date, church), status: "preached" } };
    });
    await save();
    if (isCurrent && docRef.current) {
      const d = docRef.current;
      const first = dates[0];
      const moved = await lib.move(d, `Sermons/Archive/${first.slice(0, 4)}/${first} ${safeFileName(str(d.data.title))}.md`);
      docRef.current = moved;
      setDoc(moved);
      history.replaceState(null, "", href({ name: "edit", path: moved.path }));
      setNotice(`Moved to the ${first.slice(0, 4)} archive.`);
    }
  };

  // Picking a series you've used before brings its description along; a new series starts without one.
  const setSeries = (series: string) =>
    update((d) => {
      const data: Doc["data"] = { ...d.data, series };
      const known = lib.seriesDescription(series);
      const old = str(d.data.series_description);
      if (known) data.series_description = known;
      else if (old && old === lib.seriesDescription(str(d.data.series))) data.series_description = "";
      return { ...d, data };
    });

  const remove = async () => {
    const d = docRef.current ?? doc;
    const what = isRef ? "note" : "sermon";
    if (!confirm(`Delete the ${what} "${str(d.data.title)}"?\n\nIf you change your mind, you can restore it from ${trashName(lib.store.kind)}.`)) return;
    // Drop any pending autosave, so leaving the page can't write the file back.
    window.clearTimeout(timer.current);
    timer.current = undefined;
    await saving.current.catch(() => undefined);
    try {
      await lib.remove(docRef.current ?? d);
      go({ name: home });
    } catch (e) {
      setNotice(`Could not delete: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const copyToCurrent = async () => {
    await save();
    const copy = await lib.copyToCurrentSeries(docRef.current ?? doc);
    go({ name: "edit", path: copy.path });
  };

  return (
    <div class="page editor-page">
      <Desk />
      <header class="topbar">
        <a href={href({ name: home })} class="back" onClick={() => void save()}>
          {fromReadwise ? "← Readwise" : forOccasion ? "← Weddings & funerals" : isRef ? "← Reference material" : "← Sermons"}
        </a>
        <span class={`save-state ${saveState}`}>
          {
            {
              saved: "Saved",
              unsaved: "Editing…",
              saving: "Saving…",
              error: "Not saved",
              offline: "Saved on this device (no internet)",
            }[saveState]
          }
        </span>
        <nav>
          <button class="danger-quiet" onClick={() => void remove()}>
            Delete
          </button>
          <button
            title="Keep this note open at the side while you work on another"
            onClick={async () => {
              await save();
              setPopout(docRef.current!.path);
              go({ name: home });
            }}
          >
            Pop out
          </button>
          <button title="Open another note beside this one" onClick={() => setPopout("")}>
            Side by side
          </button>
          <button
            class="primary"
            onClick={async () => {
              await save();
              go({ name: "pulpit", path: docRef.current!.path });
            }}
          >
            Pulpit mode
          </button>
        </nav>
      </header>
      {notice && (
        <div class="banner" onClick={() => setNotice(undefined)}>
          {notice}
        </div>
      )}


      {forOccasion && (
        <label class="kind-pick">
          <span>This is a</span>
          <select value={occasionKind(doc)} onChange={(e) => setField("kind", (e.target as HTMLSelectElement).value)}>
            <option value="wedding">Wedding</option>
            <option value="funeral">Funeral</option>
            <option value="other">Other</option>
          </select>
        </label>
      )}
      {!isRef && (
        <details class="fields">
          <summary>
            {[str(doc.data.scripture), str(doc.data.series), preached.length ? `Preached ${preached.map(formatDate).join(", ")}` : planned ? `Planned for ${formatDate(planned)}` : "Not yet preached"]
              .filter(Boolean)
              .join(" · ")}
          </summary>
          <div class="field-grid">
            <label>
              Scripture
              <input value={str(doc.data.scripture)} placeholder="Luke 15:11-32" onInput={(e) => setField("scripture", (e.target as HTMLInputElement).value)} />
            </label>
            <label>
              Series
              <input value={str(doc.data.series)} list="series-names" onInput={(e) => setSeries((e.target as HTMLInputElement).value)} />
                <datalist id="series-names">
                  {lib.seriesNames().map((n) => (
                    <option key={n} value={n} />
                  ))}
                </datalist>
            </label>
            <label>
              Series description
              <input
                value={str(doc.data.series_description)}
                placeholder="A series on the parables of Jesus"
                onInput={(e) => setField("series_description", (e.target as HTMLInputElement).value)}
              />
            </label>
            <label>
              Tags
              <input
                value={list(doc.data.tags).join(", ")}
                placeholder="grace, forgiveness"
                onChange={(e) =>
                  setField(
                    "tags",
                    (e.target as HTMLInputElement).value
                      .split(",")
                      .map((t) => t.trim())
                      .filter(Boolean),
                  )
                }
              />
            </label>
          </div>
          {isCurrent && (
            <div class="preached planned">
              <label>
                <span>Planned for:</span>
                <input
                  type="date"
                  value={planned}
                  onInput={(e) => setField("planned", (e.target as HTMLInputElement).value)}
                />
              </label>
              {planned && (
                <button class="danger-quiet" onClick={() => setField("planned", "")}>
                  Clear
                </button>
              )}
            </div>
          )}
          <div class="preached-list">
            {preachings(doc.data).map((p) => (
              <div class="preached-row" key={p.date}>
                <span>Preached on</span>
                <input
                  type="date"
                  value={p.date}
                  onChange={(e) => {
                    const date = (e.target as HTMLInputElement).value;
                    if (date) update((d) => ({ ...d, data: editPreaching(d.data, p.date, { date, church: p.church }) }));
                  }}
                />
                <span>at</span>
                <ChurchInput
                  churches={churches}
                  value={p.church}
                  placeholder={str(doc.data.church) || "Church"}
                  onInput={(church) => update((d) => ({ ...d, data: editPreaching(d.data, p.date, { date: p.date, church }) }))}
                />
                <button class="danger-quiet" aria-label={`Remove ${formatDate(p.date)}`} onClick={() => update((d) => ({ ...d, data: withoutPreaching(d.data, p.date) }))}>
                  ×
                </button>
              </div>
            ))}
            <PreachedPicker
              key={planned}
              initial={planned}
              church={lastChurch(doc)}
              churches={churches}
              again={preached.length > 0}
              onPick={(date, church) => void markPreached(date, church)}
            />
            {!isCurrent && (
              <button class="copy-current" onClick={() => void copyToCurrent()}>
                Copy to current series
              </button>
            )}
          </div>
        </details>
      )}

      <RichEditor
        markdown={doc.body}
        onChange={(body) => update((d) => ({ ...d, body }))}
        head={
        <input
          class="title-input"
          spellcheck={true}
          value={str(doc.data.title)}
          placeholder={isRef ? "Title" : "Sermon title"}
          onInput={(e) => {
            const title = (e.target as HTMLInputElement).value;
            update((d) => {
              const data: Doc["data"] = { ...d.data, title };
              // Fill in the passage from the title if it names one and none is set yet.
              if (!isRef && !str(d.data.scripture)) data.scripture = findScripture(title) ?? "";
              return { ...d, data };
            });
          }}
        />
        }
      />
    </div>
  );
}

let churchListId = 0;

/**
 * A church box. Several churches the same day go in one box, separated by commas
 * ("Mosaic UMC, Ray City UMC, Salem UMC"); after a comma it suggests the next church.
 */
function ChurchInput({ churches, value, placeholder, onInput }: { churches: string[]; value: string; placeholder: string; onInput: (v: string) => void }) {
  const [id] = useState(() => `church-names-${++churchListId}`);
  const cut = value.lastIndexOf(",");
  const before = cut >= 0 ? `${value.slice(0, cut + 1).trimEnd()} ` : "";
  const chosen = new Set(before.split(",").map((c) => c.trim().toLowerCase()).filter(Boolean));
  return (
    <>
      <input class="church" list={id} value={value} placeholder={placeholder} title="More than one church that day? Separate them with commas." onInput={(e) => onInput((e.target as HTMLInputElement).value)} />
      <datalist id={id}>
        {churches
          .filter((c) => !chosen.has(c.toLowerCase()))
          .map((c) => (
            <option key={c} value={before + c} />
          ))}
      </datalist>
    </>
  );
}

/** The church to suggest for the next preaching: the last one this sermon was preached at, else its Church field. */
function lastChurch(doc: Doc): string {
  const all = preachings(doc.data);
  return all.at(-1)?.church || str(doc.data.church);
}

/** "Preached on [date] at [church]". Once a sermon has been preached, it opens from "Add another date". */
function PreachedPicker({
  initial,
  church: suggested,
  churches,
  again,
  onPick,
}: {
  initial?: string;
  church: string;
  churches: string[];
  again: boolean;
  onPick: (date: string, church: string) => void;
}) {
  const [open, setOpen] = useState(!again);
  const [date, setDate] = useState(initial || nextSunday());
  const [church, setChurch] = useState(suggested);
  if (!open)
    return (
      <button class="link add-date" onClick={() => setOpen(true)}>
        + Add another date
      </button>
    );
  return (
    <div class="preached-row new">
      <span>Preached on</span>
      <input type="date" value={date} onInput={(e) => setDate((e.target as HTMLInputElement).value)} />
      <span>at</span>
      <ChurchInput churches={churches} value={church} placeholder="Church" onInput={setChurch} />
      <button
        class="primary"
        disabled={!date}
        onClick={() => {
          onPick(date, church);
          if (again) setOpen(false);
        }}
      >
        {again ? "Add" : "Mark preached"}
      </button>
      {again && (
        <button class="link" onClick={() => setOpen(false)}>
          Cancel
        </button>
      )}
    </div>
  );
}

/** A word-processor style editor that reads and writes Markdown. */
function RichEditor({ markdown, onChange, head }: { markdown: string; onChange: (md: string) => void; head?: ComponentChildren }) {
  const el = useRef<HTMLDivElement>(null);
  const editorRef = useRef<Editor | undefined>(undefined);
  const [, force] = useState(0);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const editor = new Editor({
      element: el.current!,
      extensions: [
        StarterKit.configure({ link: { openOnClick: false } }),
        Image,
        TaskList,
        TaskItem.configure({ nested: true }),
        Placeholder.configure({ placeholder: "Start writing…" }),
        Typography,
        Markdown,
      ],
      content: markdown,
      contentType: "markdown",
      editorProps: { attributes: { spellcheck: "true", autocorrect: "on", autocapitalize: "sentences" } },
      onUpdate: ({ editor }) => onChangeRef.current(editor.getMarkdown()),
      onSelectionUpdate: () => force((n) => n + 1),
      onTransaction: () => force((n) => n + 1),
    });
    editorRef.current = editor;
    force((n) => n + 1); // show the toolbar now that the editor exists
    return () => editor.destroy();
  }, []);

  const e = editorRef.current;
  const btn = (label: string, title: string, active: boolean, run: () => void, cls = "") => (
    <button
      type="button"
      title={title}
      aria-label={title}
      class={`${cls} ${active ? "on" : ""}`.trim()}
      onMouseDown={(ev) => ev.preventDefault()}
      onClick={run}
    >
      {label}
    </button>
  );

  const style = !e
    ? "p"
    : e.isActive("heading", { level: 2 })
      ? "h2"
      : e.isActive("heading", { level: 3 })
        ? "h3"
        : e.isActive("blockquote")
          ? "quote"
          : "p";
  const setStyle = (v: string) => {
    if (!e) return;
    const c = e.chain().focus();
    if (e.isActive("blockquote") && v !== "quote") c.lift("blockquote");
    if (v === "h2") c.setHeading({ level: 2 });
    else if (v === "h3") c.setHeading({ level: 3 });
    else c.setParagraph();
    if (v === "quote" && !e.isActive("blockquote")) c.wrapIn("blockquote");
    c.run();
  };
  const words = e ? countWords(e.getText()) : 0;

  return (
    <div class="rich">
      {e && (
        <div class="toolbar" role="toolbar" aria-label="Formatting">
          <select class="style-pick" aria-label="Text style" value={style} onChange={(ev) => setStyle((ev.target as HTMLSelectElement).value)}>
            <option value="p">Body text</option>
            <option value="h2">Heading</option>
            <option value="h3">Subheading</option>
            <option value="quote">Quote</option>
          </select>
          <span class="sep" />
          {btn("B", "Bold (⌘B)", e.isActive("bold"), () => e.chain().focus().toggleBold().run(), "fmt-b")}
          {btn("I", "Italic (⌘I)", e.isActive("italic"), () => e.chain().focus().toggleItalic().run(), "fmt-i")}
          {btn("U", "Underline (⌘U)", e.isActive("underline"), () => e.chain().focus().toggleUnderline().run(), "fmt-u")}
          <span class="sep" />
          {btn("•", "Bulleted list", e.isActive("bulletList"), () => e.chain().focus().toggleBulletList().run())}
          {btn("1.", "Numbered list", e.isActive("orderedList"), () => e.chain().focus().toggleOrderedList().run())}
          {btn("☐", "Checklist", e.isActive("taskList"), () => e.chain().focus().toggleTaskList().run())}
          {btn("—", "Page break (new page in pulpit mode)", false, () => e.chain().focus().setHorizontalRule().run())}
          <span class="sep" />
          {btn("↶", "Undo (⌘Z)", false, () => e.chain().focus().undo().run())}
          {btn("↷", "Redo (⇧⌘Z)", false, () => e.chain().focus().redo().run())}
        </div>
      )}
      <div class="sheet">
        {head}
        <div ref={el} class="prose" />
      </div>
      {e && (
        <div class="wordcount" aria-live="polite">
          {words.toLocaleString()} {words === 1 ? "word" : "words"} · about {preachMinutes(words)} min to preach
        </div>
      )}
    </div>
  );
}

/** Words as a word processor counts them. */
export function countWords(text: string): number {
  return (text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? []).length;
}

/** Minutes at an unhurried preaching pace of 130 words a minute. */
export function preachMinutes(words: number): number {
  return Math.max(words ? 1 : 0, Math.round(words / 130));
}

/** Puts the page on a grey desk while the editor is open, like a word processor. */
function Desk() {
  useEffect(() => {
    document.body.classList.add("desk");
    return () => document.body.classList.remove("desk");
  }, []);
  return null;
}
