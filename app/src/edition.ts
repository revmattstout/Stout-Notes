// Two builds of the same app come out of this code:
// - Matt's own copy (the website's main address), which offers his password sign-in (vault.json).
// - The blank copy (VITE_EDITION=blank, published under /start/), for anyone else: no password
//   screen, nothing of Matt's, and each person connects their own Dropbox.

/** True in the blank copy that other people use. */
export const BLANK = import.meta.env.VITE_EDITION === "blank";

/** The app's name, as shown on screen. */
export const APP_NAME = "Stout Notes";

/**
 * The Dropbox app that new users sign in through, so they don't have to make their own.
 * An app key is public by design: Dropbox's sign-in (PKCE) needs no secret, and each person
 * still only reaches their own Dropbox's Apps folder.
 */
export const BUILT_IN_DROPBOX_APP_KEY: string = import.meta.env.VITE_DROPBOX_APP_KEY || "qjkr6znleql6dds";

/**
 * Google Drive and OneDrive. Each needs an app registration (a public "client ID") and the
 * sign-in helper in helper/, which adds the secret that Google and Microsoft require for
 * lasting sign-ins. Until all are filled in, those choices simply don't appear.
 */
export const GOOGLE_CLIENT_ID: string = import.meta.env.VITE_GOOGLE_CLIENT_ID || "";
export const MICROSOFT_CLIENT_ID: string = import.meta.env.VITE_MICROSOFT_CLIENT_ID || "";
export const SIGNIN_HELPER_URL: string = import.meta.env.VITE_SIGNIN_HELPER_URL || "";
