// Stout Notes sign-in helper: a Cloudflare Worker.
//
// Google and Microsoft only give a website a lasting sign-in when a "client secret" goes along
// with the request, and a secret can't be kept in a public web page. This tiny service holds the
// two secrets and adds them to sign-in requests from the app. It never sees anyone's files, and
// it keeps nothing: each request is passed straight on to Google or Microsoft.
//
// It also keeps accounts for the shared copy of the app (see app/src/account.ts): for each
// email, a fingerprint of the person's sign-in key and their cloud sign-in, locked in their
// browser with a key made from their password. The helper can't unlock it, and never sees a
// password. Accounts live in a Workers KV namespace bound as ACCOUNTS.
//
// Settings (in Cloudflare: Worker → Settings → Variables and Secrets):
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET
//   ALLOWED_ORIGINS  (optional) comma-separated, default https://stoutnotes.biz

const SERVICES = {
  google: {
    tokenUrl: "https://oauth2.googleapis.com/token",
    id: (env) => env.GOOGLE_CLIENT_ID,
    secret: (env) => env.GOOGLE_CLIENT_SECRET,
  },
  microsoft: {
    tokenUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    id: (env) => env.MICROSOFT_CLIENT_ID,
    secret: (env) => env.MICROSOFT_CLIENT_SECRET,
    scope: "Files.ReadWrite.AppFolder offline_access",
  },
};

export default {
  async fetch(request, env) {
    const allowed = (env.ALLOWED_ORIGINS || "https://stoutnotes.biz").split(",").map((s) => s.trim());
    const origin = request.headers.get("Origin") || "";
    if (!allowed.includes(origin)) return new Response("Not allowed", { status: 403 });
    const cors = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", Vary: "Origin" };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "POST") return new Response("Use POST", { status: 405, headers: cors });

    const [, name, action] = new URL(request.url).pathname.split("/");
    if (name === "account") return account(action, request, env, cors);
    const service = SERVICES[name];
    if (!service || (action !== "token" && action !== "refresh")) return new Response("Not found", { status: 404, headers: cors });

    const form = new URLSearchParams(await request.text());
    const body = new URLSearchParams({ client_id: service.id(env), client_secret: service.secret(env) });
    if (service.scope) body.set("scope", service.scope);
    if (action === "token") {
      const redirect = form.get("redirect_uri") || "";
      // Only codes meant for the app's own sign-in page.
      if (!allowed.some((o) => redirect.startsWith(o + "/"))) return new Response("Bad redirect", { status: 400, headers: cors });
      body.set("grant_type", "authorization_code");
      body.set("code", form.get("code") || "");
      body.set("code_verifier", form.get("code_verifier") || "");
      body.set("redirect_uri", redirect);
    } else {
      body.set("grant_type", "refresh_token");
      body.set("refresh_token", form.get("refresh_token") || "");
    }

    const res = await fetch(service.tokenUrl, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
    return new Response(await res.text(), { status: res.status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
  },
};

// ------------------------------------------------------------------ accounts

const MAX_FAILS = 10; // wrong passwords allowed per email per 15 minutes

async function sha256(text) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function reply(body, status, cors) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

const isVault = (v) => v && typeof v.iv === "string" && typeof v.data === "string" && v.data.length < 20000;
const isAuth = (a) => typeof a === "string" && /^[0-9a-f]{64}$/.test(a);

/** Constant-time comparison, so timing doesn't leak how much of a key matched. */
function same(a, b) {
  if (a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

async function account(action, request, env, cors) {
  if (!env.ACCOUNTS) return reply({ error: "Accounts aren't set up yet." }, 503, cors);
  let body;
  try {
    body = await request.json();
  } catch {
    return reply({ error: "Bad request" }, 400, cors);
  }
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !isAuth(body.auth)) return reply({ error: "Bad request" }, 400, cors);
  const id = await sha256(email);
  const key = `acct:${id}`;
  const failKey = `fail:${id}`;
  const authHash = await sha256(body.auth);

  if (action === "signup") {
    if (!isVault(body.vault)) return reply({ error: "Bad request" }, 400, cors);
    if (await env.ACCOUNTS.get(key)) return reply({ error: "There's already an account with that email. Sign in instead." }, 409, cors);
    const now = new Date().toISOString();
    await env.ACCOUNTS.put(key, JSON.stringify({ authHash, vault: body.vault, created: now, updated: now }));
    return reply({ ok: true }, 200, cors);
  }

  // Everything else needs the right password.
  const fails = Number((await env.ACCOUNTS.get(failKey)) || 0);
  if (fails >= MAX_FAILS) return reply({ error: "Too many wrong passwords. Wait 15 minutes and try again." }, 429, cors);
  const raw = await env.ACCOUNTS.get(key);
  const acct = raw ? JSON.parse(raw) : undefined;
  if (!acct || !same(acct.authHash, authHash)) {
    await env.ACCOUNTS.put(failKey, String(fails + 1), { expirationTtl: 900 });
    return reply({ error: "That email and password don't match an account." }, 401, cors);
  }

  if (action === "login") return reply({ vault: acct.vault }, 200, cors);
  if (action === "save" || action === "password") {
    if (!isVault(body.vault)) return reply({ error: "Bad request" }, 400, cors);
    if (action === "password") {
      if (!isAuth(body.newAuth)) return reply({ error: "Bad request" }, 400, cors);
      acct.authHash = await sha256(body.newAuth);
    }
    acct.vault = body.vault;
    acct.updated = new Date().toISOString();
    await env.ACCOUNTS.put(key, JSON.stringify(acct));
    return reply({ ok: true }, 200, cors);
  }
  if (action === "delete") {
    await env.ACCOUNTS.delete(key);
    return reply({ ok: true }, 200, cors);
  }
  return reply({ error: "Not found" }, 404, cors);
}
