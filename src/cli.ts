#!/usr/bin/env node
// Command-line Evernote importer.
//
//   npx tsx src/cli.ts --current "Current Series.enex" --archive "Sermon Archive.enex" \
//     --log "Sermon Log.enex" --out "~/Dropbox/Apps/Stout Notes"
//
// Any other notebook can be added with --other "Name.enex" (repeatable).

import { mkdir, readFile, writeFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { parseEnex } from "./enex.js";
import { importLibrary, type NotebookInput, type NotebookRole } from "./importer.js";

const USAGE = `Usage: stout-import --archive A.enex [--current C.enex] [--log L.enex] [--other O.enex ...] --out <folder> [--force]

  --current  Evernote export of the current series notebook
  --archive  Evernote export of the sermon archive notebook
  --log      Evernote export of the sermon log notebook (one note per year)
  --other    Any other notebook; its notes go under Notes/<notebook name>/
  --out      Folder to write the library into (for example your Dropbox folder)
  --force    Write into --out even if it already has files in it`;

async function main(argv: string[]) {
  const inputs: { role: NotebookRole; file: string }[] = [];
  let out: string | undefined;
  let force = false;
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
    else if (a === "--force") force = true;
    else if (a === "--help" || a === "-h") {
      console.log(USAGE);
      return;
    } else throw new Error(`Unknown option ${a}\n\n${USAGE}`);
  }
  if (!inputs.length || !out) throw new Error(USAGE);

  const outDir = resolve(out.replace(/^~(?=\/)/, process.env.HOME ?? "~"));
  if (existsSync(outDir) && (await readdir(outDir)).length && !force) {
    throw new Error(`${outDir} is not empty. Pick an empty folder, or add --force to write into it anyway.`);
  }

  const notebooks: NotebookInput[] = [];
  for (const { role, file } of inputs) {
    const xml = await readFile(file, "utf8");
    const notes = parseEnex(xml);
    notebooks.push({ name: basename(file).replace(/\.enex$/i, ""), role, notes });
    console.log(`Read ${notes.length} notes from ${basename(file)} (${role})`);
  }

  const { files, report } = importLibrary(notebooks);
  for (const f of files) {
    const target = join(outDir, ...f.path.split("/"));
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, f.data);
  }

  const matched = report.logEntries.filter((e) => e.matchedPath).length;
  console.log(
    `\nWrote ${files.length} files to ${outDir}\n` +
      `  ${report.sermons} sermons, ${report.otherNotes} other notes, ${report.attachments} attachments\n` +
      `  Sermon log: ${matched} of ${report.logEntries.length} Sundays matched to a sermon\n` +
      `See "Import report.md" in that folder for anything to check by hand.`,
  );
}

main(process.argv.slice(2)).catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
