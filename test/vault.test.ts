import { describe, expect, it } from "vitest";
import { isVault, lockVault, passwordProblem, unlockVault } from "../app/src/vault.js";

const secrets = { dropbox: { appKey: "key123", refreshToken: "refresh-abc" }, readwise: "rw-token" };

describe("password sign-in", () => {
  it("locks and unlocks with the right password only", async () => {
    const v = await lockVault(secrets, "four words make a phrase", 1000);
    expect(isVault(v)).toBe(true);
    expect(JSON.stringify(v)).not.toContain("refresh-abc");
    expect(await unlockVault(v, "four words make a phrase")).toEqual(secrets);
    await expect(unlockVault(v, "four words make a phrasf")).rejects.toThrow("isn't right");
  });
  it("asks for a long password", () => {
    expect(passwordProblem("short")).not.toBe("");
    expect(passwordProblem("aaaaaaaaaaaaaaaa")).not.toBe("");
    expect(passwordProblem("pulpit teal gold sunday")).toBe("");
  });
});
