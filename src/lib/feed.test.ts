import { describe, expect, it } from "vitest";
import { changelogRss, FEED_SIZE, postHtml } from "./feed";

const board = { name: "Harbor & Co", tagline: null, origin: "https://roadmap.harbor.app", onRoadmap: new Set(["i1"]) };
const post = (n: number, extra: Partial<Parameters<typeof changelogRss>[1][number]> = {}) => ({
  id: `p${n}`,
  title: `Post ${n}`,
  version: null,
  body: "",
  tags: [],
  publishedAt: new Date(Date.UTC(2026, 10, n)),
  items: [],
  ...extra,
});

describe("postHtml", () => {
  it("renders the story, tagged notes and closed items, with links made absolute", () => {
    const html = postHtml(
      {
        body: "Invoices are **faster** now. See [requests](/requests).\n\n- New: CSV export\n- Fixed: totals <rounded>",
        items: [{ id: "i1", title: "Export & import" }, { id: "hidden", title: "Bug <fix>" }],
      },
      board.origin,
      board.onRoadmap,
    );
    expect(html).toBe(
      '<p>Invoices are <strong>faster</strong> now. See <a href="https://roadmap.harbor.app/requests">requests</a>.</p>' +
        "<ul><li><strong>New:</strong> CSV export</li><li><strong>Fixed:</strong> Totals &lt;rounded&gt;</li></ul>" +
        '<p>Closes <a href="https://roadmap.harbor.app/?item=i1">Export &amp; import</a>, Bug &lt;fix&gt; on the roadmap.</p>',
    );
  });

  it("keeps links that aren't to the web as plain text", () => {
    expect(postHtml({ body: "[x](javascript:alert(1))", items: [] }, board.origin)).toBe("<p>[x](javascript:alert(1))</p>");
  });
});

describe("changelogRss", () => {
  it("is a valid RSS 2.0 channel with one escaped item per post", () => {
    const xml = changelogRss(board, [post(2, { title: "Faster <exports>", version: "v1.4", tags: ["new", "nonsense", "toString"] }), post(1)]);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain("<title>Harbor &amp; Co changelog</title>");
    expect(xml).toContain('<atom:link href="https://roadmap.harbor.app/changelog.rss" rel="self" type="application/rss+xml"/>');
    expect(xml).toContain("<title>Faster &lt;exports&gt; (v1.4)</title>");
    expect(xml).toContain("<link>https://roadmap.harbor.app/changelog#entry-p2</link>");
    expect(xml).toContain("<category>New</category>");
    expect(xml).not.toContain("nonsense");
    expect(xml).not.toContain("toString");
    expect(xml).toContain(`<lastBuildDate>${new Date(Date.UTC(2026, 10, 2)).toUTCString()}</lastBuildDate>`);
    expect(xml.match(/<item>/g)).toHaveLength(2);
  });

  it("never closes CDATA early and strips characters XML can't carry", () => {
    const xml = changelogRss(board, [post(1, { body: "a ]]> b \u0001" })]);
    expect(xml).toContain("<description><![CDATA[<p>a ]]&gt; b </p>]]></description>");
    expect(xml).not.toContain("\u0001");
  });

  it(`carries the newest ${FEED_SIZE} posts`, () => {
    const xml = changelogRss(board, Array.from({ length: 60 }, (_, i) => post(60 - i)));
    expect(xml.match(/<item>/g)).toHaveLength(FEED_SIZE);
  });
});
