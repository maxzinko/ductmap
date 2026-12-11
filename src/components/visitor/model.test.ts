import { describe, expect, it } from "vitest";
import { emailProblem, landingNote, shownCount, toggledCount, voteKey, voteText, withoutLanding } from "./model";

const ID = "0b6f3c0e-8a5d-4c1e-9f3a-2d7e6b5a4c31";

describe("vote counts while the cached page catches up", () => {
  it("shows the page's count until this browser votes", () => {
    expect(shownCount(12, undefined)).toBe(12);
  });

  it("adds and takes back a vote from what the button shows", () => {
    const on = toggledCount(12, undefined, true);
    expect(shownCount(12, on)).toBe(13);
    const off = toggledCount(12, on, false);
    expect(shownCount(12, off)).toBe(12);
    expect(shownCount(12, toggledCount(12, off, true))).toBe(13);
  });

  it("trusts the page once it shows a fresh count", () => {
    const on = toggledCount(12, undefined, true);
    expect(shownCount(13, on)).toBe(13); // the refreshed page counts the vote itself
    expect(shownCount(15, on)).toBe(15);
  });

  it("never goes below zero", () => {
    expect(shownCount(0, toggledCount(0, undefined, false))).toBe(0);
  });

  it("keys items and requests apart", () => {
    expect(voteKey({ kind: "item", id: "a" })).not.toBe(voteKey({ kind: "request", id: "a" }));
  });
});

describe("voteText", () => {
  it("counts people, and you", () => {
    expect(voteText(1, true)).toBe("1 person wants this");
    expect(voteText(36, true)).toBe("36 people want this");
    expect(voteText(1, true, true)).toBe("Just you so far");
    expect(voteText(2, true, true)).toBe("You and 1 other");
    expect(voteText(36, true, true)).toBe("You and 35 others");
  });

  it("keeps quiet about numbers when the board hides them", () => {
    expect(voteText(36, false)).toBe("Want it? Give it a vote");
    expect(voteText(36, false, true)).toBe("You want this too");
  });
});

describe("emailProblem", () => {
  it("asks for an address, then for a real-looking one", () => {
    expect(emailProblem("  ")).toBe("Type your email first.");
    expect(emailProblem("sam@")).toMatch(/doesn’t look like an email/);
    expect(emailProblem(" sam@harbor.app ")).toBe("");
  });
});

describe("landing notes from the emailed link", () => {
  it("reads a counted vote, for an item or a request", () => {
    expect(landingNote(`?confirmed=vote&item=${ID}`)).toEqual({ kind: "confirmed", what: "vote", target: { kind: "item", id: ID } });
    expect(landingNote(`?confirmed=vote&request=${ID}`)).toEqual({ kind: "confirmed", what: "vote", target: { kind: "request", id: ID } });
  });

  it("reads a post and a subscription", () => {
    expect(landingNote(`?confirmed=post&request=${ID}`)).toEqual({ kind: "confirmed", what: "post", request: ID });
    expect(landingNote("?confirmed=subscribe&digest=weekly")).toEqual({ kind: "confirmed", what: "subscribe", weekly: true });
    expect(landingNote("?confirmed=subscribe&digest=every")).toEqual({ kind: "confirmed", what: "subscribe", weekly: false });
  });

  it("reads an expired link and what it was for", () => {
    expect(landingNote(`?link=expired&request=${ID}`)).toEqual({ kind: "expired", for: "vote", target: { kind: "request", id: ID } });
    expect(landingNote("?link=expired&for=subscribe")).toEqual({ kind: "expired", for: "subscribe" });
    expect(landingNote("?link=expired")).toEqual({ kind: "expired", for: null });
  });

  it("ignores anything else, and ids that aren't ids", () => {
    expect(landingNote("")).toBeNull();
    expect(landingNote("?confirmed=nope")).toBeNull();
    expect(landingNote("?confirmed=vote&item=<script>")).toEqual({ kind: "confirmed", what: "vote", target: null });
  });

  it("cleans the URL and keeps the rest", () => {
    expect(withoutLanding(`https://x.test/requests?confirmed=post&request=${ID}&q=1#req-${ID}`)).toBe(`/requests?q=1#req-${ID}`);
    expect(withoutLanding("https://x.test/?link=expired&for=post")).toBe("/");
  });
});
