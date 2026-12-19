// File and folder name helpers. Paths are always "/"-separated and relative to
// the library root (the Dropbox folder).

/** Makes a title safe as a file name on Mac, Windows and Dropbox. */
export function safeFileName(name: string, maxLength = 100): string {
  let s = name
    .normalize("NFC")
    .replace(/[\\/:*?"<>|#^[\]\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .replace(/[. ]+$/, "");
  if (s.length > maxLength) s = s.slice(0, maxLength).trim();
  return s || "Untitled";
}

export function dirname(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}

export function basename(path: string, ext = ""): string {
  const b = path.slice(path.lastIndexOf("/") + 1);
  return ext && b.endsWith(ext) ? b.slice(0, -ext.length) : b;
}

/** Relative path from a folder to a file, e.g. ("Sermon log", "Sermons/A.md") -> "../Sermons/A.md". */
export function relativePath(fromDir: string, toFile: string): string {
  const from = fromDir ? fromDir.split("/") : [];
  const to = toFile.split("/");
  let i = 0;
  while (i < from.length && i < to.length - 1 && from[i] === to[i]) i++;
  return [...Array(from.length - i).fill(".."), ...to.slice(i)].join("/");
}

/** A Markdown link target; angle brackets allow spaces in file names. */
export function linkTarget(path: string): string {
  return /[\s()]/.test(path) ? `<${path}>` : path;
}

/** Hands out unique paths: a second "A.md" becomes "A (2).md". */
export class PathAllocator {
  private used = new Set<string>();

  take(path: string): string {
    const dot = path.lastIndexOf(".");
    const hasExt = dot > path.lastIndexOf("/");
    const stem = hasExt ? path.slice(0, dot) : path;
    const ext = hasExt ? path.slice(dot) : "";
    let candidate = path;
    for (let n = 2; this.used.has(candidate.toLowerCase()); n++) candidate = `${stem} (${n})${ext}`;
    this.used.add(candidate.toLowerCase());
    return candidate;
  }
}

const MIME_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/heic": "heic",
  "image/webp": "webp",
  "image/svg+xml": "svg",
  "application/pdf": "pdf",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/wav": "wav",
  "audio/amr": "amr",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "text/plain": "txt",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-powerpoint": "ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
};

export function extensionForMime(mime: string): string {
  return MIME_EXT[mime.toLowerCase()] ?? "bin";
}
