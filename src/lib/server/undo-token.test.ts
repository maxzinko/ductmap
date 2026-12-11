import { describe, expect, it } from "vitest";
import { decrypt, encrypt } from "./secrets";
import { openUndo, sealUndo } from "./undo-token";

const SECRET = "a-test-secret-that-is-long-enough-1234";
const BOARD = "8a4b0f2e-0000-4000-8000-000000000001";
const OTHER = "8a4b0f2e-0000-4000-8000-000000000002";

describe("undo tokens", () => {
  it("gives back what was sealed, for the same kind and board, with a nonce of its own", () => {
    const a = openUndo(sealUndo("invite", BOARD, { id: "x", email: "a@b.co" }, SECRET), "invite", BOARD, SECRET);
    const b = openUndo(sealUndo("invite", BOARD, { id: "x", email: "a@b.co" }, SECRET), "invite", BOARD, SECRET);
    expect(a?.data).toEqual({ id: "x", email: "a@b.co" });
    expect(a?.nonce).toMatch(/^[\w-]{20,}$/);
    expect(a?.nonce).not.toBe(b?.nonce);
  });

  it("does nothing on another board, for another kind, or with another secret", () => {
    const t = sealUndo("invite", BOARD, { id: "x" }, SECRET);
    expect(openUndo(t, "invite", OTHER, SECRET)).toBeNull();
    expect(openUndo(t, "member", BOARD, SECRET)).toBeNull();
    expect(openUndo(t, "invite", BOARD, `${SECRET}-other`)).toBeNull();
  });

  it("runs out after 15 minutes", () => {
    const t = sealUndo("member", BOARD, { userId: "u" }, SECRET, 1_000);
    expect(openUndo(t, "member", BOARD, SECRET, 1_000 + 14 * 60_000)?.data).toEqual({ userId: "u" });
    expect(openUndo(t, "member", BOARD, SECRET, 1_000 + 15 * 60_000)).toBeNull();
  });

  it("refuses anything the browser made up or changed", () => {
    const t = sealUndo("invite", BOARD, { id: "x" }, SECRET);
    const [v, iv, tag, data] = t.split(".");
    const flipped = data.slice(0, -2) + (data.at(-2) === "A" ? "B" : "A") + data.at(-1);
    expect(openUndo([v, iv, tag, flipped].join("."), "invite", BOARD, SECRET)).toBeNull();
    const short = Buffer.from(tag, "base64url").subarray(0, 8).toString("base64url");
    expect(openUndo([v, iv, short, data].join("."), "invite", BOARD, SECRET)).toBeNull();
    expect(openUndo(JSON.stringify({ k: "invite", b: BOARD, exp: Date.now() + 1e6, n: "n", d: { id: "x" } }), "invite", BOARD, SECRET)).toBeNull();
    expect(openUndo({ id: "x" }, "invite", BOARD, SECRET)).toBeNull();
    expect(openUndo(undefined, "invite", BOARD, SECRET)).toBeNull();
  });

  it("has a key of its own: database secrets don't open as tokens, tokens don't open as secrets", () => {
    const env = JSON.stringify({ k: "invite", b: BOARD, exp: Date.now() + 1e6, n: "n", d: { id: "x" } });
    expect(openUndo(encrypt(env, SECRET), "invite", BOARD, SECRET)).toBeNull();
    expect(decrypt(sealUndo("invite", BOARD, { id: "x" }, SECRET), SECRET)).toBeNull();
  });
});
