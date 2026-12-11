import { describe, expect, it } from "vitest";
import { escapeInline, inlineText, parseInline, parsePostBody } from "./post-body";

describe("parsePostBody", () => {
  it("splits the story from tagged release notes", () => {
    const body = "Every invoice now has a Pay now button.\nIt uses Stripe.\n\n- New: card payments on every invoice\n- Fixed: rounding by one cent\n* a plain note";
    expect(parsePostBody(body)).toEqual({
      prose: [{ kind: "p", text: "Every invoice now has a Pay now button. It uses Stripe." }],
      notes: [
        { tag: "new", text: "Card payments on every invoice" },
        { tag: "fixed", text: "Rounding by one cent" },
        { tag: null, text: "A plain note" },
      ],
    });
  });

  it("keeps an untagged list in the prose", () => {
    expect(parsePostBody("Two ways:\n\n- by card\n- by bank\n\nThat’s it.\n\n- Improved: faster")).toEqual({
      prose: [
        { kind: "p", text: "Two ways:" },
        { kind: "ul", items: ["by card", "by bank"] },
        { kind: "p", text: "That’s it." },
      ],
      notes: [{ tag: "improved", text: "Faster" }],
    });
  });

  it("handles a body without notes, and an empty one", () => {
    expect(parsePostBody("One.\n\nTwo.")).toEqual({
      prose: [
        { kind: "p", text: "One." },
        { kind: "p", text: "Two." },
      ],
      notes: [],
    });
    expect(parsePostBody("")).toEqual({ prose: [], notes: [] });
  });
});

describe("parseInline", () => {
  it("reads bold, italic and links", () => {
    expect(parseInline("A **big** and *small* [help](https://x.app/help) day")).toEqual([
      { t: "text", v: "A " },
      { t: "b", c: [{ t: "text", v: "big" }] },
      { t: "text", v: " and " },
      { t: "i", c: [{ t: "text", v: "small" }] },
      { t: "text", v: " " },
      { t: "a", href: "https://x.app/help", c: [{ t: "text", v: "help" }] },
      { t: "text", v: " day" },
    ]);
  });

  it("never links to a script", () => {
    expect(inlineText(parseInline("[x](javascript:alert(1))"))).toBe("[x](javascript:alert(1))");
    expect(parseInline("[x](javascript:alert(1))").some((n) => n.t === "a")).toBe(false);
  });

  it("leaves lone marks alone, and reads escapes back", () => {
    expect(parseInline("5 * 3 = 15")).toEqual([{ t: "text", v: "5 * 3 = 15" }]);
    const s = "snake_case and *stars* [not a link]";
    expect(inlineText(parseInline(escapeInline(s)))).toBe(s);
    expect(parseInline(escapeInline(s))).toEqual([{ t: "text", v: s }]);
  });
});
