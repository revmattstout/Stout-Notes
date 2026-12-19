// The newest lectionary calendar, shown at the top of Reference material.
// Opens to this month's page; before the calendar's year starts it opens to
// its first month, and after it ends to its last. Arrows page through it.

import { useEffect, useRef, useState } from "preact/hooks";
import { href } from "../App";
import { str, type Doc, type Library } from "../library";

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

type PdfDoc = import("pdfjs-dist").PDFDocumentProxy;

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
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const worker = await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs.getDocument({ data: bytes }).promise;
}

export function PdfCalendar({ lib, docs }: { lib: Library; docs: Doc[] }) {
  const cal = findCalendar(docs);
  const [pdf, setPdf] = useState<PdfDoc>();
  const [months, setMonths] = useState<(string | undefined)[]>([]);
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const touchX = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!cal) return;
    let cancelled = false;
    setError(undefined);
    (async () => {
      const doc = await loadPdf(await lib.store.readBytes(cal.pdf));
      const found: (string | undefined)[] = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const content = await (await doc.getPage(i)).getTextContent();
        found.push(monthOfText(content.items.map((it) => ("str" in it ? it.str : "")).join(" ")));
      }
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
      const width = box.current!.clientWidth;
      const base = p.getViewport({ scale: 1 });
      const ratio = window.devicePixelRatio || 1;
      const viewport = p.getViewport({ scale: (width / base.width) * ratio });
      const c = canvas.current!;
      c.width = viewport.width;
      c.height = viewport.height;
      c.style.width = `${width}px`;
      c.style.height = `${viewport.height / ratio}px`;
      task?.cancel();
      task = p.render({ canvas: c, viewport });
      await task.promise.catch(() => undefined);
    };
    void draw();
    const onResize = () => void draw();
    addEventListener("resize", onResize);
    return () => {
      removeEventListener("resize", onResize);
      task?.cancel();
    };
  }, [pdf, page]);

  if (!cal) return null;
  const total = pdf?.numPages ?? 0;
  const go = (d: number) => setPage((p) => Math.min(Math.max(1, p + d), total || 1));
  const label = months[page - 1];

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
          </span>
        )}
      </div>
      <div
        class="calendar-page"
        ref={box}
        onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          const start = touchX.current;
          if (start === undefined) return;
          const dx = e.changedTouches[0].clientX - start;
          if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
        }}
      >
        {error ? <p class="muted">The calendar could not be opened: {error}</p> : !pdf ? <p class="muted">Loading calendar…</p> : null}
        <canvas ref={canvas} hidden={!pdf || !!error} />
      </div>
    </section>
  );
}
