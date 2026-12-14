import { describe, expect, it } from "vitest";
import { areaClash, areaDiff, changeCount, daysLeft, dirtySections, moveArea, nameFromEmail, normalizeWebsite, patchOf, showWebsite, type Work } from "./model";

const base: Work = {
  general: { name: "Harbor", tagline: "", website: "harbor.app", logoUrl: null, color: "#5a3cf0", badge: true, sections: { roadmap: true, requests: true, changelog: true } },
  statuses: [
    { id: "s1", kind: "backlog", label: "Backlog", description: "", color: "gray", hidden: false },
    { id: "s2", kind: "done", label: "Shipped", description: "", color: "green", hidden: false },
  ],
  display: { showBugs: true, showVotes: true, showFilterCounts: false },
  areas: {
    show: true,
    list: [
      { id: "a", name: "Invoices" },
      { id: "b", name: "Payments" },
      { id: "c", name: "Reports" },
    ],
  },
  requests: { whoCanPost: "verified", suggestDuplicates: true, duplicateMethod: "keywords", declineTemplates: [{ name: "No", body: "Not now." }], notifyTeam: true },
  changelog: { digest: "weekly", emailFooter: "minimal", defaultArt: "shapes" },
  ai: { on: true, dup: true, draft: true, summary: true, key: "", removeKey: false },
  smtp: { host: "", port: "587", security: "starttls", user: "", password: "", from: "" },
};
const clone = () => structuredClone(base);
const ORDER = ["general", "roadmap", "requests", "changelog", "ai", "smtp"] as const;

describe("change counting (the Save bar)", () => {
  it("counts nothing when nothing changed", () => {
    expect(changeCount(clone(), base)).toBe(0);
    expect(dirtySections(clone(), base, [...ORDER])).toEqual([]);
  });

  it("counts one per changed field, across sections, in rail order", () => {
    const w = clone();
    w.requests.whoCanPost = "approve";
    w.general.name = "Harbor HQ";
    w.general.color = "#16a34a";
    w.statuses[0].label = "Ideas";
    expect(changeCount(w, base)).toBe(4);
    expect(dirtySections(w, base, [...ORDER])).toEqual(["general", "roadmap", "requests"]);
  });

  it("turning off the team's new-request email is one change, in Requests", () => {
    const w = clone();
    w.requests.notifyTeam = false;
    expect(changeCount(w, base)).toBe(1);
    expect(dirtySections(w, base, [...ORDER])).toEqual(["requests"]);
    expect(patchOf(w, base).requests?.notifyTeam).toBe(false);
  });

  it("setting a value back is no change", () => {
    const w = clone();
    w.general.name = "Other";
    w.general.name = "Harbor";
    expect(changeCount(w, base)).toBe(0);
  });

  it("a typed Gemini key or SMTP password is one change, whatever its length", () => {
    const w = clone();
    w.ai.key = "AIzaSomethingLong";
    w.smtp!.password = "secret";
    expect(changeCount(w, base)).toBe(2);
  });

  it("counts areas by what happened to them", () => {
    const w = clone();
    w.areas.list = [
      { id: "c", name: "Reporting" }, // renamed and moved
      { id: "a", name: "Invoices" },
      { id: "new:1", name: "Mobile" }, // added
    ]; // b deleted
    // rename + add + delete + order
    expect(areaDiff(w.areas, base.areas)).toBe(4);
    expect(changeCount(w, base)).toBe(4);
  });

  it("sends only the changed parts", () => {
    const w = clone();
    w.display.showBugs = false;
    expect(Object.keys(patchOf(w, base))).toEqual(["display"]);
  });
});

describe("areas", () => {
  it("finds a clash in any case, ignoring the area itself", () => {
    expect(areaClash(base.areas.list, "  invoices ")?.id).toBe("a");
    expect(areaClash(base.areas.list, "Invoices", "a")).toBeUndefined();
  });
  it("moves within bounds", () => {
    expect(moveArea(base.areas.list, "a", -1)).toBe(base.areas.list);
    expect(moveArea(base.areas.list, "a", 1).map((a) => a.id)).toEqual(["b", "a", "c"]);
  });
});

describe("words", () => {
  it("normalises the website both ways", () => {
    expect(normalizeWebsite("harbor.app")).toBe("https://harbor.app");
    expect(normalizeWebsite("http://x.dev")).toBe("http://x.dev");
    expect(normalizeWebsite("  ")).toBe("");
    expect(showWebsite("https://harbor.app/")).toBe("harbor.app");
  });
  it("makes a name from an invite email", () => {
    expect(nameFromEmail("jordan.lee@example.com")).toBe("Jordan Lee");
    expect(nameFromEmail("123@example.com")).toBe("Teammate");
  });
  it("says when an invite runs out", () => {
    const now = new Date("2026-11-17T12:00:00Z");
    expect(daysLeft(new Date("2026-11-24T12:00:00Z"), now)).toBe("in 7 days");
    expect(daysLeft(new Date("2026-11-18T10:00:00Z"), now)).toBe("tomorrow");
    expect(daysLeft(new Date("2026-11-17T10:00:00Z"), now)).toBe("today");
  });
});
