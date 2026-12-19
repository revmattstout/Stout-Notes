// Preferences and sign-ins kept in the browser, never throwing (some private or embedded
// browser windows refuse storage). On a public computer the app runs "session only": everything
// goes to sessionStorage instead, so closing the window forgets it.

const SESSION_FLAG = "stout-notes:session-only";

export function isSessionOnly(): boolean {
  try {
    return sessionStorage.getItem(SESSION_FLAG) === "1";
  } catch {
    return false;
  }
}

/** Switches where preferences are kept. Turning session-only on leaves nothing in localStorage. */
export function setSessionOnly(on: boolean) {
  try {
    if (on) sessionStorage.setItem(SESSION_FLAG, "1");
    else sessionStorage.removeItem(SESSION_FLAG);
  } catch {
    /* not kept */
  }
}

function store(): Storage | undefined {
  try {
    return isSessionOnly() ? sessionStorage : localStorage;
  } catch {
    return undefined;
  }
}

export function getPref(key: string): string | null {
  try {
    return store()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function setPref(key: string, value: string | null) {
  try {
    if (value === null) store()?.removeItem(key);
    else store()?.setItem(key, value);
  } catch {
    /* preference not kept */
  }
}

/** Forgets every Stout Notes setting and sign-in in this browser, in both kinds of storage. */
export function forgetEverything() {
  for (const s of [safe(() => localStorage), safe(() => sessionStorage)]) {
    if (!s) continue;
    for (const k of Object.keys(s)) if (k.startsWith("stout-notes")) s.removeItem(k);
  }
}

function safe<T>(f: () => T): T | undefined {
  try {
    return f();
  } catch {
    return undefined;
  }
}
