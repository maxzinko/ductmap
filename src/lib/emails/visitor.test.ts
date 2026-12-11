import { describe, expect, it } from "vitest";
import { confirmEmail, dayRange, digestEmail, excerpt, mergedEmail, plannedEmail, postEmail, replyEmail, reviewEmail, shippedEmail, declinedEmail, type MailBoard } from "./visitor";

const board = (over: Partial<MailBoard> = {}): MailBoard => ({
  name: "Harbor",
  slug: "harbor",
  tagline: "Invoicing and payments for small agencies",
  color: "#5a3cf0",
  logoUrl: null,
  origin: "https://harbor.ductmap.app",
  host: "harbor.ductmap.app",
  plan: "free",
  footer: "minimal",
  websiteUrl: "https://harbor.app",
  sections: { roadmap: true, requests: true, changelog: true },
  statuses: [
    { kind: "backlog", label: "Exploring", color: "gray", hidden: false },
    { kind: "planned", label: "Planned", color: "violet", hidden: false },
    { kind: "progress", label: "In progress", color: "amber", hidden: false },
    { kind: "done", label: "Shipped", color: "green", hidden: false },
  ],
  ...over,
});
const to = { name: "Nadia Petrova", unsubscribe: "https://harbor.ductmap.app/v/unsubscribe?t=abc.def", preferences: "https://harbor.ductmap.app/v/preferences?t=abc.def" };
const item = { title: "Card payments on invoices", description: "Clients pay by card from the invoice, in a few taps.", url: "https://harbor.ductmap.app/?item=1" };
const request = { title: "Pay by phone", url: "https://harbor.ductmap.app/requests?request=2" };

const all = (b: MailBoard) => ({
  shipped: shippedEmail(b, { to, reason: "voted", item, since: new Date("2026-09-03"), rank: { n: 4, of: 66 }, post: null, alsoShipped: [], by: "Robin Hale" }),
  planned: plannedEmail(b, { to, reason: "voted", item, status: { label: "Planned", kind: "planned" }, target: { short: "Q1 2027", long: "the first quarter of 2027", soon: false }, note: null }),
  review: reviewEmail(b, { to, reason: "posted", request }),
  declined: declinedEmail(b, { to, reason: "posted", request: { ...request, created: new Date("2026-08-01") }, text: "Not a fit right now.", by: "Robin Hale" }),
  merged: mergedEmail(b, { to, reason: "voted", from: { title: "Phone payments" }, into: { ...request, status: "Under review", votes: 31 } }),
  post: postEmail(b, {
    to,
    post: { title: "Pay now, by card", version: "2.8", body: "Every invoice has a **Pay now** button.\n\n- New: card payments\n- Fixed: a rounding bug", tags: ["new", "fixed"], tone: "green", date: new Date("2026-11-04"), url: "https://harbor.ductmap.app/changelog#entry-3" },
    closes: [{ ...item, votes: 66 }],
    weekly: to.preferences,
  }),
  digest: digestEmail(b, {
    to,
    from: new Date("2026-11-09"),
    until: new Date("2026-11-15"),
    posts: [{ title: "Recurring invoices", body: "Send invoices on a schedule.", tags: ["new"], tone: "violet", date: new Date("2026-11-13"), url: "https://x/1", version: null }],
    every: to.preferences,
  }),
  reply: replyEmail(b, { to, reason: "posted", request, reply: { text: "Would a web version do?", by: "Alex Kim", at: new Date("2026-11-15T14:20:00Z") }, replyTo: "alex@harbor.app" }),
});

describe("visitor emails", () => {
  it("carry one-click List-Unsubscribe, a text part, and stay under Gmail's clipping limit", () => {
    for (const [kind, m] of Object.entries(all(board()))) {
      expect(m.headers["List-Unsubscribe"], kind).toMatch(/^<https:\/\/harbor\.ductmap\.app\/v\/unsubscribe\?t=abc\.def>/);
      expect(m.headers["List-Unsubscribe-Post"], kind).toBe("List-Unsubscribe=One-Click");
      expect(Buffer.byteLength(m.html), kind).toBeLessThan(102 * 1024);
      expect(m.text, kind).toContain("Unsubscribe: https://harbor.ductmap.app/v/unsubscribe?t=abc.def");
      expect(m.text, kind).not.toMatch(/<[a-z]/i);
      expect(m.html, kind).toContain("prefers-color-scheme:dark");
    }
  });

  it("add a mailto unsubscribe only when replies reach someone", () => {
    const m = all(board());
    expect(m.reply.headers["List-Unsubscribe"]).toContain("<mailto:alex@harbor.app?subject=unsubscribe>");
    expect(m.shipped.headers["List-Unsubscribe"]).not.toContain("mailto:");
  });

  it("say Made with Ductmap on the cloud Free plan only", () => {
    expect(all(board({ plan: "free" })).shipped.html).toContain("Made with Ductmap");
    expect(all(board({ plan: "paid" })).shipped.html).not.toContain("Made with Ductmap");
    expect(all(board({ plan: "self" })).shipped.text).not.toContain("Made with Ductmap");
  });

  it("show the board's links when the footer is set to With your links", () => {
    const m = all(board({ footer: "links" })).post;
    expect(m.html).toContain(">Requests</a>");
    expect(m.text).toContain("Changelog: https://harbor.ductmap.app/changelog");
    expect(all(board()).post.text).not.toContain("Changelog: https://harbor.ductmap.app/changelog");
  });

  it("escape what visitors and the team typed", () => {
    const m = shippedEmail(board(), { to: { ...to, name: "<b>x</b>" }, reason: "voted", item: { ...item, title: "<script>alert(1)</script>" }, since: null, rank: null, post: null, alsoShipped: [], by: null });
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("&lt;script&gt;");
  });

  it("confirm with the code and the link, and no unsubscribe (it was asked for)", () => {
    const m = confirmEmail(board(), { action: "vote", title: "Pay by phone", url: "https://harbor.ductmap.app/v/confirm?t=xyz", code: "482913", minutes: 15 });
    expect(m.subject).toBe("Confirm your email to vote");
    expect(m.html).toContain("482 913");
    expect(m.text).toContain("https://harbor.ductmap.app/v/confirm?t=xyz");
    expect(m.headers["List-Unsubscribe"]).toBeUndefined();
  });

  it("write a digest subject and range people can read", () => {
    expect(dayRange(new Date("2026-11-09"), new Date("2026-11-15"))).toBe("9–15 November");
    expect(dayRange(new Date("2026-10-26"), new Date("2026-11-01"))).toBe("26 October – 1 November");
    expect(all(board()).digest.subject).toBe("This week at Harbor: Recurring invoices");
  });

  it("cut excerpts at a word", () => {
    expect(excerpt("**Bold** and [a link](https://x) here", 100)).toBe("Bold and a link here");
    expect(excerpt("one two three four", 12)).toBe("one two…");
  });
});
