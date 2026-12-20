// Stout Notes sign-in helper: a Cloudflare Worker.
//
// Google and Microsoft only give a website a lasting sign-in when a "client secret" goes along
// with the request, and a secret can't be kept in a public web page. This tiny service holds the
// two secrets and adds them to sign-in requests from the app. It never sees anyone's files, and
// it keeps nothing: each request is passed straight on to Google or Microsoft.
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
