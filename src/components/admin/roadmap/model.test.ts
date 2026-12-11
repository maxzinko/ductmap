import { describe, expect, it } from "vitest";
import {
  htmlToMd,
  mailKind,
  mdToHtml,
  mdToPlain,
  placeAt,
  targetChoices,
  targetForColumn,
  targetLabel,
  timelineColumn,
  timelineColumns,
  type MdNode,
} from "./model";

const T = "2026-11-17";

describe("mailKind", () => {
  it("emails on shipping and on planning out of the backlog", () => {
    expect(mailKind("progress", "done")).toBe("shipped");
    expect(mailKind("backlog", "done")).toBe("shipped");
    expect(mailKind("done", "done")).toBeNull();
    expect(mailKind("backlog", "planned")).toBe("planned");
    expect(mailKind("progress", "planned")).toBeNull();
    expect(mailKind("planned", "progress")).toBeNull();
  });
});

describe("targets", () => {
  it("labels", () => {
    expect(targetLabel({ kind: "month", value: "2026-12" })).toBe("Dec 2026");
    expect(targetLabel({ kind: "month", value: "2026-12" }, true)).toBe("December 2026");
    expect(targetLabel({ kind: "quarter", value: "2027-Q1" })).toBe("Q1 2027");
    expect(targetLabel({ kind: "soon", value: null })).toBe("Soon");
    expect(targetLabel({ kind: "none", value: null })).toBe("");
    expect(targetLabel({ kind: "month", value: "nope" })).toBe("");
  });
  it("offers months and quarters from today, keeping an older value", () => {
    const c = targetChoices(T, { kind: "month", value: "2026-02" });
    expect(c.months.slice(0, 3)).toEqual(["2026-02", "2026-11", "2026-12"]);
    expect(c.quarters).toEqual(["2026-Q4", "2027-Q1", "2027-Q2", "2027-Q3"]);
  });
});

describe("timeline", () => {
  it("builds the columns from today", () => {
    expect(timelineColumns(T).map((c) => c.key)).toEqual(["soon", "m:2026-11", "m:2026-12", "q:2027-Q1", "q:2027-Q2", "later"]);
    expect(timelineColumns(T)[5].sub).toBe("July 2027 on");
    expect(timelineColumns("2027-01-05").map((c) => c.key)).toEqual(["soon", "m:2027-01", "m:2027-02", "q:2027-Q1", "q:2027-Q2", "later"]);
  });
  it("places targets", () => {
    expect(timelineColumn({ kind: "none", value: null }, T)).toBeNull();
    expect(timelineColumn({ kind: "soon", value: null }, T)).toBe("soon");
    expect(timelineColumn({ kind: "month", value: "2026-09" }, T)).toBe("m:2026-11");
    expect(timelineColumn({ kind: "month", value: "2026-12" }, T)).toBe("m:2026-12");
    expect(timelineColumn({ kind: "month", value: "2027-02" }, T)).toBe("q:2027-Q1");
    expect(timelineColumn({ kind: "month", value: "2027-06" }, T)).toBe("q:2027-Q2");
    expect(timelineColumn({ kind: "month", value: "2027-07" }, T)).toBe("later");
    expect(timelineColumn({ kind: "quarter", value: "2026-Q4" }, T)).toBe("m:2026-12");
    expect(timelineColumn({ kind: "quarter", value: "2026-Q2" }, T)).toBe("m:2026-11");
    expect(timelineColumn({ kind: "quarter", value: "2027-Q2" }, T)).toBe("q:2027-Q2");
    expect(timelineColumn({ kind: "quarter", value: "2028-Q1" }, T)).toBe("later");
  });
  it("gives a dropped item a target in its column", () => {
    const feb = { kind: "month" as const, value: "2027-02" };
    expect(targetForColumn("q:2027-Q1", feb, T)).toBe(feb);
    expect(targetForColumn("q:2027-Q2", feb, T)).toEqual({ kind: "quarter", value: "2027-Q2" });
    expect(targetForColumn("m:2026-12", feb, T)).toEqual({ kind: "month", value: "2026-12" });
    expect(targetForColumn("soon", feb, T)).toEqual({ kind: "soon", value: null });
    expect(targetForColumn("later", feb, T)).toEqual({ kind: "quarter", value: "2027-Q3" });
  });
});

describe("placeAt", () => {
  it("moves within and into a list", () => {
    expect(placeAt(["a", "b", "c"], "c", 0)).toEqual(["c", "a", "b"]);
    expect(placeAt(["a", "b", "c"], "a", 2)).toEqual(["b", "c", "a"]);
    expect(placeAt(["a", "b"], "x", 1)).toEqual(["a", "x", "b"]);
    expect(placeAt(["a", "b"], "x", 99)).toEqual(["a", "b", "x"]);
  });
});

// A tiny DOM stand-in for htmlToMd.
const el = (name: string, ...kids: (MdNode | string)[]): MdNode => {
  const childNodes = kids.map((k) => (typeof k === "string" ? { nodeType: 3, nodeName: "#text", textContent: k, childNodes: [] } : k));
  return { nodeType: 1, nodeName: name, textContent: childNodes.map((c) => c.textContent).join(""), childNodes };
};

describe("markdown", () => {
  it("renders paragraphs, lists and emphasis", () => {
    expect(mdToHtml("Hello **big** _world_\n\n- one\n- two\n\n1. first")).toBe(
      "<p>Hello <strong>big</strong> <em>world</em></p><ul><li>one</li><li>two</li></ul><ol><li>first</li></ol>",
    );
    expect(mdToHtml("a <b>\nb")).toBe("<p>a &lt;b&gt;<br>b</p>");
    expect(mdToHtml("snake_case_name stays")).toBe("<p>snake_case_name stays</p>");
  });
  it("reads the editor's HTML back", () => {
    const root = el("DIV", el("P", "Hello ", el("STRONG", "big"), " ", el("EM", "world")), el("UL", el("LI", "one"), el("LI", "two")), el("OL", el("LI", "first")));
    expect(htmlToMd(root)).toBe("Hello **big** _world_\n\n- one\n- two\n\n1. first");
    expect(htmlToMd(el("DIV", "loose text", el("BR"), "next line"))).toBe("loose text\nnext line");
    expect(htmlToMd(el("DIV", el("P", " "), el("P", el("B", " ")))).trim()).toBe("");
  });
  it("round-trips", () => {
    const md = "Pick a project, choose a date range.\n\n- **Fast**\n- _Easy_";
    expect(mdToHtml(md)).toContain("<strong>Fast</strong>");
    expect(mdToPlain(md)).toBe("Pick a project, choose a date range. Fast. Easy");
  });
});
