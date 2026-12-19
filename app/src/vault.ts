// Password sign-in: the Dropbox and Readwise sign-ins, locked with a password and published
// with the app as vault.json, so any browser can open the library with the password alone.
// The lock is AES-256-GCM with a key stretched from the password by PBKDF2-SHA256 (600,000 rounds),
// all done by the browser's own Web Crypto. Anyone can download the locked file, so its safety
// rests on the password: hence the long minimum.

export interface VaultSecrets {
  dropbox: { appKey: string; refreshToken: string };
  readwise?: string;
}

export interface Vault {
  v: 1;
  kdf: "PBKDF2-SHA256";
  iterations: number;
  salt: string;
  iv: string;
  data: string;
  created: string;
}

export const VAULT_FILE = "Password sign-in.json";
const ITERATIONS = 600_000;
export const MIN_PASSWORD = 14;

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function keyFrom(password: string, salt: Uint8Array, iterations: number, use: KeyUsage): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password.normalize("NFC")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations }, base, { name: "AES-GCM", length: 256 }, false, [use]);
}

/** Why a password is too weak to protect a file anyone can download, or "" if it will do. */
export function passwordProblem(password: string): string {
  if (password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters. A short phrase of four or more words is easy to remember and hard to guess.`;
  if (new Set(password.toLowerCase()).size < 6) return "Use a less repetitive password.";
  return "";
}

export async function lockVault(secrets: VaultSecrets, password: string, iterations = ITERATIONS): Promise<Vault> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFrom(password, salt, iterations, "encrypt");
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(secrets))));
  return { v: 1, kdf: "PBKDF2-SHA256", iterations, salt: b64(salt), iv: b64(iv), data: b64(data), created: new Date().toISOString() };
}

export async function unlockVault(vault: Vault, password: string): Promise<VaultSecrets> {
  const key = await keyFrom(password, unb64(vault.salt), vault.iterations, "decrypt");
  let plain: ArrayBuffer;
  try {
    plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(vault.iv) as BufferSource }, key, unb64(vault.data) as BufferSource);
  } catch {
    throw new Error("That password isn't right.");
  }
  return JSON.parse(new TextDecoder().decode(plain)) as VaultSecrets;
}

export function isVault(v: unknown): v is Vault {
  const o = v as Partial<Vault> | null;
  return !!o && o.v === 1 && typeof o.salt === "string" && typeof o.iv === "string" && typeof o.data === "string" && typeof o.iterations === "number";
}

/** The locked sign-in published with the app, if there is one. */
export async function fetchVault(): Promise<Vault | undefined> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}vault.json`, { cache: "no-store" });
    if (!res.ok) return undefined;
    const v: unknown = await res.json();
    return isVault(v) ? v : undefined;
  } catch {
    return undefined;
  }
}
