#!/usr/bin/env node
// Command-line Evernote importer. Handles exports of any size: each file is
// read twice, a note at a time, and attachments stream straight to disk.
//
//   npx tsx src/cli.ts --current "Current Series.enex" --archive "Sermon Archive.enex" \
//     --log "Sermon Log.enex" --out "~/Dropbox/Apps/Stout Notes"
//
// Any other notebook can be added with --other "Name.enex". Every option may be repeated.
// Files already in --out are never overwritten, so an interrupted import can simply be run again.

import { copyFile, mkdir, mkdtemp, rename, rm, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { streamEnex } from "./enex-stream.js";
import type { EnexNote } from "./enex.js";
import { ImportPlan, type NoteMeta, type NotebookRole, type OutputFile } from "./importer.js";

const USAGE = `Usage: stout-import --archive A.enex [--current C.enex] [--log L.enex] [--other O.enex ...] --out <folder>
       [--max-attachment-mb N] [--temp <folder>]

  --current  Evernote export of the current series notebook
  --archive  Evernote export of the sermon archive notebook
  --log      Evernote export of the sermon log notebook (one note per year)
  --other    Any other notebook; its notes go under Notes/<notebook name>/
  --out      Folder to write the library into (for example the Stout Notes Dropbox folder)
  --max-attachment-mb  Leave out attachments larger than this (default: keep all)
  --temp     Folder for temporary files (default: the system temp folder)
  --markdown-only  Write only the Markdown files (sermons, logs, report), not
             attachments. Use it to refresh sermon details after an earlier import.

Files that already exist in --out are left alone, so the import can be re-run safely.`;

function log(msg: string) {
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${msg}`);
}

async function main(argv: string[]) {
  const inputs: { role: NotebookRole; file: string }[] = [];
  let out: string | undefined;
  let maxMb: number | undefined;
  let temp: string | undefined;
  let markdownOnly = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (!v) throw new Error(`${a} needs a value.\n\n${USAGE}`);
      return v;
    };
    if (a === "--current" || a === "--archive" || a === "--log" || a === "--other") {
      inputs.push({ role: a.slice(2) as NotebookRole, file: next() });
    } else if (a === "--out") out = next();
    else if (a === "--max-attachment-mb") maxMb = Number(next());
    else if (a === "--temp") temp = next();
    else if (a === "--markdown-only") markdownOnly = true;
    else if (a === "--force") {
      /* accepted for compatibility: existing files are never overwritten */
    } else if (a === "--help" || a === "-h") {
      console.log(USAGE);
      return;
    } else throw new Error(`Unknown option ${a}\n\n${USAGE}`);
  }
  if (!inputs.length || !out) throw new Error(USAGE);
  const home = process.env.HOME ?? "~";
  const outDir = resolve(out.replace(/^~(?=\/)/, home));
  await mkdir(outDir, { recursive: true });
  const tempDir = await mkdtemp(join(temp ?? tmpdir(), "stout-import-"));

  try {
    // Pass 1: titles and dates only, to plan file names and match the sermon log.
    const planInput: { name: string; role: NotebookRole; notes: (NoteMeta | EnexNote)[] }[] = [];
    for (const { role, file } of inputs) {
      const notes: (NoteMeta | EnexNote)[] = [];
      const size = (await stat(file)).size;
      log(`Reading ${basename(file)} (${(size / 1e6).toFixed(0)} MB) for titles and dates…`);
      for await (const { note } of streamEnex(file)) {
        if (role === "log") notes.push(note);
        else notes.push({ title: note.title, created: note.created, updated: note.updated, tags: note.tags, sourceUrl: note.sourceUrl });
        if (notes.length % 100 === 0) log(`  ${notes.length} notes`);
      }
      log(`  ${notes.length} notes in ${basename(file)}`);
      planInput.push({ name: notebookName(file), role, notes });
    }
    const plan = new ImportPlan(planInput);
    const matched = plan.report.logEntries.filter((e) => e.matchedPath).length;
    log(`Sermon log: ${matched} of ${plan.report.logEntries.length} Sundays matched to a sermon.`);

    // Pass 2: write each note, with attachments streamed to disk.
    let written = 0;
    let skipped = 0;
    const put = async (f: OutputFile) => {
      const target = join(outDir, ...f.path.split("/"));
      if (existsSync(target)) return void skipped++;
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target + ".partial", f.data);
      await rename(target + ".partial", target);
      written++;
    };
    for (const [i, { role, file }] of inputs.entries()) {
      if (role === "log") continue;
      log(`Writing notes from ${basename(file)}…`);
      let j = 0;
      for await (const { note, leftOut } of streamEnex(file, {
        tempDir,
        maxAttachmentBytes: maxMb ? maxMb * 1e6 : undefined,
      })) {
        const { file: md, attachments } = plan.renderNote(i, j++, note, leftOut);
        for (const a of attachments) {
          const target = join(outDir, ...a.path.split("/"));
          if (markdownOnly) continue;
          if (existsSync(target)) skipped++;
          else if (a.resource.tempFile) {
            await mkdir(dirname(target), { recursive: true });
            // Copy under a temporary name first, so a run that is cut off
            // never leaves a half-written file that a re-run would skip.
            await copyFile(a.resource.tempFile, target + ".partial");
            await rename(target + ".partial", target);
            written++;
          }
        }
        for (const a of note.resources) if (a.tempFile) await rm(a.tempFile, { force: true });
        await put(md);
        if (j % 25 === 0) log(`  ${j} notes written`);
      }
      log(`  ${j} notes from ${basename(file)} done`);
    }
    for (const f of plan.finish()) {
      // The report is always refreshed; everything else is never overwritten.
      if (f.path === "Import report.md") {
        await writeFile(join(outDir, f.path), f.data);
        written++;
      } else await put(f);
    }

    const r = plan.report;
    log(
      `Done. Wrote ${written} files to ${outDir} (${skipped} already there, left alone).\n` +
        `  ${r.sermons} sermons, ${r.otherNotes} other notes, ${r.attachments} attachments` +
        (r.leftOut.length ? `, ${r.leftOut.length} attachments left out` : "") +
        `\n  Sermon log: ${matched} of ${r.logEntries.length} Sundays matched to a sermon\n` +
        `See "Import report.md" in that folder for anything to check by hand.`,
    );
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

/** "archive (941 notes).enex" -> "archive" */
function notebookName(file: string): string {
  return basename(file).replace(/\.enex$/i, "").replace(/\s*\(\d+ notes?\)\s*$/i, "").trim() || "Notebook";
}

main(process.argv.slice(2)).catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
