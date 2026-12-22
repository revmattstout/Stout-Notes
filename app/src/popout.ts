// The popped-out note: one note kept open beside whatever else is on screen,
// so a quote can be found in one note and copied into another.

import { useEffect, useState } from "preact/hooks";
import { getPref, setPref } from "./prefs";

const KEY = "stout-notes:popout";
/** The popout "path" that shows the sermon log instead of a note. */
export const LOG_POPOUT = "#sermon-log";
const listeners = new Set<() => void>();

/** The path of the popped-out note; "" means the panel is open on its note chooser. */
export function popoutPath(): string | undefined {
  return getPref(KEY) ?? undefined;
}

export function setPopout(path: string | undefined) {
  setPref(KEY, path ?? null);
  for (const l of listeners) l();
}

export function usePopout(): string | undefined {
  const [path, setPath] = useState(popoutPath);
  useEffect(() => {
    const l = () => setPath(popoutPath());
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  return path;
}
