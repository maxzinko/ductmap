/**
 * Database tests for Settings → Data → Delete (src/app/admin/settings/actions.ts → deleteBoard): where the owner goes
 * next, and whether they stay signed in. The cloud keeps the account signed in and shows /deleted; a self-hosted
 * instance signs the browser out, and goes back to first-run setup once its last board is gone.
 * They run only when TEST_DATABASE_URL points at a throwaway Postgres with the migrations applied (`npm run test:db`
 * makes one), and are skipped otherwise.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { TeamUser } from "./session";

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;
process.env.AUTH_SECRET ??= "delete-board-db-test-secret-0123456789";

// The request: who is signed in, the cookies the action sets, and whether it signed the browser out.
const request = vi.hoisted(() => ({
  user: null as TeamUser | null,
  set: new Map<string, { value: string; options: Record<string, unknown> }>(),
  deleted: [] as string[],
  signedOut: 0,
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => undefined,
    set: (name: string, value: string, options: Record<string, unknown> = {}) => void request.set.set(name, { value, options }),
    delete: (name: string) => void request.deleted.push(name),
  }),
  headers: async () => new Headers(),
}));
vi.mock("next/cache", () => ({ updateTag: () => {}, revalidateTag: () => {} }));
// `after` needs a live request; the work it schedules (closing subscriptions, releasing domains) has its own tests.
vi.mock("next/server", async (real) => ({ ...(await real<typeof import("next/server")>()), after: () => {} }));
vi.mock("./session", async (real) => ({ ...(await real<typeof import("./session")>()), currentUser: async () => request.user }));
vi.mock("./auth", async (real) => ({
  ...(await real<typeof import("./auth")>()),
  getAuth: async () => ({ api: { signOut: async () => void request.signedOut++ } }),
}));

describe.runIf(!!url)("deleting a board (database)", () => {
  let db: typeof import("@/db")["db"];
  let schema: typeof import("@/db")["schema"];
  let S: typeof import("@/app/admin/settings/actions");
  let D: typeof import("drizzle-orm");
  let readDeleted: typeof import("@/lib/deleted-board")["readDeleted"];
  const env = { mode: process.env.DUCTMAP_MODE, root: process.env.ROOT_DOMAIN, app: process.env.APP_URL };

  const unique = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

  async function user(name: string): Promise<TeamUser> {
    const [u] = await db.insert(schema.users).values({ name, email: `${unique()}@example.com`, emailVerified: true }).returning();
    return { id: u.id, email: u.email, name: u.name, image: null };
  }
  async function board(name: string, member: TeamUser, role: "owner" | "admin" | "editor" = "owner") {
    const { DEFAULT_STATUSES } = await import("@/db/defaults");
    const [b] = await db.insert(schema.boards).values({ slug: unique(), name }).returning();
    await db.insert(schema.statuses).values(DEFAULT_STATUSES.map((s, position) => ({ boardId: b.id, position, ...s })));
    await db.insert(schema.members).values({ boardId: b.id, userId: member.id, role });
    return b;
  }
  const gone = async (id: string) => !(await db.query.boards.findFirst({ where: (b, { eq }) => eq(b.id, id) }));
  const flash = () => readDeleted(request.set.get("ductmap.deleted")?.value);

  function as(u: TeamUser, mode: "cloud" | "self") {
    request.user = u;
    request.set.clear();
    request.deleted = [];
    request.signedOut = 0;
    process.env.DUCTMAP_MODE = mode;
  }

  beforeAll(async () => {
    process.env.ROOT_DOMAIN = "ductmap.app";
    process.env.APP_URL = "https://ductmap.com";
    ({ db, schema } = await import("@/db"));
    S = await import("@/app/admin/settings/actions");
    D = await import("drizzle-orm");
    ({ readDeleted } = await import("@/lib/deleted-board"));
  });

  afterEach(() => {
    if (env.mode === undefined) delete process.env.DUCTMAP_MODE;
    else process.env.DUCTMAP_MODE = env.mode;
  });

  afterAll(async () => {
    for (const [k, v] of [["ROOT_DOMAIN", env.root], ["APP_URL", env.app]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    // The self-hosted case put the instance back to first-run setup; later files expect it set up.
    await db.update(schema.instance).set({ setupCompletedAt: new Date(), setupTokenHash: null });
  });

  /* ---------- the cloud ---------- */

  it("keeps a cloud owner with other boards signed in, and shows them what went", async () => {
    const maya = await user("Maya");
    const harbor = await board("Harbor", maya);
    const lantern = await board("Lantern", maya, "editor");
    await db.insert(schema.boardDomains).values({ boardId: harbor.id, host: "roadmap.harbor.app", token: unique() });
    await db.update(schema.boards).set({ customDomain: "roadmap.harbor.app" }).where(D.eq(schema.boards.id, harbor.id));
    as(maya, "cloud");

    expect(await S.deleteBoard(harbor.id, harbor.slug.toUpperCase())).toEqual({ ok: true, next: "/deleted" });
    expect(await gone(harbor.id)).toBe(true);
    expect(await gone(lantern.id)).toBe(false);
    expect(request.signedOut).toBe(0);
    expect(await db.query.users.findFirst({ where: (u, { eq }) => eq(u.id, maya.id) })).toBeTruthy();

    // What /deleted shows: the name, the free link (not the custom domain), the domain that was let go, no subscription.
    expect(flash()).toEqual({ name: "Harbor", host: `${harbor.slug}.ductmap.app`, domain: "roadmap.harbor.app", pro: false });
    expect(request.set.get("ductmap.deleted")?.options).toMatchObject({ path: "/deleted", httpOnly: true, secure: true, sameSite: "lax" });
    expect(Number(request.set.get("ductmap.deleted")?.options.maxAge)).toBeLessThanOrEqual(15 * 60);
  });

  it("keeps a cloud owner signed in after their last board too, so a new board needs no sign-up", async () => {
    const sam = await user("Sam");
    const only = await board("Sam's only board", sam);
    as(sam, "cloud");

    expect(await S.deleteBoard(only.id, only.slug)).toEqual({ ok: true, next: "/deleted" });
    expect(await gone(only.id)).toBe(true);
    expect(request.signedOut).toBe(0);
    expect(await db.query.users.findFirst({ where: (u, { eq }) => eq(u.id, sam.id) })).toBeTruthy();
    expect(flash()).toEqual({ name: "Sam's only board", host: `${only.slug}.ductmap.app`, domain: null, pro: false });
    // The cloud has no setup to go back to.
    expect(request.deleted).toEqual([]);
  });

  it("leaves the board alone, and sets nothing, when the typed name doesn't match", async () => {
    const robin = await user("Robin");
    const beacon = await board("Beacon", robin);
    as(robin, "cloud");
    expect(await S.deleteBoard(beacon.id, "beacon-ish")).toMatchObject({ ok: false });
    expect(await gone(beacon.id)).toBe(false);
    expect(request.set.size).toBe(0);
  });

  /* ---------- self-hosted: as before ---------- */

  it("signs a self-hosted owner out and goes to sign-in while another board is left", async () => {
    const ana = await user("Ana");
    const first = await board("First", ana);
    await board("Second", ana);
    as(ana, "self");

    expect(await S.deleteBoard(first.id, first.slug)).toEqual({ ok: true, next: "/admin" });
    expect(await gone(first.id)).toBe(true);
    expect(request.signedOut).toBe(1);
    expect(request.set.has("ductmap.deleted")).toBe(false);
  });

  it("sends a self-hosted instance back to first-run setup when its only board goes", async () => {
    // Only this board is left on the instance (earlier tests' boards go first). This empties the shared test database,
    // which is safe only because scripts/test-db.sh runs the DB test files one at a time.
    await db.delete(schema.boards);
    await db.update(schema.instance).set({ setupCompletedAt: new Date() });
    const lee = await user("Lee");
    const teammate = await user("Teammate");
    const only = await board("Only", lee);
    await db.insert(schema.members).values({ boardId: only.id, userId: teammate.id, role: "editor" });
    as(lee, "self");

    expect(await S.deleteBoard(only.id, only.slug)).toEqual({ ok: true, next: "/setup" });
    expect(await db.query.boards.findFirst()).toBeUndefined();
    const inst = await db.query.instance.findFirst();
    expect(inst?.setupCompletedAt).toBeNull();
    expect(inst?.setupTokenHash).toBeTruthy();
    // The team's accounts go with it, the browser is signed out, and no "board deleted" screen is set up.
    for (const u of [lee, teammate]) expect(await db.query.users.findFirst({ where: (x, { eq }) => eq(x.id, u.id) })).toBeUndefined();
    expect(request.signedOut).toBe(1);
    expect(request.deleted).toContain("ductmap_setup");
    expect(request.set.has("ductmap.deleted")).toBe(false);
  });
});
