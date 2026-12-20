// Sign-in for Google Drive and Microsoft OneDrive.
//
// Both use OAuth with PKCE. The person opens the service's sign-in page in a new tab, presses
// Allow, and lands on signed-in.html, which hands the code back to the app (automatically when
// it can, otherwise by showing it for copy and paste, as Dropbox does). That works the same in
// Safari, in a home-screen app and on a Mac.
//
// Unlike Dropbox, Google and Microsoft only give a website long-lived sign-ins through a server
// that holds a secret, so the code is swapped for tokens by the small sign-in helper in helper/
// (a Cloudflare Worker). It never sees any files: it only adds the secret to sign-in requests.

import { getPref, setPref } from "../prefs";
import { GOOGLE_CLIENT_ID, MICROSOFT_CLIENT_ID, SIGNIN_HELPER_URL } from "../edition";

export type CloudKind = "gdrive" | "onedrive";

export interface OAuthProvider {
  kind: CloudKind;
  /** The helper's path for this service. */
  helperPath: "google" | "microsoft";
  label: string;
  clientId: string;
  authorizeUrl: string;
  scope: string;
  extra: Record<string, string>;
}

export const PROVIDERS: Record<CloudKind, OAuthProvider> = {
  gdrive: {
    kind: "gdrive",
    helperPath: "google",
    label: "Google Drive",
    clientId: GOOGLE_CLIENT_ID,
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    // Only the files and folders this app creates: it can't see anything else in the Drive.
    scope: "https://www.googleapis.com/auth/drive.file",
    extra: { access_type: "offline", prompt: "consent" },
  },
  onedrive: {
    kind: "onedrive",
    helperPath: "microsoft",
    label: "OneDrive",
    clientId: MICROSOFT_CLIENT_ID,
    authorizeUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    // Only the app's own folder, OneDrive/Apps/<app name>.
    scope: "Files.ReadWrite.AppFolder offline_access",
    extra: { prompt: "select_account" },
  },
};

/** Whether this service can be offered: it needs its app registration and the sign-in helper. */
export function isAvailable(p: OAuthProvider): boolean {
  return !!p.clientId && !!SIGNIN_HELPER_URL;
}

interface Auth {
  accessToken: string;
  refreshToken: string;
  /** ms since epoch */
  expiresAt: number;
}

const authKey = (k: CloudKind) => `stout-notes:${k}-auth`;
const PENDING_KEY = "stout-notes:oauth-pending";
/** Where signed-in.html leaves the code for the app, when both share the browser's storage. */
export const HANDOFF_KEY = "stout-notes:oauth-code";

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The page the service sends the person back to, next to the app's own page. */
export function redirectUri(): string {
  return new URL("signed-in.html", location.origin + location.pathname).toString();
}

/** Starts sign-in and returns the service's page to open. */
export async function prepareSignIn(p: OAuthProvider): Promise<string> {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const state = b64url(crypto.getRandomValues(new Uint8Array(12)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  setPref(PENDING_KEY, JSON.stringify({ kind: p.kind, verifier, state, redirect: redirectUri() }));
  const url = new URL(p.authorizeUrl);
  url.search = new URLSearchParams({
    client_id: p.clientId,
    response_type: "code",
    redirect_uri: redirectUri(),
    scope: p.scope,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    ...p.extra,
  }).toString();
  return url.toString();
}

/** The state of the sign-in waiting for its code, so a code handed over by signed-in.html can be checked. */
export function pendingState(): string | undefined {
  const raw = getPref(PENDING_KEY);
  return raw ? (JSON.parse(raw) as { state: string }).state : undefined;
}

async function callHelper(p: OAuthProvider, action: "token" | "refresh", fields: Record<string, string>) {
  const res = await fetch(`${SIGNIN_HELPER_URL.replace(/\/+$/, "")}/${p.helperPath}/${action}`, {
    method: "POST",
    body: new URLSearchParams(fields),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(text);
  return JSON.parse(text) as { access_token: string; refresh_token?: string; expires_in: number };
}

/** Finishes sign-in with the code from signed-in.html (pasted, or handed over automatically). */
export async function finishSignIn(p: OAuthProvider, code: string): Promise<void> {
  const raw = getPref(PENDING_KEY);
  if (!raw) throw new Error(`Start again: press Open ${p.label} first, then paste the new code.`);
  const pending = JSON.parse(raw) as { kind: CloudKind; verifier: string; redirect: string };
  if (pending.kind !== p.kind) throw new Error(`Start again: press Open ${p.label}, then paste the new code.`);
  let t;
  try {
    t = await callHelper(p, "token", { code: code.trim(), code_verifier: pending.verifier, redirect_uri: pending.redirect });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(
      /invalid_grant|expired|AADSTS70008|AADSTS54005/i.test(msg)
        ? `That code didn't work (codes expire after a few minutes and work once). Press Open ${p.label} again for a new one.`
        : `${p.label} refused the sign-in: ${msg.slice(0, 200)}`,
    );
  }
  if (!t.refresh_token) throw new Error(`${p.label} didn't allow a lasting sign-in. Press Open ${p.label} and try again.`);
  setPref(PENDING_KEY, null);
  saveAuth(p.kind, { accessToken: t.access_token, refreshToken: t.refresh_token, expiresAt: Date.now() + t.expires_in * 1000 });
}

function loadAuth(k: CloudKind): Auth | undefined {
  const raw = getPref(authKey(k));
  return raw ? (JSON.parse(raw) as Auth) : undefined;
}

function saveAuth(k: CloudKind, a: Auth) {
  const before = loadAuth(k)?.refreshToken;
  setPref(authKey(k), JSON.stringify(a));
  // Microsoft swaps in a new refresh token now and then: let the account keep its copy current.
  if (before !== a.refreshToken) dispatchEvent(new Event(CREDENTIALS_CHANGED));
}

/** Fired when a lasting sign-in changes, so an account can save the new one. */
export const CREDENTIALS_CHANGED = "stout-notes:credentials-changed";

/** What another browser needs to use this connection: the long-lived refresh token. */
export function cloudCredentials(k: CloudKind): { refreshToken: string } | undefined {
  const a = loadAuth(k);
  return a ? { refreshToken: a.refreshToken } : undefined;
}

/** Signs this browser in with a refresh token from an account; the first request fetches an access token. */
export function signInWithCloudCredentials(k: CloudKind, c: { refreshToken: string }) {
  setPref(authKey(k), JSON.stringify({ accessToken: "", refreshToken: c.refreshToken, expiresAt: 0 }));
}

export function isConnected(k: CloudKind): boolean {
  return !!loadAuth(k);
}

export function disconnect(k: CloudKind) {
  setPref(authKey(k), null);
}

/** A current access token, refreshed through the helper when it has run out. */
export async function accessToken(p: OAuthProvider): Promise<string> {
  const auth = loadAuth(p.kind);
  if (!auth) throw new Error(`${p.label} is not connected.`);
  if (Date.now() < auth.expiresAt - 60_000) return auth.accessToken;
  let t;
  try {
    t = await callHelper(p, "refresh", { refresh_token: auth.refreshToken });
  } catch (e) {
    throw new Error(`Could not renew the ${p.label} sign-in: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`);
  }
  // Microsoft hands out a new refresh token each time; Google keeps the old one.
  saveAuth(p.kind, { accessToken: t.access_token, refreshToken: t.refresh_token || auth.refreshToken, expiresAt: Date.now() + t.expires_in * 1000 });
  return t.access_token;
}
