// A library kept in this browser only, with a few sample sermons, so the app
// can be tried before Dropbox is connected.

import type { FileMeta, LibraryStore, WriteResult } from "./types";

const KEY = "stout-notes:demo-files";

type Files = Record<string, { text: string; rev: string }>;

const SAMPLES: Record<string, string> = {
  "Sermons/Current series/2026-12-06 Advent 2 Peace.md": `---
title: "Advent 2: Peace"
type: "sermon"
status: "in progress"
preached: []
scripture: "Isaiah 11:1-10"
series: "Advent 2026"
church: ""
tags: ["advent", "peace"]
---

## The shoot from the stump

Isaiah speaks to a people who feel cut down. A stump looks finished. **God is not finished.**

- The stump of Jesse
- The Spirit resting on him
- The wolf and the lamb

## Peace that is a person

The peace Isaiah promises is not a mood but a King.
`,
  "Sermons/Archive/2019/2019-03-17 The Prodigal's Brother.md": `---
title: "The Prodigal's Brother"
type: "sermon"
status: "preached"
preached: [2019-03-17, 2023-09-10]
scripture: "Luke 15:11-32"
series: "Lost and Found"
church: ""
tags: ["grace", "forgiveness"]
---

## Two lost sons

We usually stop the story when the younger son comes home. Jesus doesn't.

> "Son, you are always with me, and all that is mine is yours." (Luke 15:31)

## The older brother's complaint

He did everything right and still stood outside the party.

## The father goes out to both

The father runs to the younger son and *goes out* to the older one. Grace goes looking for the rule-keeper too.

## Will we come in?

The story ends with a question for us.
`,
  "Sermons/Archive/2019/2019-03-24 Love Is Patient.md": `---
title: "Love Is Patient"
type: "sermon"
status: "preached"
preached: [2019-03-24]
scripture: "1 Corinthians 13:4-7"
series: "Lost and Found"
church: ""
tags: ["love"]
---

Love is patient, love is kind.

## Patience is love over time

Patience is love stretched across the calendar.
`,
};

// Some embedded or private browser windows refuse storage; fall back to memory there.
let memory: Files | undefined;

function load(): Files {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as Files;
  } catch {
    if (memory) return memory;
  }
  if (memory) return memory;
  const files: Files = {};
  for (const [path, text] of Object.entries(SAMPLES)) files[path] = { text, rev: "1" };
  save(files);
  return files;
}

function save(files: Files) {
  memory = files;
  try {
    localStorage.setItem(KEY, JSON.stringify(files));
  } catch {
    /* kept in memory for this visit only */
  }
}

export class DemoStore implements LibraryStore {
  readonly kind = "demo" as const;

  async list(): Promise<FileMeta[]> {
    return Object.entries(load())
      .filter(([path]) => path.toLowerCase().endsWith(".md"))
      .map(([path, f]) => ({ path, rev: f.rev }));
  }

  async read(path: string) {
    const f = load()[path];
    if (!f) throw new Error(`Not found: ${path}`);
    return f;
  }

  async write(path: string, text: string, rev?: string): Promise<WriteResult> {
    const files = load();
    const existing = files[path];
    if (rev && existing && existing.rev !== rev) {
      const copy = path.replace(/\.md$/, " (conflicted copy).md");
      files[copy] = { text, rev: "1" };
      save(files);
      return { path: copy, rev: "1", conflictCopy: copy };
    }
    const next = String(Number(existing?.rev ?? 0) + 1);
    files[path] = { text, rev: next };
    save(files);
    return { path, rev: next };
  }

  async readBytes(path: string): Promise<Uint8Array> {
    const f = load()[path];
    if (!f) throw new Error(`Not found: ${path}`);
    // Binary files are kept base64-encoded, marked by their "b64:" rev.
    if (f.rev.startsWith("b64:")) return Uint8Array.from(atob(f.text), (c) => c.charCodeAt(0));
    return new TextEncoder().encode(f.text);
  }

  async add(path: string, data: string | Uint8Array): Promise<void> {
    const files = load();
    if (files[path]) throw new Error(`Already exists: ${path}`);
    if (typeof data === "string") files[path] = { text: data, rev: "1" };
    else {
      let bin = "";
      for (const b of data) bin += String.fromCharCode(b);
      files[path] = { text: btoa(bin), rev: "b64:1" };
    }
    save(files);
  }

  async move(from: string, to: string): Promise<FileMeta> {
    const files = load();
    const f = files[from];
    if (!f) throw new Error(`Not found: ${from}`);
    let target = to;
    for (let n = 2; files[target]; n++) target = to.replace(/\.md$/, ` (${n}).md`);
    delete files[from];
    files[target] = f;
    save(files);
    return { path: target, rev: f.rev };
  }

  async remove(path: string): Promise<void> {
    const files = load();
    delete files[path];
    save(files);
  }

  static reset() {
    memory = undefined;
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* nothing stored */
    }
  }
}
