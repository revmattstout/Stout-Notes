import { useEffect, useMemo, useState } from "preact/hooks";
import { href, useLibrary } from "../App";
import { list, str, type Doc, type Library } from "../library";
import { autoSyncReadwise, checkToken, lastReadwiseSync, matchingHighlights, quoteWithSource, readwiseToken, runReadwiseSync, setReadwiseToken } from "../readwise";
import { StatusLine, Tabs, PageHeading } from "./LibraryView";

/** Highlights from Readwise: one note per book or article, searchable. */
export function ReadwiseView({ lib }: { lib: Library }) {
  useLibrary(lib);
  const [token, setToken] = useState(readwiseToken());
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  const [error, setError] = useState<string>();

  const sync = async (t = token) => {
    if (!t || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const r = await runReadwiseSync(lib, t, setMessage);
      setMessage(
        r.created || r.updated
          ? `Synced: ${r.created} new and ${r.updated} updated ${r.created + r.updated === 1 ? "note" : "notes"}.`
          : "Everything is up to date.",
      );
    } catch (e) {
      setMessage(undefined);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    // The app syncs on its own once a day; opening the tab catches up if a day has passed.
    if (token) void autoSyncReadwise(lib);
  }, [token, lib.status.kind, lib.docs.size]);

  const q = query.trim().toLowerCase();
  const all = lib.readwise();
  const docs = useMemo(
    () =>
      all
        .filter((d) => !q || haystack(d).includes(q))
        .sort((a, b) => str(a.data.title).localeCompare(str(b.data.title))),
    [all, q],
  );

  const hitCount = useMemo(() => (q ? docs.reduce((n, d) => n + matchingHighlights(d.body, q).length, 0) : 0), [docs, q]);

  return (
    <div class="page">
      <header class="topbar">
        <PageHeading lib={lib} title="Readwise" />
        <nav>
          <a href={href({ name: "log" })}>Sermon log</a>
          <a href={href({ name: "settings" })}>Settings</a>
          {token && (
            <button class="primary" onClick={() => void sync()} disabled={busy}>
              {busy ? "Syncing…" : "Sync now"}
            </button>
          )}
        </nav>
      </header>
      <StatusLine lib={lib} />
      <Tabs on="readwise" />

      {!token ? (
        <TokenSetup
          onSaved={(t) => {
            setToken(t);
            void sync(t);
          }}
        />
      ) : (
        <>
          {message && <p class="status">{message}</p>}
          {error && <p class="status error">{error}</p>}
          <input
            class="search"
            type="search"
            placeholder="Search highlights, titles and authors"
            value={query}
            onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
          />
          {q && (
            <p class="status">
              {hitCount === 1 ? "1 highlight" : `${hitCount} highlights`} in {docs.length === 1 ? "1 source" : `${docs.length} sources`}.
            </p>
          )}
          <ul class="sermons">
            {docs.map((d) => {
              const found = q ? matchingHighlights(d.body, q) : [];
              return (
                <li key={d.path}>
                  <a href={href({ name: "edit", path: d.path })}>
                    <span class="title">{str(d.data.title)}</span>
                    <span class="meta">
                      {[str(d.data.author), category(str(d.data.category)), countLabel(str(d.data.highlights))].filter(Boolean).join(" · ")}
                    </span>
                  </a>
                  {found.length > 0 && (
                    <ol class="found-highlights">
                      {found.map((h, i) => (
                        <li key={i}>
                          <blockquote>
                            <Marked text={h.text} q={q} />
                          </blockquote>
                          {h.note && (
                            <p class="found-note">
                              <strong>Note:</strong> <Marked text={h.note} q={q} />
                            </p>
                          )}
                          <div class="found-meta">
                            {h.meta && <span class="muted small">{h.meta}</span>}
                            <CopyButton text={quoteWithSource(h.text, d.data)} />
                          </div>
                        </li>
                      ))}
                    </ol>
                  )}
                </li>
              );
            })}
          </ul>
          {!docs.length && <p class="muted">{q ? "Nothing matches." : busy ? "" : "No highlights yet. Tap Sync now."}</p>}
          <p class="small muted readwise-forget">
            Connected to Readwise on this device. Syncs on its own once a day
            {lastReadwiseSync() ? ` (last synced ${new Date(lastReadwiseSync()).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })})` : ""}.{" "}
            <button
              class="link"
              onClick={() => {
                if (!confirm("Disconnect Readwise on this device? Your highlight notes stay in Stout Notes.")) return;
                setReadwiseToken(null);
                setToken("");
              }}
            >
              Disconnect
            </button>
          </p>
        </>
      )}
    </div>
  );
}

