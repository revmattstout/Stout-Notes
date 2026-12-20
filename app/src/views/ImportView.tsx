// Brings the Evernote backlog in from the browser: pick the exported .enex files,
// and the importer writes sermons, attachments and the log into the library.
// Nothing already in the library is overwritten.

import { useState } from "preact/hooks";
import { parseEnex } from "../../../src/enex";
import { importLibrary, type NotebookInput, type NotebookRole, type ImportReport } from "../../../src/importer";
import { href } from "../App";
import type { Library } from "../library";

const ROLES: { role: NotebookRole; label: string; hint: string; multiple?: boolean }[] = [
  { role: "current", label: "Current series", hint: "Sermons you are working on now" },
  { role: "archive", label: "Sermon archive", hint: "Sermons already preached" },
  { role: "log", label: "Sermon log", hint: "The notebook with one note per year" },
  { role: "other", label: "Other notebooks (optional)", hint: "Anything else to bring along", multiple: true },
];

type Phase =
  | { kind: "choose" }
  | { kind: "working"; step: string; done: number; total: number }
  | { kind: "done"; report: ImportReport; written: number; skipped: string[]; reportText: string }
  | { kind: "error"; message: string };

function formatSize(bytes: number): string {
  return bytes > 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`;
}

export function ImportView({ lib }: { lib: Library }) {
  const [picked, setPicked] = useState<Partial<Record<NotebookRole, File[]>>>({});
  const [phase, setPhase] = useState<Phase>({ kind: "choose" });

  const run = async () => {
    try {
      setPhase({ kind: "working", step: "Reading the Evernote files", done: 0, total: 0 });
      const notebooks: NotebookInput[] = [];
      for (const { role } of ROLES) {
        for (const file of picked[role] ?? []) {
          setPhase({ kind: "working", step: `Reading ${file.name} (${formatSize(file.size)})`, done: 0, total: 0 });
          let xml: string;
          try {
            xml = await file.text();
          } catch {
            throw new Error(
              `Couldn't read "${file.name}". This usually means the file changed after you chose it (for example, Evernote was still saving it, or it was exported again), or it is stored only in iCloud and not on this Mac. Wait for the export to finish, choose the file again, and press Import.`,
            );
          }
          let notes;
          try {
            notes = parseEnex(xml);
          } catch (e) {
            throw new Error(`"${file.name}" doesn't look like an Evernote export (.enex): ${e instanceof Error ? e.message : e}`);
          }
          notebooks.push({ name: file.name.replace(/\.enex$/i, ""), role, notes });
        }
      }
      const { files, report } = importLibrary(notebooks);
      const skipped: string[] = [];
      let done = 0;
      const queue = [...files];
      const worker = async () => {
        for (let f = queue.shift(); f; f = queue.shift()) {
          try {
            await lib.store.add(f.path, f.data);
          } catch {
            skipped.push(f.path);
          }
          done++;
          setPhase({ kind: "working", step: "Saving to your library", done, total: files.length });
        }
      };
      await Promise.all(Array.from({ length: 4 }, worker));
      const reportFile = files.find((f) => f.path === "Import report.md");
      setPhase({
        kind: "done",
        report,
        written: files.length - skipped.length,
        skipped,
        reportText: typeof reportFile?.data === "string" ? reportFile.data : "",
      });
      void lib.refresh();
    } catch (e) {
      setPhase({ kind: "error", message: e instanceof Error ? e.message : String(e) });
    }
  };

  const any = Object.values(picked).some((l) => l && l.length);

  return (
    <div class="page narrow">
      <header class="topbar">
        <a href="#/settings" class="back">
          ← Settings
        </a>
        <h1>Import from Evernote</h1>
      </header>

      {phase.kind === "choose" && (
        <>
          {lib.store.kind === "demo" && (
            <div class="banner">
              No cloud service is connected, so this would import into the sample library in this browser only (without attachments).
              Connect Dropbox, Google Drive or OneDrive in <a href="#/settings">Settings</a> first for the real import.
            </div>
          )}
          <ol class="steps">
            <li>
              On your Mac, open Evernote, right-click each notebook below, and choose <b>Export Notebook…</b> Pick the{" "}
              <b>ENEX</b> format and keep tags and created date ticked.
            </li>
            <li>Choose each exported file here, then press Import.</li>
          </ol>
          {ROLES.map(({ role, label, hint, multiple }) => (
            <label key={role}>
              {label}
              <span class="muted small">{hint}</span>
              <input
                type="file"
                accept=".enex"
                multiple={multiple}
                onChange={(e) => {
                  const files = [...((e.target as HTMLInputElement).files ?? [])];
                  setPicked((p) => ({ ...p, [role]: files }));
                }}
              />
            </label>
          ))}
          <button class="primary" disabled={!any} onClick={run}>
            Import
          </button>
        </>
      )}

      {phase.kind === "working" && (
        <p>
          {phase.step}
          {phase.total ? `: ${phase.done} of ${phase.total} files` : "…"}
        </p>
      )}

      {phase.kind === "done" && (
        <>
          <div class="banner">
            Imported {phase.report.sermons} sermons, {phase.report.otherNotes} other notes and {phase.report.attachments} attachments.{" "}
            {phase.report.logEntries.filter((e) => e.matchedPath).length} of {phase.report.logEntries.length} Sundays in your log
            were matched to a sermon.
            {phase.skipped.length > 0 && ` ${phase.skipped.length} files were already in your library and were left alone.`}
          </div>
          <p>
            The full report is saved in your library as "Import report.md". <a href={href({ name: "library" })}>Go to your sermons</a>
          </p>
          <pre class="report">{phase.reportText}</pre>
        </>
      )}

      {phase.kind === "error" && (
        <>
          <div class="banner error">The import stopped: {phase.message}</div>
          <p class="muted small">Nothing already in your library was changed.</p>
          <button
            onClick={() => {
              setPicked({});
              setPhase({ kind: "choose" });
            }}
          >
            Choose the files again
          </button>
        </>
      )}
    </div>
  );
}
