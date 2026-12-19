// Keeps the library in Dropbox, in the app's own folder (Dropbox/Apps/<app name>).
// Sign-in uses OAuth with PKCE, so no server and no secret are needed: only the
// public app key of a Dropbox app that Matt creates once.

import type { FileMeta, LibraryStore, WriteResult } from "./types";
import { getPref, setPref } from "../prefs";

const API = "https://api.dropboxapi.com/2";
const CONTENT = "https://content.dropboxapi.com/2";
const AUTH_KEY = "stout-notes:dropbox-auth";
const VERIFIER_KEY = "stout-notes:dropbox-pkce";

interface Auth {
  appKey: string;
  accessToken: string;
  refreshToken: string;
  /** ms since epoch */
  expiresAt: number;
}

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Starts sign-in and returns the Dropbox page to open. Dropbox shows a code
 * there, which the person copies back into the app. This works the same in
 * Safari, in a home-screen app and in an embedded preview, where a redirect
 * back to the app would land in the wrong place.
 */
export async function prepareDropboxSignIn(appKey: string): Promise<string> {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  setPref(VERIFIER_KEY, JSON.stringify({ verifier, appKey }));
  const url = new URL("https://www.dropbox.com/oauth2/authorize");
  url.search = new URLSearchParams({
    client_id: appKey,
    response_type: "code",
    code_challenge: challenge,
    code_challenge_method: "S256",
    token_access_type: "offline",
  }).toString();
  return url.toString();
}

/** Finishes sign-in with the code Dropbox showed. */
export async function finishDropboxSignInWithCode(code: string): Promise<void> {
  const pending = getPref(VERIFIER_KEY);
  if (!pending) throw new Error("Start again: press Open Dropbox first, then paste the new code.");
  const { verifier, appKey } = JSON.parse(pending) as { verifier: string; appKey: string };
  const res = await fetch("https://api.dropboxapi.com/oauth2/token", {
    method: "POST",
    body: new URLSearchParams({ code: code.trim(), grant_type: "authorization_code", code_verifier: verifier, client_id: appKey }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      /invalid_grant|expired/i.test(text)
        ? "That code didn't work (codes expire after a few minutes and work once). Press Open Dropbox again for a new one."
        : `Dropbox refused the sign-in: ${text.slice(0, 200)}`,
    );
  }
  setPref(VERIFIER_KEY, null);
  const t = (await res.json()) as { access_token: string; refresh_token: string; expires_in: number };
  saveAuth({ appKey, accessToken: t.access_token, refreshToken: t.refresh_token, expiresAt: Date.now() + t.expires_in * 1000 });
}

/** Older sign-ins that came back with ?code= in the address: clear it from the address bar. */
export async function finishDropboxSignIn(): Promise<boolean> {
  if (new URLSearchParams(location.search).has("code")) history.replaceState(null, "", location.pathname + location.hash);
  return false;
}

function loadAuth(): Auth | undefined {
  const raw = getPref(AUTH_KEY);
  return raw ? (JSON.parse(raw) as Auth) : undefined;
}

function saveAuth(a: Auth) {
  setPref(AUTH_KEY, JSON.stringify(a));
}

export function isDropboxConnected(): boolean {
  return !!loadAuth();
}

export function disconnectDropbox() {
  setPref(AUTH_KEY, null);
}

/** What another browser needs to use this Dropbox connection: the app key and the long-lived refresh token. */
export function dropboxCredentials(): { appKey: string; refreshToken: string } | undefined {
  const a = loadAuth();
  return a ? { appKey: a.appKey, refreshToken: a.refreshToken } : undefined;
}

/** Signs this browser in with credentials from a password unlock; the first request fetches a fresh access token. */
export function signInWithDropboxCredentials(c: { appKey: string; refreshToken: string }) {
  saveAuth({ appKey: c.appKey, refreshToken: c.refreshToken, accessToken: "", expiresAt: 0 });
}

/** Dropbox-API-Arg is an HTTP header, so non-ASCII characters (curly quotes, accents) must be escaped. */
function headerArg(arg: unknown): string {
  return JSON.stringify(arg).replace(/[\u007f-\uffff]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
}

/** Dropbox paths start with "/"; library paths don't. */
const dbx = (path: string) => "/" + path.replace(/^\/+/, "");
const lib = (path: string) => path.replace(/^\/+/, "");

/** Retries when Dropbox asks us to slow down (HTTP 429), waiting as long as it says. */
async function withRetry(send: () => Promise<Response>): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const res = await send();
    if (res.status !== 429 && res.status !== 503) return res;
    if (attempt >= 5) return res;
    const wait = Number(res.headers.get("Retry-After") ?? 0) * 1000 || 1000 * 2 ** attempt;
    await new Promise((r) => setTimeout(r, wait));
  }
}

export class DropboxStore implements LibraryStore {
  readonly kind = "dropbox" as const;

