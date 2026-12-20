import { describe, expect, it } from "vitest";
import { deriveKeys, lock, unlock, passwordProblem } from "../app/src/account.js";
// @ts-expect-error plain JavaScript worker, no types
import worker from "../helper/worker.js";

describe("account keys", () => {
  it("makes the same keys from the same email and password, whatever the email's case", async () => {
    const a = await deriveKeys("Pastor@Example.com", "grace upon grace", 1000);
    const b = await deriveKeys(" pastor@example.com", "grace upon grace", 1000);
    expect(a).toEqual(b);
    expect(a.auth).toMatch(/^[0-9a-f]{64}$/);
    expect(a.auth).not.toEqual((await deriveKeys("pastor@example.com", "grace upon grace!", 1000)).auth);
  });

  it("locks and unlocks the sign-in, and only with the right key", async () => {
    const { key } = await deriveKeys("a@b.co", "correct horse battery", 1000);
    const other = (await deriveKeys("a@b.co", "wrong horse battery", 1000)).key;
    const locked = await lock({ gdrive: { refreshToken: "r1" } }, key);
    expect(await unlock(locked, key)).toEqual({ gdrive: { refreshToken: "r1" } });
    await expect(unlock(locked, other)).rejects.toThrow();
  });

  it("asks for a longer password", () => {
    expect(passwordProblem("short")).not.toBe("");
    expect(passwordProblem("a quiet walk home")).toBe("");
  });
});

describe("helper accounts", () => {
  const kv = new Map<string, string>();
  const env = { ACCOUNTS: { get: async (k: string) => kv.get(k) ?? null, put: async (k: string, v: string) => void kv.set(k, v), delete: async (k: string) => void kv.delete(k) } };
  const call = async (action: string, body: unknown, origin = "https://stoutnotes.biz") => {
    const res: Response = await worker.fetch(new Request(`https://h.example/account/${action}`, { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify(body) }), env);
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  const A = "a".repeat(64);
  const B = "b".repeat(64);
  const vault = { iv: "x", data: "y" };

  it("signs up once, signs in with the right key only, changes password", async () => {
    expect((await call("signup", { email: "Me@x.org", auth: A, vault })).status).toBe(200);
    expect((await call("signup", { email: "me@x.org", auth: B, vault })).status).toBe(409);
    expect((await call("login", { email: "me@x.org", auth: B })).status).toBe(401);
    expect((await call("login", { email: "me@x.org", auth: A })).body).toEqual({ vault });
    expect((await call("password", { email: "me@x.org", auth: A, newAuth: B, vault: { iv: "2", data: "z" } })).status).toBe(200);
    expect((await call("login", { email: "me@x.org", auth: A })).status).toBe(401);
    expect((await call("login", { email: "me@x.org", auth: B })).body).toEqual({ vault: { iv: "2", data: "z" } });
    expect([...kv.values()].join()).not.toContain(A);
  });

  it("stops guessing after ten wrong passwords", async () => {
    await call("signup", { email: "g@x.org", auth: A, vault });
    for (let i = 0; i < 10; i++) await call("login", { email: "g@x.org", auth: B });
    expect((await call("login", { email: "g@x.org", auth: A })).status).toBe(429);
  });

  it("refuses other websites", async () => {
    expect((await call("login", { email: "me@x.org", auth: B }, "https://evil.example")).status).toBe(403);
  });
});
