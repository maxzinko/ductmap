import { describe, expect, it } from "vitest";
import { REPORT_REASONS, reportedHost, reportHref, reportReasons } from "./report";

describe("reportedHost", () => {
  it("finds the host in a bare address, a full URL or a deep link", () => {
    expect(reportedHost("harbor.ductmap.app")).toBe("harbor.ductmap.app");
    expect(reportedHost("  https://Harbor.Ductmap.app/requests?x=1 ")).toBe("harbor.ductmap.app");
    expect(reportedHost("roadmap.harbor.io/changelog#v2")).toBe("roadmap.harbor.io");
  });

  it("refuses things that aren't web addresses", () => {
    expect(reportedHost("")).toBeNull();
    expect(reportedHost("harbor")).toBeNull();
    expect(reportedHost("javascript://alert(1)")).toBeNull();
    expect(reportedHost("mailto:x@example.com")).toBeNull();
    expect(reportedHost("ftp://files.example.com")).toBeNull();
    expect(reportedHost("not a url at all")).toBeNull();
  });
});

describe("reportHref", () => {
  it("points at the app's report form with the board's address filled in", () => {
    expect(reportHref("https://ductmap.com", "harbor.ductmap.app")).toBe("https://ductmap.com/report?board=harbor.ductmap.app");
    expect(reportHref("https://ductmap.com", "a b&c")).toBe("https://ductmap.com/report?board=a%20b%26c");
  });
});

describe("report reasons", () => {
  it("covers spam, phishing, illegal content and impersonation, plus something else", () => {
    expect(reportReasons).toEqual(["spam", "phishing", "illegal", "impersonation", "other"]);
    for (const r of REPORT_REASONS) expect(r.label.length).toBeGreaterThan(0);
  });
});
