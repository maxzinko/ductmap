import { describe, expect, it } from "vitest";
import {
  artFromStored,
  artToStored,
  nextVersion,
  proseHtml,
  richBlocks,
  serializeBody,
  sinceOrder,
  splitBody,
  templateDraft,
  type RichNode,
  type ShippedItem,
} from "./changelog-draft";
import { parsePostBody } from "./post-body";

const item = (id: string, title: string, type: "feature" | "bug", votes: number, description = ""): ShippedItem => ({
  id,
  title,
  type,
  description,
  votes,
  shippedOn: "2026-11-12",
  statusId: "s-done",
  tone: "green",
  inPost: null,
});

describe("serializeBody / splitBody", () => {
  it("writes prose, then tagged lines, in the format the public page reads", () => {
    const body = serializeBody(
      [
        { kind: "p", text: "Set it **once**." },
        { kind: "ul", items: ["weekly", "monthly"] },
      ],
      [
        { tag: "new", text: "Recurring invoices" },
        { tag: "fixed", text: "  PDF   line items " },
        { tag: "improved", text: "   " },
      ],
    );
    expect(body).toBe("Set it **once**.\n\n- weekly\n- monthly\n\n- New: Recurring invoices\n- Fixed: PDF line items");
    expect(parsePostBody(body).notes).toEqual([
      { tag: "new", text: "Recurring invoices" },
      { tag: "fixed", text: "PDF line items" },
    ]);
  });

  it("reads a body back and links lines to items by title", () => {
    const { prose, lines } = splitBody("Hello.\n\n- New: Recurring invoices\n- Better search", [{ id: "i1", title: "Recurring invoices" }]);
    expect(prose).toEqual([{ kind: "p", text: "Hello." }]);
    expect(lines.map(({ tag, text, itemId }) => ({ tag, text, itemId }))).toEqual([
      { tag: "new", text: "Recurring invoices", itemId: "i1" },
      { tag: "new", text: "Better search", itemId: null },
    ]);
  });
});

describe("rich text", () => {
  it("turns the editor's DOM into Markdown prose", () => {
    const dom: RichNode[] = [
      { tag: "p", children: [{ text: "Pay " }, { tag: "b", children: [{ text: "by card " }] }, { text: "now." }] },
      { tag: "div", children: [{ text: "See " }, { tag: "a", href: "https://h.app/help", children: [{ text: "help" }] }] },
      { tag: "ul", children: [{ tag: "li", children: [{ tag: "i", children: [{ text: "fast" }] }] }, { tag: "li", children: [{ text: "  " }] }] },
      { tag: "p", children: [{ tag: "a", href: "javascript:x()", children: [{ text: "bad" }] }] },
      { text: "loose_text" },
    ];
    expect(richBlocks(dom)).toEqual([
      { kind: "p", text: "Pay **by card** now." },
      { kind: "p", text: "See [help](https://h.app/help)" },
      { kind: "ul", items: ["*fast*"] },
      { kind: "p", text: "bad" },
      { kind: "p", text: "loose\\_text" },
    ]);
  });

  it("renders prose as the editor's HTML, escaped", () => {
    expect(proseHtml([{ kind: "p", text: "A **b** <script>" }, { kind: "ul", items: ["x"] }])).toBe("<p>A <b>b</b> &lt;script&gt;</p><ul><li>x</li></ul>");
  });
});

describe("templateDraft", () => {
  it("builds a first draft from shipped items, the feature with most votes first", () => {
    const d = templateDraft(
      [item("b", "PDF cuts off long line items", "bug", 14, "Long items were clipped."), item("a", "Recurring invoices", "feature", 88, "Send invoices on a schedule.")],
      ["2.8", "2.10", null, "beta"],
    );
    expect(d.title).toBe("Recurring invoices and PDF cuts off long line items");
    expect(d.prose).toEqual([{ kind: "p", text: "Send invoices on a schedule. Long items were clipped." }]);
    expect(d.lines.map((l) => [l.tag, l.text, l.itemId])).toEqual([
      ["fixed", "PDF cuts off long line items", "b"],
      ["new", "Recurring invoices", "a"],
    ]);
    expect(d.tags).toEqual(["new", "fixed"]);
    expect(d.version).toBe("2.11");
  });

  it("says how many more for three or more", () => {
    const d = templateDraft([item("a", "A thing", "feature", 1), item("b", "B", "feature", 0), item("c", "C", "bug", 5)], []);
    expect(d.title).toBe("A thing, and 2 more");
    expect(d.version).toBe("1.0");
  });

  it("orders 'since your last post' by tag, then votes", () => {
    expect(sinceOrder([item("b", "b", "bug", 50), item("a", "a", "feature", 1), item("c", "c", "feature", 9)]).map((i) => i.id)).toEqual(["c", "a", "b"]);
  });
});

describe("nextVersion", () => {
  it("bumps the minor version", () => {
    expect(nextVersion(["v2.8", "2.7.1"])).toBe("2.9");
    expect(nextVersion(["3"])).toBe("3.1");
  });
});

describe("art", () => {
  it("round-trips, and falls back for posts without art", () => {
    const a = { mode: "image" as const, color: "pink" as const, seed: 77, url: "/uploads/x.png" };
    expect(artFromStored(artToStored(a), { color: "violet", seed: 0 })).toEqual(a);
    expect(artFromStored(null, { color: "blue", seed: 2 })).toEqual({ mode: "shapes", color: "blue", seed: 2, url: null });
    expect(artFromStored({ kind: "status" }, { color: "blue", seed: 2 }, "green").color).toBe("green");
    expect(artFromStored({ kind: "shapes", color: "nope", seed: 9 }, { color: "cyan", seed: 1 })).toEqual({ mode: "shapes", color: "cyan", seed: 9, url: null });
  });
});
