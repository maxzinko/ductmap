import { describe, expect, it } from "vitest";
import { boardInitial, pickBoard, publicHost, staleBoard, switchPath } from "./board-switch";

const rows = [{ board: { id: "a" }, role: "owner" }, { board: { id: "b" }, role: "editor" }];

describe("pickBoard", () => {
  it("takes the board the cookie names when the user is on it", () => {
    expect(pickBoard(rows, "b")?.board.id).toBe("b");
  });

  it("falls back to the first board for a board the user isn't on, or no cookie", () => {
    expect(pickBoard(rows, "someone-elses")?.board.id).toBe("a");
    expect(pickBoard(rows, undefined)?.board.id).toBe("a");
    expect(pickBoard(rows, "")?.board.id).toBe("a");
  });

  it("picks nothing for someone on no board, whatever the cookie says", () => {
    expect(pickBoard([], "a")).toBeUndefined();
  });
});

describe("staleBoard", () => {
  it("lets a change through only for the current board", () => {
    expect(staleBoard("a", "a", ["a", "b"])).toBeNull();
  });

  it("says a board you're on was switched away from in another tab", () => {
    expect(staleBoard("b", "a", ["a", "b"])).toMatch(/switched boards in another tab/);
  });

  it("says you're off a board you aren't on, or for anything that isn't a board id", () => {
    for (const sent of ["c", "", null, undefined, 42, { id: "a" }]) expect(staleBoard(sent, "a", ["a", "b"])).toMatch(/not on this board’s team/);
  });
});

describe("switchPath", () => {
  it("stays on the same section", () => {
    expect(switchPath("/admin/requests")).toBe("/admin/requests");
    expect(switchPath("/admin/roadmap")).toBe("/admin/roadmap");
    expect(switchPath("/admin/changelog")).toBe("/admin/changelog");
    expect(switchPath("/admin/settings")).toBe("/admin/settings");
  });

  it("leaves a page about one post for its section's list", () => {
    expect(switchPath("/admin/changelog/3f0c1c7e-1111-4a4a-9999-000000000000")).toBe("/admin/changelog");
    expect(switchPath("/admin/changelog/new")).toBe("/admin/changelog");
  });

  it("goes to Requests from anywhere else", () => {
    expect(switchPath("/admin")).toBe("/admin/requests");
    expect(switchPath("/admin/health")).toBe("/admin/requests");
    expect(switchPath("/start")).toBe("/admin/requests");
    expect(switchPath("/settings")).toBe("/admin/requests");
  });
});

describe("publicHost", () => {
  it("shows a subdomain or custom domain without the scheme", () => {
    expect(publicHost("https://harbor.ductmap.app", "https://ductmap.com")).toBe("harbor.ductmap.app");
    expect(publicHost("http://harbor.ductmap.app.localhost:3061", "http://ductmap.localhost:3061")).toBe("harbor.ductmap.app.localhost:3061");
    expect(publicHost("https://roadmap.harbor.app", "https://ductmap.com")).toBe("roadmap.harbor.app");
  });

  it("reads `/` as the instance's own address", () => {
    expect(publicHost("/", "https://roadmap.example.com")).toBe("roadmap.example.com");
  });
});

describe("boardInitial", () => {
  it("takes the first letter or digit, upper case", () => {
    expect(boardInitial("harbor")).toBe("H");
    expect(boardInitial("  (beta) Lantern")).toBe("B");
    expect(boardInitial("42 Labs")).toBe("4");
    expect(boardInitial("élan")).toBe("É");
  });

  it("falls back to a question mark", () => {
    expect(boardInitial("")).toBe("?");
    expect(boardInitial("🚀")).toBe("?");
  });
});
