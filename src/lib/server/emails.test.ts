import { describe, expect, it } from "vitest";
import { excerpt, newRequestEmail } from "./emails";

const base = {
  board: "Harbor",
  title: "Export invoices to CSV",
  description: "We close the books every month.\n\nA CSV export would save us an afternoon.",
  author: "Ana",
  type: "feature" as const,
  pending: false,
  url: "https://app.example.com/admin/requests?request=r1",
  settingsUrl: "https://app.example.com/admin/settings#requests",
};

describe("the team's new-request email", () => {
  it("says what arrived, where, and from whom, with a button to it in the inbox", () => {
    const m = newRequestEmail(base);
    expect(m.subject).toBe("New request on Harbor: Export invoices to CSV");
    expect(m.html).toContain("Export invoices to CSV");
    expect(m.html).toContain("Ana posted it on Harbor.");
    expect(m.html).toContain("We close the books every month. A CSV export would save us an afternoon.");
    expect(m.html).toContain(`href="${base.url}"`);
    expect(m.html).toContain("Open in Requests");
    expect(m.html).toContain("open for votes");
    expect(m.html).toContain(`href="${base.settingsUrl}"`);
  });

  it("has a plain-text part with the same facts and both links", () => {
    const { text } = newRequestEmail(base);
    expect(text).toContain("Ana posted a new request on Harbor.");
    expect(text).toContain("Export invoices to CSV\nWe close the books every month. A CSV export would save us an afternoon.");
    expect(text).toContain("open for votes");
    expect(text).toContain(`Open it in Requests:\n${base.url}`);
    expect(text).toContain(base.settingsUrl);
    expect(text).not.toMatch(/<[a-z]/);
  });

  it("says when it's waiting for approval", () => {
    const m = newRequestEmail({ ...base, pending: true });
    expect(m.subject).toBe("New request to approve on Harbor: Export invoices to CSV");
    expect(m.text).toContain("waiting for your approval");
    expect(m.html).toContain("waiting for your approval");
    expect(m.html).toContain("Review it");
    expect(m.text).not.toContain("open for votes");
  });

  it("calls a bug a bug report", () => {
    expect(newRequestEmail({ ...base, type: "bug" }).subject).toBe("New bug report on Harbor: Export invoices to CSV");
  });

  it("escapes the visitor's words and keeps the subject on one short line", () => {
    const m = newRequestEmail({ ...base, title: `<img src=x onerror=alert(1)>\r\nBcc: someone@example.com ${"x".repeat(100)}`, author: "<b>Eve</b>", description: "<script>hi</script>" });
    expect(m.html).not.toContain("<img src=x");
    expect(m.html).not.toContain("<script>");
    expect(m.html).not.toContain("<b>Eve</b>");
    expect(m.html).toContain("&#60;b&#62;Eve&#60;/b&#62;");
    expect(m.subject).not.toMatch(/[\r\n]/);
    expect(m.subject.length).toBeLessThan(120);
    expect(m.subject.endsWith("…")).toBe(true);
  });

  it("cuts a long title by characters, never through an emoji, and keeps the board name on the subject's line", () => {
    const m = newRequestEmail({ ...base, board: "Harbor\r\nBcc: x@example.com", title: "😀".repeat(100) });
    expect(m.subject).toBe(`New request on Harbor Bcc: x@example.com: ${"😀".repeat(79)}…`);
    expect(m.subject).not.toMatch(/[\r\n]/);
    expect(m.subject).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });

  it("tells editors who can turn it off, rather than to do it themselves", () => {
    const m = newRequestEmail(base);
    expect(m.text).toContain("An owner or admin can turn these emails off in Settings → Requests.");
    expect(m.html).toContain("An owner or admin can turn these emails off in");
  });

  it("leaves the excerpt out when there's no description", () => {
    const m = newRequestEmail({ ...base, description: "  " });
    expect(m.text).toContain("Export invoices to CSV\n\nIt’s on your public page");
  });
});

describe("excerpt", () => {
  it("keeps short text whole, on one line", () => {
    expect(excerpt("Line one.\n\n  Line two.")).toBe("Line one. Line two.");
  });

  it("cuts long text at a word and marks the cut", () => {
    const long = "word ".repeat(100);
    const e = excerpt(long, 50);
    expect(e.length).toBeLessThanOrEqual(51);
    expect(e.endsWith("word…")).toBe(true);
  });

  it("counts characters, not UTF-16 units", () => {
    expect(excerpt("😀".repeat(10), 10)).toBe("😀".repeat(10));
    expect(excerpt("😀".repeat(30), 20)).toBe(`${"😀".repeat(20)}…`);
  });

  it("cuts one long word where it must", () => {
    expect(excerpt("a".repeat(300), 20)).toBe(`${"a".repeat(20)}…`);
  });
});
