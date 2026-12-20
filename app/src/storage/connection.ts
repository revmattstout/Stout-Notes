// Which cloud service this browser keeps the library in: Dropbox, Google Drive or OneDrive.
// A browser is connected to at most one; with none, the app shows the sample library.

import type { LibraryStore } from "./types";
import { DemoStore } from "./demo";
import { DropboxStore, disconnectDropbox, isDropboxConnected } from "./dropbox";
import { GoogleDriveStore } from "./gdrive";
import { OneDriveStore } from "./onedrive";
import { disconnect, isConnected } from "./oauth";
import { APP_NAME } from "../edition";

export type StoreKind = LibraryStore["kind"];

export function connectedKind(): StoreKind {
  if (isDropboxConnected()) return "dropbox";
  if (isConnected("gdrive")) return "gdrive";
  if (isConnected("onedrive")) return "onedrive";
  return "demo";
}

export function makeStore(kind: StoreKind): LibraryStore {
  switch (kind) {
    case "dropbox":
      return new DropboxStore();
    case "gdrive":
      return new GoogleDriveStore();
    case "onedrive":
      return new OneDriveStore();
    default:
      return new DemoStore();
  }
}

export function disconnectAll() {
  disconnectDropbox();
  disconnect("gdrive");
  disconnect("onedrive");
}

/** "Dropbox", "Google Drive", "OneDrive", or "this browser" for the sample library. */
export function serviceName(kind: StoreKind): string {
  return kind === "dropbox" ? "Dropbox" : kind === "gdrive" ? "Google Drive" : kind === "onedrive" ? "OneDrive" : "this browser";
}

/** Where the files are, in the person's own words for that service. */
export function whereFiles(kind: StoreKind): string {
  switch (kind) {
    case "dropbox":
      return `the Dropbox folder Apps / ${APP_NAME}`;
    case "gdrive":
      return `the folder “${APP_NAME}” in your Google Drive`;
    case "onedrive":
      return `the OneDrive folder Apps / ${APP_NAME}`;
    default:
      return "this browser only";
  }
}

/** Where deleted files can be restored from. */
export function trashName(kind: StoreKind): string {
  return kind === "dropbox" ? "Deleted files on dropbox.com" : kind === "gdrive" ? "Trash in Google Drive" : kind === "onedrive" ? "the Recycle bin in OneDrive" : "nowhere (sample library)";
}
