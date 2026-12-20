// The newest lectionary calendar, shown at the top of Reference material.
// Opens to this month's page; before the calendar's year starts it opens to
// its first month, and after it ends to its last. Arrows page through it.

import { useEffect, useRef, useState } from "preact/hooks";
import { href } from "../App";
import { str, type Doc, type Library } from "../library";

const DAY_ZOOM = 4;
const MAX_ZOOM = 6;
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** The reference note titled "Lectionary Calendar <year>" with the latest year, and the PDF it links to. */
export function findCalendar(docs: Doc[]): { doc: Doc; year: number; pdf: string } | undefined {
  let best: { doc: Doc; year: number; pdf: string } | undefined;
  for (const doc of docs) {
    const m = /lectionary calendar\D*(\d{4})/i.exec(str(doc.data.title));
    const link = /\]\(<?([^)>]+?\.pdf)>?\)/i.exec(doc.body);
    if (!m || !link) continue;
    const year = Number(m[1]);
    if (!best || year > best.year) best = { doc, year, pdf: resolve(doc.path, decodeURIComponent(link[1])) };
  }
  return best;
}

function resolve(fromFile: string, target: string): string {
  const parts = fromFile.split("/").slice(0, -1);
  for (const seg of target.split("/")) {
    if (seg === "..") parts.pop();
    else if (seg !== "." && seg) parts.push(seg);
  }
  return parts.join("/");
}

/** Which page to open: the page naming this month, else the first (calendar not started) or last (calendar over). */
export function startPage(pageMonths: (string | undefined)[], today = new Date()): number {
  const key = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
  const exact = pageMonths.indexOf(key);
  if (exact >= 0) return exact + 1;
  const known = pageMonths.filter((k): k is string => !!k).sort();
  if (known.length && key < known[0]) return pageMonths.indexOf(known[0]) + 1;
  if (known.length) return pageMonths.indexOf(known[known.length - 1]) + 1;
  return 1;
}

/** "January 2027" on a page → "2027-01". */
export function monthOfText(text: string): string | undefined {
  const m = new RegExp(`\\b(${MONTHS.join("|")})\\s+(\\d{4})\\b`, "i").exec(text);
  return m ? `${m[2]}-${String(MONTHS.indexOf(m[1].toLowerCase()) + 1).padStart(2, "0")}` : undefined;
}

/** The year a calendar covers: the year most of its pages name, else one in the file name, else `fallback`. */
export function calendarYear(pageMonths: (string | undefined)[], fileName: string, fallback: number): number {
  const counts = new Map<number, number>();
  for (const k of pageMonths) if (k) counts.set(Number(k.slice(0, 4)), (counts.get(Number(k.slice(0, 4))) ?? 0) + 1);
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
  if (best) return best[0];
  const m = /\b(20\d\d)\b/.exec(fileName);
  return m ? Number(m[1]) : fallback;
}

/** The month each page of a PDF names, e.g. ["2027-01", "2027-02", …]. */
async function pageMonthsOf(doc: PdfDoc): Promise<(string | undefined)[]> {
  const found: (string | undefined)[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const content = await (await doc.getPage(i)).getTextContent();
    found.push(monthOfText(content.items.map((it) => ("str" in it ? it.str : "")).join(" ")));
  }
  return found;
}

type PdfDoc = import("pdfjs-dist").PDFDocumentProxy;
type PdfJs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
let pdfjsLib: PdfJs | undefined;

/**
 * Safari (macOS and iPadOS up to at least 18) can't loop over a ReadableStream
 * with `for await`, which PDF.js uses to read a page's text. Add it if missing.
 */
export function patchReadableStream(proto: object | undefined = globalThis.ReadableStream?.prototype) {
  if (!proto || Symbol.asyncIterator in proto) return;
  Object.defineProperty(proto, Symbol.asyncIterator, {
    configurable: true,
    writable: true,
    value: async function* (this: ReadableStream) {
      const reader = this.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) return;
          yield value;
        }
      } finally {
        reader.releaseLock();
      }
    },
  });
}

