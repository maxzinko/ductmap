import { describe, expect, it } from "vitest";
import { deletedDemo, encodeDeleted, readDeleted, type DeletedBoard } from "./deleted-board";

const harbor: DeletedBoard = { name: "Harbor", host: "harbor.ductmap.app", domain: "roadmap.harbor.app", pro: true };

describe("the deleted board's cookie", () => {
  it("reads back what the delete wrote", () => {
    expect(readDeleted(encodeDeleted(harbor)!)).toEqual(harbor);
    const free = { name: "Lantern & Co’s “map”", host: "lantern.ductmap.app.localhost:3248", domain: null, pro: false };
    expect(readDeleted(encodeDeleted(free)!)).toEqual(free);
  });

  it("ignores a missing, broken or oversized cookie", () => {
    expect(readDeleted(undefined)).toBeNull();
    expect(readDeleted("")).toBeNull();
    expect(readDeleted("{not json")).toBeNull();
    expect(readDeleted(JSON.stringify({ ...harbor, pad: "x".repeat(1000) }))).toBeNull();
  });

  it("ignores names that are empty or too long, and hosts that aren't hosts", () => {
    const bad = (patch: Partial<Record<keyof DeletedBoard, unknown>>) => readDeleted(JSON.stringify({ ...harbor, ...patch }));
    expect(bad({ name: "   " })).toBeNull();
    expect(bad({ name: "x".repeat(61) })).toBeNull();
    expect(bad({ name: 42 })).toBeNull();
    expect(bad({ host: "<script>alert(1)</script>" })).toBeNull();
    expect(bad({ host: "https://harbor.ductmap.app" })).toBeNull();
    expect(bad({ host: "Harbor.Ductmap.App" })).toBeNull();
    expect(bad({ domain: "javascript:alert(1)" })).toBeNull();
    expect(bad({ pro: "yes" })).toBeNull();
  });

  it("drops control and bidirectional-override characters from the name", () => {
    expect(readDeleted(JSON.stringify({ ...harbor, name: "Har\u202ebor\u0007" }))?.name).toBe("Harbor");
    expect(readDeleted(JSON.stringify({ ...harbor, name: "\u2066\u202e" }))).toBeNull();
  });

  it("cuts a long name, and writes nothing it wouldn't read", () => {
    expect(readDeleted(encodeDeleted({ ...harbor, name: "x".repeat(80) })!)?.name).toBe("x".repeat(60));
    expect(encodeDeleted({ ...harbor, name: " " })).toBeNull();
    expect(encodeDeleted({ ...harbor, host: "/" })).toBeNull();
  });
});

describe("the sample board (?demo)", () => {
  it("is only there in development, whatever the address asks for", () => {
    expect(deletedDemo({ demo: "others" }, "production")).toBeNull();
    expect(deletedDemo({ demo: "last" }, "test")).toBeNull();
    expect(deletedDemo({ demo: "last" }, undefined)).toBeNull();
    expect(deletedDemo({ demo: "last" }, "")).toBeNull();
  });

  it("picks a sample case in development", () => {
    expect(deletedDemo({}, "development")).toBeNull();
    expect(deletedDemo({ demo: "others" }, "development")).toBe("others");
    expect(deletedDemo({ demo: ["last", "others"] }, "development")).toBe("last");
    expect(deletedDemo({ demo: "everyone" }, "development")).toBeNull();
    expect(deletedDemo({ v: "2" }, "development")).toBeNull();
  });
});