function TokenSetup({ onSaved }: { onSaved: (token: string) => void }) {
  const [value, setValue] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string>();
  const save = async () => {
    const t = value.trim();
    if (!t) return;
    setChecking(true);
    setError(undefined);
    try {
      if (!(await checkToken(t))) throw new Error("Readwise didn't accept that token. Copy it again and paste it here.");
      setReadwiseToken(t);
      onSaved(t);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setChecking(false);
    }
  };
  return (
    <div class="card setup">
      <h2>Connect Readwise</h2>
      <ol>
        <li>
          Open{" "}
          <a href="https://readwise.io/access_token" target="_blank" rel="noopener">
            readwise.io/access_token
          </a>{" "}
          and sign in.
        </li>
        <li>Tap “Get Access Token” and copy the token.</li>
        <li>Paste it below and tap Connect.</li>
      </ol>
      <div class="row">
        <input
          type="password"
          autocomplete="off"
          placeholder="Readwise access token"
          value={value}
          onInput={(e) => setValue((e.target as HTMLInputElement).value)}
        />
        <button class="primary" onClick={() => void save()} disabled={checking || !value.trim()}>
          {checking ? "Checking…" : "Connect"}
        </button>
      </div>
      {error && <p class="status error">{error}</p>}
      <p class="small muted">The token stays on this device. Your highlights are saved as notes in your Stout Notes cloud folder, so your other devices see them too.</p>
    </div>
  );
}

function haystack(d: Doc): string {
  return [str(d.data.title), str(d.data.author), list(d.data.tags).join(" "), d.body].join("\n").toLowerCase();
}

/** The words around the first match in the highlights, for the search results. */
export function snippet(body: string, q: string): string {
  const text = body.replace(/^>\s?/gm, "").replace(/[*_#[\]]/g, "").replace(/\(https?:[^)]*\)/g, "");
  const i = text.toLowerCase().indexOf(q);
  if (i < 0) return "";
  const start = Math.max(0, text.lastIndexOf("\n", i) + 1, i - 80);
  const nl = text.indexOf("\n", i);
  const end = Math.min(nl < 0 ? text.length : nl, i + q.length + 120);
  return `${start > 0 && text[start - 1] !== "\n" ? "…" : ""}${text.slice(start, end).trim()}${end < (nl < 0 ? text.length : nl) ? "…" : ""}`;
}

function category(c: string): string {
  return { books: "Book", articles: "Article", tweets: "Tweet", podcasts: "Podcast", supplementals: "Supplemental" }[c] ?? "";
}

function countLabel(n: string): string {
  return n ? `${n} ${n === "1" ? "highlight" : "highlights"}` : "";
}

/** Text with each place the search words appear marked. */
function Marked({ text, q }: { text: string; q: string }) {
  const parts: (string | preact.JSX.Element)[] = [];
  const lower = text.toLowerCase();
  let from = 0;
  for (let i = lower.indexOf(q); q && i >= 0; i = lower.indexOf(q, from)) {
    parts.push(text.slice(from, i), <mark key={i}>{text.slice(i, i + q.length)}</mark>);
    from = i + q.length;
  }
  parts.push(text.slice(from));
  return <>{parts}</>;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      class="link small"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          /* clipboard not available: the text can still be selected */
        }
      }}
    >
      {copied ? "Copied" : "Copy"}
    </button>
  );
}
