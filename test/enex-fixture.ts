// Builds small ENEX exports shaped like real Evernote ones, for tests.
import SparkMD5 from "spark-md5";

export interface FixtureNote {
  title: string;
  html: string;
  created?: string;
  tags?: string[];
  resources?: { mime: string; fileName?: string; bytes: Uint8Array }[];
}

export function md5(bytes: Uint8Array): string {
  return SparkMD5.ArrayBuffer.hash(bytes.slice().buffer as ArrayBuffer);
}

function b64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function enex(notes: FixtureNote[]): string {
  const body = notes
    .map((n) => {
      const content = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!DOCTYPE en-note SYSTEM "http://xml.evernote.com/pub/enml2.dtd">
<en-note>${n.html}</en-note>`;
      const res = (n.resources ?? [])
        .map(
          (r) => `<resource><data encoding="base64">
${b64(r.bytes)}
</data><mime>${r.mime}</mime><resource-attributes>${r.fileName ? `<file-name>${esc(r.fileName)}</file-name>` : ""}</resource-attributes></resource>`,
        )
        .join("");
      return `<note><title>${esc(n.title)}</title><created>${n.created ?? "20200101T120000Z"}</created><updated>${n.created ?? "20200101T120000Z"}</updated>${(n.tags ?? []).map((t) => `<tag>${esc(t)}</tag>`).join("")}<note-attributes><author>Matt</author></note-attributes><content><![CDATA[${content}]]></content>${res}</note>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE en-export SYSTEM "http://xml.evernote.com/pub/evernote-export4.dtd">
<en-export export-date="20261219T000000Z" application="Evernote" version="10.0">
${body}
</en-export>`;
}
