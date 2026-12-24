// Pulpit mode: the sermon laid out as screen-sized pages that you turn like a
// book (swipe, tap the edge, or a Bluetooth page-turner), never scroll.
//
// How: the text flows into CSS columns exactly one screen wide, and turning a
// page slides the column strip by one screen width.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { marked } from "marked";
import { go, useLibrary } from "../App";
import { formatDate, list, str, type Library } from "../library";
import { getPref, setPref } from "../prefs";

const FONT_KEY = "stout-notes:pulpit-font";
const SIZES = [20, 23, 26, 30, 34, 39, 45, 52];

export function PulpitView({ lib, path }: { lib: Library; path: string }) {
  useLibrary(lib);
  const doc = lib.docs.get(path);
  const [sizeIdx, setSizeIdx] = useState(() => Number(getPref(FONT_KEY) ?? 3));
  const [page, setPage] = useState(0);
  const [pages, setPages] = useState(1);
  const [chrome, setChrome] = useState(true);
  const [drag, setDrag] = useState(0);
  const [width, setWidth] = useState(() => window.innerWidth);
  const [height, setHeight] = useState(() => window.innerHeight);
  const [started] = useState(() => Date.now());
  const [, tick] = useState(0);
  const strip = useRef<HTMLDivElement>(null);
  const progress = useRef(0);

  const html = useMemo(() => (doc ? (marked.parse(doc.body, { async: false, gfm: true, breaks: false }) as string) : ""), [doc?.body]);
  const pad = Math.round(Math.min(width, height) * 0.06);
  const fontSize = SIZES[Math.min(SIZES.length - 1, Math.max(0, sizeIdx))];

  // Re-measure when the screen turns or the text size changes, keeping your place.
  useLayoutEffect(() => {
    const el = strip.current;
    if (!el) return;
    const n = Math.max(1, Math.ceil((el.scrollWidth - pad - 1) / width));
    setPages(n);
    setPage(Math.min(n - 1, Math.round(progress.current * (n - 1))));
  }, [html, width, height, fontSize, pad]);

  useEffect(() => {
    progress.current = pages > 1 ? page / (pages - 1) : 0;
  }, [page, pages]);

  // The controls get out of the way once you start turning pages; tap the middle to bring them back.
  useEffect(() => {
    if (page > 0) setChrome(false);
  }, [page]);

  useEffect(() => {
    const onResize = () => {
      setWidth(window.innerWidth);
      setHeight(window.innerHeight);
    };
    addEventListener("resize", onResize);
    const clock = window.setInterval(() => tick((t) => t + 1), 15_000);
    return () => {
      removeEventListener("resize", onResize);
      window.clearInterval(clock);
    };
  }, []);

  // Keep the screen on while preaching.
  useEffect(() => {
    let lock: WakeLockSentinel | undefined;
    const acquire = async () => {
      try {
        lock = await navigator.wakeLock?.request("screen");
      } catch {
        /* not supported or not allowed; the screen may dim */
      }
    };
    void acquire();
    const onVisible = () => document.visibilityState === "visible" && void acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release();
    };
  }, []);

  const next = () => setPage((p) => Math.min(pages - 1, p + 1));
  const prev = () => setPage((p) => Math.max(0, p - 1));
  const exit = () => go({ name: "edit", path });

  // Keyboard and page-turner pedals (most send arrow or page keys).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(e.key)) {
        e.preventDefault();
        next();
      } else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(e.key)) {
        e.preventDefault();
        prev();
      } else if (e.key === "Escape") exit();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [pages]);

  // Swipe and tap.
  const start = useRef<{ x: number; y: number; t: number } | null>(null);
  const onPointerDown = (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest(".pulpit-chrome, .pulpit-close")) return;
    start.current = { x: e.clientX, y: e.clientY, t: Date.now() };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!start.current) return;
    let dx = e.clientX - start.current.x;
    // Resist at the first and last page.
    if ((page === 0 && dx > 0) || (page === pages - 1 && dx < 0)) dx /= 4;
    setDrag(dx);
  };
  const onPointerUp = (e: PointerEvent) => {
    const s = start.current;
    start.current = null;
    setDrag(0);
    if (!s) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    const fast = Date.now() - s.t < 300;
    if (Math.abs(dx) > Math.max(50, width * 0.12) || (fast && Math.abs(dx) > 25 && Math.abs(dx) > Math.abs(dy))) {
      if (dx < 0) next();
      else prev();
    } else if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
      // Tap: right third turns forward, left third turns back, middle shows the controls.
      if (s.x > width * 0.67) next();
      else if (s.x < width * 0.33) prev();
      else setChrome((c) => !c);
    }
  };

  const setSize = (i: number) => {
    const v = Math.min(SIZES.length - 1, Math.max(0, i));
    setSizeIdx(v);
    setPref(FONT_KEY, String(v));
  };

  if (!doc) return <div class="splash">Loading…</div>;

  const minutes = Math.floor((Date.now() - started) / 60_000);
  const preached = list(doc.data.preached);

  return (
    <div
      class="pulpit"
      style={{ fontSize: `${fontSize}px` }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        start.current = null;
        setDrag(0);
      }}
    >
      <div
        ref={strip}
        class="pulpit-strip"
        style={{
          width: `${width}px`,
          height: `${height}px`,
          padding: `${pad}px ${pad}px ${pad * 1.4}px`,
          columnWidth: `${width - 2 * pad}px`,
          columnGap: `${2 * pad}px`,
          transform: `translate3d(${-page * width + drag}px,0,0)`,
          transition: drag ? "none" : "transform 260ms ease-out",
        }}
      >
        <header class="pulpit-title">
          <h1>{str(doc.data.title)}</h1>
          <p>{[str(doc.data.scripture), preached.length ? formatDate(preached[preached.length - 1]) : ""].filter(Boolean).join(" · ")}</p>
        </header>
        <div class="pulpit-body" dangerouslySetInnerHTML={{ __html: html }} />
      </div>

      <div class="pulpit-page-number" aria-live="polite">
        {page + 1} / {pages}
      </div>

      {!chrome && (
        <button class="pulpit-close" aria-label="Close pulpit mode" title="Close" onClick={exit}>
          ×
        </button>
      )}

      {chrome && (
        <div class="pulpit-chrome">
          <button onClick={exit}>Done</button>
          <span class="pulpit-clock">{minutes} min</span>
          <span class="spacer" />
          <button aria-label="Smaller text" onClick={() => setSize(sizeIdx - 1)}>
            A−
          </button>
          <button aria-label="Larger text" onClick={() => setSize(sizeIdx + 1)}>
            A+
          </button>
        </div>
      )}
    </div>
  );
}
