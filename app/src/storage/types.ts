// Where the library's files live. The app only ever sees paths relative to the
// library root, e.g. "Sermons/Archive/2019/2019-03-17 Title.md".

export interface FileMeta {
  path: string;
  /** Changes whenever the file changes; used to skip re-downloading. */
  rev: string;
}

export interface WriteResult {
  rev: string;
  /** Set when someone else changed the file first; our text went to this path instead. */
  conflictCopy?: string;
  path: string;
}

export interface LibraryStore {
  readonly kind: "demo" | "dropbox" | "gdrive" | "onedrive";
  /** Every Markdown file in the library. */
  list(): Promise<FileMeta[]>;
  read(path: string): Promise<{ text: string; rev: string }>;
  /** Reads any file (a PDF or image attachment) as bytes. */
  readBytes(path: string): Promise<Uint8Array>;
  /** Writes text. With a rev, refuses to overwrite a newer version and saves a copy instead. */
  write(path: string, text: string, rev?: string): Promise<WriteResult>;
  /** Adds a new file (text or binary, e.g. an attachment). Fails if the path is taken. */
  add(path: string, data: string | Uint8Array): Promise<void>;
  move(from: string, to: string): Promise<FileMeta>;
  /** Deletes a file. In Dropbox it goes to Deleted files, where it can be restored. */
  remove(path: string): Promise<void>;
}
