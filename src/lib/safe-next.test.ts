import { describe, expect, it } from "vitest";
import { nextQuery, safeNext } from "./safe-next";

describe("safeNext", () => {
  it("keeps a path on this site, with its query and hash", () => {
    expect(safeNext("/admin")).toBe("/admin");
    expect(safeNext("/admin/health?x=1#top")).toBe("/admin/health?x=1#top");
  });

  it("falls back to the admin for anything that could leave the site", () => {
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "\\\\evil", "evil", "", " /admin", "/\t/evil.example", "javascript:alert(1)"]) {
      expect(safeNext(bad)).toBe("/admin");
    }
    expect(safeNext(undefined)).toBe("/admin");
    expect(safeNext(["/admin/health"])).toBe("/admin");
  });

  it("never sends you back to sign-in", () => {
    expect(safeNext("/sign-in")).toBe("/admin");
    expect(safeNext("/sign-in/code?next=/x")).toBe("/admin");
  });

  it("normalises dot segments without leaving the site", () => {
    expect(safeNext("/a/../../b")).toBe("/b");
  });
});

describe("nextQuery", () => {
  it("leaves the default out", () => {
    expect(nextQuery("/admin")).toBe("");
    expect(nextQuery("/admin/health?x=1")).toBe("?next=%2Fadmin%2Fhealth%3Fx%3D1");
  });
});