async function loadPdf(bytes: Uint8Array): Promise<PdfDoc> {
  patchReadableStream();
  const pdfjs = (pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs"));
  const worker = await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs.getDocument({ data: bytes }).promise;
}

/** Whether a file is already in the library (attachments aren't in the note list). */
async function exists(lib: Library, path: string): Promise<boolean> {
  try {
    await lib.store.readBytes(path);
    return true;
  } catch {
    return false;
  }
}

export function PdfCalendar({ lib, docs }: { lib: Library; docs: Doc[] }) {
  const cal = findCalendar(docs);
  const [pdf, setPdf] = useState<PdfDoc>();
  const [months, setMonths] = useState<(string | undefined)[]>([]);
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const textBox = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // A new calendar PDF chosen to upload, waiting for its year to be confirmed.
  const [upload, setUpload] = useState<{ bytes: Uint8Array; year: string; busy?: boolean; error?: string }>();
  const box = useRef<HTMLDivElement>(null);
  const touchX = useRef<number | undefined>(undefined);
  // 1 = the whole page fits; more than 1 = zoomed in, panned by scrolling the page box.
  const [zoom, setZoom] = useState(1);
  // Where to center the view after the next draw, as fractions of the page's width and height.
  const focus = useRef<{ fx: number; fy: number } | undefined>(undefined);
  const tap = useRef<{ x: number; y: number; t: number; downX: number; downY: number } | undefined>(undefined);

  useEffect(() => {
    if (!cal) return;
    let cancelled = false;
    setError(undefined);
    (async () => {
      const doc = await loadPdf(await lib.store.readBytes(cal.pdf));
      const found = await pageMonthsOf(doc);
      if (cancelled) return;
      setPdf(doc);
      setMonths(found);
      setPage(startPage(found));
    })().catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      cancelled = true;
    };
  }, [cal?.pdf, lib.store]);

  useEffect(() => {
    if (!pdf || !canvas.current || !box.current) return;
    let task: { cancel(): void; promise: Promise<void> } | undefined;
    const draw = async () => {
      const p = await pdf.getPage(page);
      const frame = box.current!;
      const width = frame.clientWidth * zoom;
      const base = p.getViewport({ scale: 1 });
      const height = (base.height * width) / base.width;
      // iPad Safari refuses canvases over about 16 million pixels, so a big zoom draws at a lower resolution.
      const ratio = Math.min(window.devicePixelRatio || 1, Math.sqrt(16_000_000 / (width * height)));
      const viewport = p.getViewport({ scale: (width / base.width) * ratio });
      const c = canvas.current!;
      c.width = Math.floor(viewport.width);
      c.height = Math.floor(viewport.height);
      c.style.width = `${width}px`;
      c.style.height = `${height}px`;
      const f = focus.current;
      if (f) {
        focus.current = undefined;
        frame.scrollLeft = f.fx * width - frame.clientWidth / 2;
        frame.scrollTop = f.fy * height - frame.clientHeight / 2;
      }
      task?.cancel();
      task = p.render({ canvas: c, viewport });
      // An invisible layer of the page's words over the picture, so they can be selected and copied.
      const layer = textBox.current;
      if (layer && pdfjsLib) {
        layer.replaceChildren();
        const cssScale = width / base.width;
        layer.style.setProperty("--total-scale-factor", String(cssScale));
        const text = new pdfjsLib.TextLayer({ textContentSource: await p.getTextContent(), container: layer, viewport: p.getViewport({ scale: cssScale }) });
        await text.render().catch(() => undefined);
      }
      await task.promise.catch(() => undefined);
    };
    void draw();
    const onResize = () => void draw();
    addEventListener("resize", onResize);
    return () => {
      removeEventListener("resize", onResize);
      task?.cancel();
    };
  }, [pdf, page, zoom]);

  if (!cal) return null;
  const total = pdf?.numPages ?? 0;
  const go = (d: number) => {
    setZoom(1);
    setPage((p) => Math.min(Math.max(1, p + d), total || 1));
  };
  /** Zoom to `to`, keeping the point at fractions (fx, fy) of the page in the middle of the view. */
  const zoomTo = (to: number, fx?: number, fy?: number) => {
    const frame = box.current;
    const c = canvas.current;
    if (!frame || !c) return;
    const next = to < 1.1 ? 1 : Math.min(to, MAX_ZOOM);
    focus.current = {
      fx: fx ?? (frame.scrollLeft + frame.clientWidth / 2) / c.clientWidth,
      fy: fy ?? (frame.scrollTop + frame.clientHeight / 2) / c.clientHeight,
    };
    setZoom(next);
  };
  // A double tap (or double click) on a day zooms in on it; another one zooms back out.
  const onPointerDown = (e: PointerEvent) => {
    const t = tap.current;
    tap.current = { x: t?.x ?? 0, y: t?.y ?? 0, t: t?.t ?? 0, downX: e.clientX, downY: e.clientY };
  };
  const onPointerUp = (e: PointerEvent) => {
    const t = tap.current;
    if (!t || Math.hypot(e.clientX - t.downX, e.clientY - t.downY) > 10) return; // a drag, not a tap
    const now = Date.now();
    if (now - t.t < 350 && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 40) {
      tap.current = undefined;
      window.getSelection()?.removeAllRanges();
      if (zoom > 1) return zoomTo(1, 0.5, 0);
      const rect = canvas.current!.getBoundingClientRect();
      zoomTo(DAY_ZOOM, (e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
      return;
    }
    tap.current = { ...t, x: e.clientX, y: e.clientY, t: now };
  };
  const label = months[page - 1];
  const choose = async (file: File | undefined) => {
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    let months: (string | undefined)[] = [];
    try {
      // PDF.js may take over the buffer it reads, so give it a copy.
      months = await pageMonthsOf(await loadPdf(bytes.slice()));
    } catch {
      setUpload({ bytes, year: "", error: "That file doesn't look like a PDF." });
      return;
    }
    setUpload({ bytes, year: String(calendarYear(months, file.name, (cal?.year ?? new Date().getFullYear()) + 1)) });
  };
  const addCalendar = async () => {
    if (!upload || !/^\d{4}$/.test(upload.year)) return;
    setUpload({ ...upload, busy: true, error: undefined });
    try {
      const title = `Lectionary Calendar ${upload.year}`;
      const taken = new Set(lib.reference().map((d) => d.path));
      let name = `${title}.pdf`;
      for (let n = 2; taken.has(`Reference/attachments/${name}`) || (await exists(lib, `Reference/attachments/${name}`)); n++) name = `${title} (${n}).pdf`;
      await lib.store.add(`Reference/attachments/${name}`, upload.bytes);
      const note = await lib.createReference(title);
      await lib.save({ ...note, body: `[${name}](${encodeURI(`attachments/${name}`)})\n` });
      setUpload(undefined);
    } catch (e) {
      setUpload({ ...upload, busy: false, error: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <section class="calendar">
      <div class="calendar-head">
        <a href={href({ name: "edit", path: cal.doc.path })}>{str(cal.doc.data.title)}</a>
        {total > 0 && (
          <span class="pager">
            <button onClick={() => go(-1)} disabled={page <= 1} aria-label="Previous page">
              ‹
            </button>
            <span class="muted">
              {label ? new Date(`${label}-15`).toLocaleDateString(undefined, { month: "long", year: "numeric" }) : `Page ${page}`} · {page} of {total}
            </span>
            <button onClick={() => go(1)} disabled={page >= total} aria-label="Next page">
              ›
            </button>
            <span class="zoom">
              <button onClick={() => zoomTo(zoom / 1.5)} disabled={zoom <= 1} aria-label="Zoom out">
                −
              </button>
              <button onClick={() => zoomTo(zoom * 1.5)} disabled={zoom >= MAX_ZOOM} aria-label="Zoom in">
                +
              </button>
              {zoom > 1 && (
                <button class="link" onClick={() => zoomTo(1, 0.5, 0)}>
                  Whole page
                </button>
              )}
            </span>
          </span>
        )}
        <button class="link upload-calendar" onClick={() => fileInput.current?.click()}>
          Upload new calendar
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="application/pdf,.pdf"
          hidden
          onChange={(e) => {
            const input = e.target as HTMLInputElement;
            void choose(input.files?.[0]);
            input.value = "";
          }}
        />
      </div>
      {upload && (
        <div class="calendar-upload">
          {upload.year || !upload.error ? (
            <>
              <label>
                Which year is this calendar for?
                <input
                  type="number"
                  inputMode="numeric"
                  value={upload.year}
                  onInput={(e) => setUpload({ ...upload, year: (e.target as HTMLInputElement).value })}
                />
              </label>
              <button class="primary" disabled={upload.busy || !/^\d{4}$/.test(upload.year)} onClick={() => void addCalendar()}>
                {upload.busy ? "Adding…" : "Add calendar"}
              </button>
            </>
          ) : null}
          <button class="link" disabled={upload.busy} onClick={() => setUpload(undefined)}>
            Cancel
          </button>
          {upload.error && <p class="error">{upload.error}</p>}
        </div>
      )}
      <div
        class={zoom > 1 ? "calendar-page zoomed" : "calendar-page"}
        ref={box}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          const start = touchX.current;
          if (start === undefined || zoom > 1) return; // zoomed in, a swipe pans
          // Dragging to select words isn't a page turn.
          if (!(window.getSelection()?.isCollapsed ?? true)) return;
          const dx = e.changedTouches[0].clientX - start;
          if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
        }}
      >
        {pdf && !error && zoom === 1 && <p class="calendar-hint muted">Double-tap a day to zoom in on it.</p>}
        {error ? <p class="muted">The calendar could not be opened: {error}</p> : !pdf ? <p class="muted">Loading calendar…</p> : null}
        <div class="calendar-sheet" hidden={!pdf || !!error}>
          <canvas ref={canvas} />
          <div class="textLayer" ref={textBox} />
        </div>
      </div>
    </section>
  );
}