  private async token(): Promise<string> {
    const auth = loadAuth();
    if (!auth) throw new Error("Dropbox is not connected.");
    if (Date.now() < auth.expiresAt - 60_000) return auth.accessToken;
    const res = await fetch("https://api.dropboxapi.com/oauth2/token", {
      method: "POST",
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: auth.refreshToken, client_id: auth.appKey }),
    });
    if (!res.ok) throw new Error(`Could not refresh the Dropbox sign-in: ${await res.text()}`);
    const t = (await res.json()) as { access_token: string; expires_in: number };
    saveAuth({ ...auth, accessToken: t.access_token, expiresAt: Date.now() + t.expires_in * 1000 });
    return t.access_token;
  }

  private async rpc<T>(endpoint: string, body: unknown): Promise<T> {
    const token = await this.token();
    const res = await withRetry(() =>
      fetch(`${API}/${endpoint}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
    if (!res.ok) throw new DropboxError(res.status, await res.text());
    return (await res.json()) as T;
  }

  async list(): Promise<FileMeta[]> {
    type Entry = { ".tag": string; path_display: string; rev?: string };
    type Page = { entries: Entry[]; cursor: string; has_more: boolean };
    const out: FileMeta[] = [];
    let page = await this.rpc<Page>("files/list_folder", { path: "", recursive: true, limit: 2000 });
    for (;;) {
      for (const e of page.entries) {
        if (e[".tag"] === "file" && /\.md$/i.test(e.path_display) && e.rev) out.push({ path: lib(e.path_display), rev: e.rev });
      }
      if (!page.has_more) break;
      page = await this.rpc<Page>("files/list_folder/continue", { cursor: page.cursor });
    }
    return out;
  }

  async read(path: string) {
    const token = await this.token();
    const res = await withRetry(() =>
      fetch(`${CONTENT}/files/download`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Dropbox-API-Arg": headerArg({ path: dbx(path) }) },
      }),
    );
    if (!res.ok) throw new DropboxError(res.status, await res.text());
    const meta = JSON.parse(res.headers.get("Dropbox-API-Result") ?? "{}") as { rev?: string };
    return { text: await res.text(), rev: meta.rev ?? "" };
  }

  async readBytes(path: string): Promise<Uint8Array> {
    const token = await this.token();
    const res = await withRetry(() =>
      fetch(`${CONTENT}/files/download`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Dropbox-API-Arg": headerArg({ path: dbx(path) }) },
      }),
    );
    if (!res.ok) throw new DropboxError(res.status, await res.text());
    return new Uint8Array(await res.arrayBuffer());
  }

  private async upload(arg: unknown, data: string | Uint8Array): Promise<Response> {
    const token = await this.token();
    const body = typeof data === "string" ? new TextEncoder().encode(data) : data;
    return withRetry(() =>
      fetch(`${CONTENT}/files/upload`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/octet-stream",
          "Dropbox-API-Arg": headerArg(arg),
        },
        body: body as BodyInit,
      }),
    );
  }

  async add(path: string, data: string | Uint8Array): Promise<void> {
    const res = await this.upload({ path: dbx(path), mode: { ".tag": "add" }, autorename: false, mute: true }, data);
    if (!res.ok) throw new DropboxError(res.status, await res.text());
  }

  async write(path: string, text: string, rev?: string): Promise<WriteResult> {
    const upload = (arg: unknown) => this.upload(arg, text);
    const mode = rev ? { ".tag": "update", update: rev } : { ".tag": "add" };
    let res = await upload({ path: dbx(path), mode, autorename: false, mute: true, strict_conflict: !!rev });
    if (res.status === 409 && rev) {
      // Someone (another device) saved a newer version first. Keep both: ours goes to a copy.
      const copy = path.replace(/\.md$/i, " (conflicted copy).md");
      res = await upload({ path: dbx(copy), mode: { ".tag": "add" }, autorename: true, mute: true });
      if (!res.ok) throw new DropboxError(res.status, await res.text());
      const m = (await res.json()) as { path_display: string; rev: string };
      return { path: lib(m.path_display), rev: m.rev, conflictCopy: lib(m.path_display) };
    }
    if (!res.ok) throw new DropboxError(res.status, await res.text());
    const m = (await res.json()) as { path_display: string; rev: string };
    return { path: lib(m.path_display), rev: m.rev };
  }

  async move(from: string, to: string): Promise<FileMeta> {
    const r = await this.rpc<{ metadata: { path_display: string; rev: string } }>("files/move_v2", {
      from_path: dbx(from),
      to_path: dbx(to),
      autorename: true,
    });
    return { path: lib(r.metadata.path_display), rev: r.metadata.rev };
  }

  async remove(path: string): Promise<void> {
    await this.rpc("files/delete_v2", { path: dbx(path) });
  }
}

export class DropboxError extends Error {
  constructor(
    public status: number,
    body: string,
  ) {
    super(`Dropbox error ${status}: ${body.slice(0, 300)}`);
  }
}
