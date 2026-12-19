# Stout Notes

A sermon library to replace Evernote. Every sermon is a plain Markdown file in
Dropbox, so the files stay readable in any editor even without this app. The app
is a website you add to the home screen of a Mac, iPhone or iPad.

## What it does

- **Library:** current series, then the archive by year, by book of the Bible or
  by series, with search across titles, passages, series, tags and text.
- **Editor:** word-processor style (bold, headings, lists, checklists, quotes),
  saved automatically. Each sermon carries its scripture passage, series,
  church, tags and the dates it was preached.
- **Pulpit mode (iPad):** the sermon as screen-sized pages you turn by swiping,
  tapping the right or left edge, or a Bluetooth page-turner. Large adjustable
  text, the screen stays on, and a divider line in the editor starts a new page.
- **Sermon log:** every Sunday of the year and what was preached, built from the
  preached dates. The old Evernote log notes are kept alongside.
- **Evernote import:** in the app (Settings → Import from Evernote) or from the
  command line.

## How the files are laid out

```
Sermons/
  Current series/2026-12-06 Advent 2 Peace.md
  Archive/2019/2019-03-17 The Prodigal's Brother.md
  Archive/2019/attachments/2019-03-17 The Prodigal's Brother/slide.png
Sermon log/2019.md            (the Evernote log note, links updated)
Notes/<notebook>/...           (any other notebooks)
Import report.md               (what to check by hand after importing)
```

Each sermon starts with a small block of facts:

```markdown
---
title: "The Prodigal's Brother"
type: "sermon"
status: "preached"
preached: [2019-03-17, 2023-09-10]
scripture: "Luke 15:11-32"
series: "Lost and Found"
church: ""
tags: ["grace", "forgiveness"]
---
```

## One-time Dropbox setup

1. Go to <https://www.dropbox.com/developers/apps> and choose **Create app**.
2. Pick **Scoped access** and **App folder**, and name it `Stout Notes`.
3. On the **Permissions** tab, tick `files.metadata.read`, `files.content.read`
   and `files.content.write`, then **Submit**.
4. On the **Settings** tab, copy the **App key**.
5. In the app, open Settings, paste the app key, press **Open Dropbox**, press
   **Allow**, then copy the code Dropbox shows back into the app and press
   **Finish connecting**. Do this once on each device.

The sermons then live in `Dropbox/Apps/Stout Notes`.

## Publishing the app

The workflow in `.github/workflows/deploy.yml` tests the code and publishes the
app to GitHub Pages on every push to `main`. Turn it on once under the repository's
**Settings → Pages → Source: GitHub Actions**. Optionally, save the Dropbox app
key as a repository variable named `DROPBOX_APP_KEY` so it is filled in already.

## Development

```sh
npm install
npm test             # importer tests
npm run typecheck
npm run dev          # the app at http://localhost:5173
npm run build:app    # static site in dist-app/
```

Command-line import (writes into an empty folder):

```sh
npm run import -- --current "Current Series.enex" --archive "Sermon Archive.enex" \
  --log "Sermon Log.enex" --out ./import-output
```

`src/` holds the importer and the shared file-format code; `app/` is the web app.
