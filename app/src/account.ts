// Accounts for people using the shared copy: an email and a password that open their sermons
// on any browser.
//
// The sermons themselves stay in the person's own Dropbox, Google Drive or OneDrive. What the
// account keeps, in the sign-in helper's storage, is the person's cloud sign-in, locked with their
// password before it leaves the browser. The password itself never leaves the browser either:
// from it the browser makes two keys (PBKDF2-SHA256, 600,000 rounds, salted with the email),
// one that proves who they are to the helper and one that locks and unlocks their sign-in.
// So nobody running the helper, Matt included, can open anyone's sign-in. The cost: a forgotten
// password can't be recovered (the sermons are still safe in the person's cloud service).

import { getPref, setPref, setSessionOnly } from "./prefs";
import { SIGNIN_HELPER_URL } from "./edition";
import { readwiseToken, setReadwiseToken } from "./readwise";
import { dropboxCredentials, signInWithDropboxCredentials } from "./storage/dropbox";
import { cloudCredentials, signInWithCloudCredentials, CREDENTIALS_CHANGED } from "./storage/oauth";
import { connectedKind } from "./storage/connection";

export const MIN_PASSWORD = 10;
const ITERATIONS = 600_000;
const ACCOUNT_KEY = "stout-notes:account";

/** What the account keeps (locked): the cloud sign-in and the Readwise token. */
export interface AccountSecrets {
  dropbox?: { appKey: string; refreshToken: string };
  gdrive?: { refreshToken: string };
  onedrive?: { refreshToken: string };
  readwise?: string;
}

interface Locked {
  iv: string;
  data: string;
}

interface Session {
  email: string;
  /** Proves who the person is to the helper (not the password). */
  auth: string;
  /** Locks and unlocks their sign-in. */
  key: string;
}

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

export const normalEmail = (email: string) => email.trim().toLowerCase();

export function emailProblem(email: string): string {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalEmail(email)) ? "" : "Enter your email address.";
}

export function passwordProblem(password: string): string {
  if (password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters. A short phrase of a few words is easy to remember and hard to guess.`;
  if (new Set(password.toLowerCase()).size < 5) return "Use a less repetitive password.";
  return "";
}

/** The two keys made from the email and password. */
export async function deriveKeys(email: string, password: string, iterations = ITERATIONS): Promise<{ auth: string; key: string }> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password.normalize("NFC")), "PBKDF2", false, ["deriveBits"]);
  const salt = new TextEncoder().encode(`stout-notes account:${normalEmail(email)}`);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, base, 512));
  return { auth: hex(bits.slice(0, 32)), key: b64(bits.slice(32)) };
}

async function aesKey(key: string, use: KeyUsage): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", unb64(key) as BufferSource, "AES-GCM", false, [use]);
}

export async function lock(secrets: AccountSecrets, key: string): Promise<Locked> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(key, "encrypt"), new TextEncoder().encode(JSON.stringify(secrets))));
  return { iv: b64(iv), data: b64(data) };
}

export async function unlock(locked: Locked, key: string): Promise<AccountSecrets> {
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(locked.iv) as BufferSource }, await aesKey(key, "decrypt"), unb64(locked.data) as BufferSource);
  return JSON.parse(new TextDecoder().decode(plain)) as AccountSecrets;
}

async function helper<T>(action: string, body: Record<string, unknown>): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${SIGNIN_HELPER_URL.replace(/\/+$/, "")}/account/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Couldn't reach the sign-in service. Check your internet connection and try again.");
  }
  const out = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(out.error ?? `Something went wrong (${res.status}). Try again.`);
  return out;
}

export function accountsAvailable(): boolean {
  return !!SIGNIN_HELPER_URL;
}

function session(): Session | undefined {
  const raw = getPref(ACCOUNT_KEY);
  return raw ? (JSON.parse(raw) as Session) : undefined;
}

/** The email of the account this browser is signed in to, if any. */
export function accountEmail(): string | undefined {
  return session()?.email;
}

/** This browser's sign-ins, as the account keeps them. */
function currentSecrets(): AccountSecrets {
  const kind = connectedKind();
  const s: AccountSecrets = { readwise: readwiseToken() || undefined };
  if (kind === "dropbox") s.dropbox = dropboxCredentials();
  if (kind === "gdrive") s.gdrive = cloudCredentials("gdrive");
  if (kind === "onedrive") s.onedrive = cloudCredentials("onedrive");
  return s;
}

export async function signUp(email: string, password: string, shared: boolean): Promise<void> {
  const e = normalEmail(email);
  const { auth, key } = await deriveKeys(e, password);
  await helper("signup", { email: e, auth, vault: await lock(currentSecrets(), key) });
  setSessionOnly(shared);
  setPref(ACCOUNT_KEY, JSON.stringify({ email: e, auth, key }));
}

/** Signs in and puts the account's cloud sign-in on this browser. */
export async function signIn(email: string, password: string, shared: boolean): Promise<void> {
  const e = normalEmail(email);
  const { auth, key } = await deriveKeys(e, password);
  const { vault } = await helper<{ vault: Locked }>("login", { email: e, auth });
  const secrets = await unlock(vault, key);
  setSessionOnly(shared);
  setPref(ACCOUNT_KEY, JSON.stringify({ email: e, auth, key }));
  if (secrets.dropbox) signInWithDropboxCredentials(secrets.dropbox);
  else if (secrets.gdrive) signInWithCloudCredentials("gdrive", secrets.gdrive);
  else if (secrets.onedrive) signInWithCloudCredentials("onedrive", secrets.onedrive);
  if (secrets.readwise) setReadwiseToken(secrets.readwise);
}

/** Saves this browser's current sign-ins to the account (after connecting a service, say). */
export async function saveToAccount(): Promise<void> {
  const s = session();
  if (!s) return;
  await helper("save", { email: s.email, auth: s.auth, vault: await lock(currentSecrets(), s.key) });
}

export async function changePassword(oldPassword: string, newPassword: string): Promise<void> {
  const s = session();
  if (!s) throw new Error("Sign in first.");
  const old = await deriveKeys(s.email, oldPassword);
  if (old.auth !== s.auth) throw new Error("Your current password isn't right.");
  const next = await deriveKeys(s.email, newPassword);
  await helper("password", { email: s.email, auth: s.auth, newAuth: next.auth, vault: await lock(currentSecrets(), next.key) });
  setPref(ACCOUNT_KEY, JSON.stringify({ email: s.email, auth: next.auth, key: next.key }));
}

/** Keeps the account's copy of the sign-in current when the service swaps in a new one. */
export function keepAccountCurrent(): () => void {
  const onChange = () => void saveToAccount().catch(() => undefined);
  addEventListener(CREDENTIALS_CHANGED, onChange);
  return () => removeEventListener(CREDENTIALS_CHANGED, onChange);
}
