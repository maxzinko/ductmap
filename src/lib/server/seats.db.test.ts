/**
 * Database tests for Free's seat limit (src/lib/server/seats.ts), which invites and both undos check. They run
 * only when TEST_DATABASE_URL points at a throwaway Postgres with the migrations applied (`npm run test:db`).
 */
import { beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;

describe.runIf(!!url)("seat limit (database)", () => {
  let db: typeof import("@/db")["db"];
  let schema: typeof import("@/db")["schema"];
  let seatProblem: typeof import("./seats")["seatProblem"];

  beforeAll(async () => {
    ({ db, schema } = await import("@/db"));
    ({ seatProblem } = await import("./seats"));
  });

  const unique = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

  async function team(members: number, invites: string[]) {
    const [board] = await db.insert(schema.boards).values({ slug: unique(), name: "Harbor", plan: "free" }).returning();
    for (let i = 0; i < members; i++) {
      const [u] = await db.insert(schema.users).values({ name: `P${i}`, email: `${unique()}@example.com`, emailVerified: true }).returning();
      await db.insert(schema.members).values({ boardId: board.id, userId: u.id, role: i === 0 ? "owner" : "editor" });
    }
    for (const email of invites) {
      await db.insert(schema.invites).values({ boardId: board.id, email, role: "editor", tokenHash: unique(), expiresAt: new Date(Date.now() + 86_400_000) });
    }
    return board.id;
  }

  it("lets new invites in up to five people, invites included", async () => {
    const id = await team(3, ["a@example.com"]);
    expect(await seatProblem(id, { emails: ["b@example.com"] })).toBeNull();
    expect(await seatProblem(id, { emails: ["b@example.com", "c@example.com"] })).toMatch(/room for 1 more/);
  });

  it("always lets an open invite be sent again", async () => {
    const id = await team(4, ["a@example.com"]);
    expect(await seatProblem(id, { emails: ["A@example.com"] })).toBeNull();
    expect(await seatProblem(id, { emails: ["new@example.com"] })).toMatch(/team is full/);
  });

  it("refuses an undo that would bring a sixth person back, and allows it with room", async () => {
    expect(await seatProblem(await team(5, []), { extra: 1 })).toMatch(/can’t come back/);
    expect(await seatProblem(await team(4, []), { extra: 1 })).toBeNull();
  });

  it("never asks anyone to leave: a team already over the limit only can't grow", async () => {
    const id = await team(7, []);
    expect(await seatProblem(id, {})).toBeNull();
    expect(await seatProblem(id, { emails: ["x@example.com"] })).toMatch(/team is full/);
  });
});
