import { describe, expect, it } from "vitest";
import { showsBadge } from "./badge";

describe("showsBadge", () => {
  const board = (plan: string, badge?: boolean) => ({ plan, settings: badge === undefined ? {} : { badge } }) as Parameters<typeof showsBadge>[0];

  it("is always on Free", () => {
    expect([showsBadge(board("free")), showsBadge(board("free", false))]).toEqual([true, true]);
  });

  it("is off by default on Pro, where removing it is part of what's paid for, and follows the board's choice", () => {
    expect([showsBadge(board("paid")), showsBadge(board("paid", true)), showsBadge(board("paid", false))]).toEqual([false, true, false]);
  });

  it("is on by default self-hosted, and follows the board's choice", () => {
    expect([showsBadge(board("self")), showsBadge(board("self", false))]).toEqual([true, false]);
  });
});
