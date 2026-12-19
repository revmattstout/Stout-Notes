// Converts ENML (the XHTML that Evernote stores note bodies in) to Markdown.

import TurndownService from "turndown";

/** Placeholder scheme for attachments; the importer swaps these for real paths. */
export const MEDIA_SCHEME = "stout-media:";

const TODO_DONE = "STOUTTODODONE";
const TODO_OPEN = "STOUTTODOOPEN";

function makeTurndown(): TurndownService {
  const td = new TurndownService({
    headingStyle: "atx",
    bulletListMarker: "-",
    codeBlockStyle: "fenced",
    emDelimiter: "*",
    hr: "---",
  });
  // Evernote wraps nearly every line in <div>; treat each as its own paragraph line.
  td.addRule("div", {
    filter: "div",
    replacement: (content) => (content.trim() ? `\n\n${content}\n\n` : "\n"),
  });
  td.addRule("strike", {
    filter: ["del", "s", "strike"] as TurndownService.Filter,
    replacement: (content) => `~~${content}~~`,
  });
  td.addRule("underline", {
    // Markdown has no underline; keep the words, drop the styling.
    filter: ["u"],
    replacement: (content) => content,
  });
  td.addRule("font", {
    filter: ["font"] as unknown as TurndownService.Filter,
    replacement: (content) => content,
  });
  // Evernote uses <br/> inside divs; a blank div line is a paragraph break.
  td.keep([]);
  return td;
}

const turndown = makeTurndown();

/** Prepares ENML so an HTML parser reads it safely, then converts it. */
export function enmlToMarkdown(enml: string): string {
  let html = enml
    .replace(/<\?xml[^>]*\?>/gi, "")
    .replace(/<!DOCTYPE[^>]*>/gi, "")
    .replace(/<en-note\b[^>]*>/gi, "<div>")
    .replace(/<\/en-note>/gi, "</div>");

  // Attachments: <en-media hash="..." type="..."/> (sometimes with a closing tag).
  html = html.replace(
    /<en-media\b([^>]*?)\/?>(?:\s*<\/en-media>)?/gi,
    (_m, attrs: string) => {
      const hash = /\bhash="([0-9a-f]+)"/i.exec(attrs)?.[1] ?? "";
      return `<img src="${MEDIA_SCHEME}${hash.toLowerCase()}" alt="">`;
    },
  );

  // Checkboxes.
  html = html.replace(/<en-todo\b([^>]*?)\/?>(?:\s*<\/en-todo>)?/gi, (_m, attrs: string) =>
    /\bchecked="true"/i.test(attrs) ? `${TODO_DONE} ` : `${TODO_OPEN} `,
  );

  // Encrypted text cannot be read without the passphrase.
  html = html.replace(
    /<en-crypt\b[^>]*>[\s\S]*?<\/en-crypt>/gi,
    "<em>[Encrypted text in Evernote was not imported]</em>",
  );

  let md = turndown.turndown(html);
  md = md
    .replace(new RegExp(`${TODO_DONE}\\s*`, "g"), "[x] ")
    .replace(new RegExp(`${TODO_OPEN}\\s*`, "g"), "[ ] ")
    // Turn "[ ] item" lines inside lists into task items: "- [ ] item".
    .replace(/^(\s*)\[( |x)\] /gm, "$1- [$2] ")
    .replace(/^(\s*-\s+)- \[( |x)\] /gm, "$1[$2] ")
    // Turndown pads list markers ("-   item"); use the usual single space.
    .replace(/^(\s*)([-*]|\d+\.)\s{2,}(?=\S)/gm, "$1$2 ")
    // Checklist lines from consecutive Evernote divs belong in one list.
    .replace(/^(\s*- \[[ x]\] .*)\n\n(?=\s*- \[[ x]\] )/gm, "$1\n")
    // Collapse the runs of blank lines that nested divs produce.
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]+$/gm, "")
    .trim();
  return md + "\n";
}
