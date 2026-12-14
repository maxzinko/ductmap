import "server-only";
import { randomBytes } from "node:crypto";
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { settingsWithDefaults, type BoardSettings } from "@/db/schema";
import { AI_DEFAULTS, daysLeft, showWebsite, type AiFlags, type Work } from "@/components/admin/settings/model";
import type { Tone } from "@/lib/view";
import { boardSettings, publicUrl, type AdminScope, type Board } from "./admin";
import { badgeSetting } from "@/lib/badge";
import { listKeys, mcpUrl } from "./agents";
import { billingOn, billingView } from "./billing";
import { VERSION } from "./checks";
import { domainView } from "./domains";
import { appUrl, emailConfig, extras, mode, type Source } from "./instance";
import { sha256 } from "./secrets";

/**
 * Reads for Settings (prototypes/34): the editable snapshot the Save bar compares against, the team, and what the
 * screen shows around them. Nothing secret leaves here: SMTP passwords and the Gemini key come back as "set or not".
 */

/** Settings keys this screen adds to `boards.settings`; missing ones fall back to these. */
type Extra = { badge?: boolean; ai?: Partial<AiFlags> };

export function aiFlags(board: Board): AiFlags {
  return { ...AI_DEFAULTS, ...((board.settings as Extra | null)?.ai ?? {}) };
}

export const badgeOn = (board: Pick<Board, "plan" | "settings">) => badgeSetting(board);

/**
 * The working copy's starting point: what's saved now. Pass a transaction as `q` to read inside it, and
 * `{ smtp: false }` to leave the email server out (null): then the instance's SMTP password isn't even decrypted.
 */
export async function savedWork(board: Board, q: Pick<typeof db, "select"> = db, opts: { smtp?: boolean } = {}): Promise<Work> {
  const s = boardSettings(board);
  const withSmtp = opts.smtp !== false && mode() === "self";
  const [statuses, areas, mail] = await Promise.all([
    q.select().from(schema.statuses).where(eq(schema.statuses.boardId, board.id)).orderBy(asc(schema.statuses.position)),
    q.select().from(schema.areas).where(eq(schema.areas.boardId, board.id)).orderBy(asc(schema.areas.position), asc(schema.areas.name)),
    withSmtp ? emailConfig() : null,
  ]);
  const smtp = mail && mail.source !== "env" ? mail.smtp : null;
  return {
    general: {
      name: board.name,
      tagline: board.tagline ?? "",
      website: showWebsite(board.websiteUrl),
      logoUrl: board.logoUrl,
      color: board.brandColor,
      badge: badgeOn(board),
      sections: s.sections,
    },
    statuses: statuses.map((st) => ({ id: st.id, kind: st.kind, label: st.label, description: st.description ?? "", color: st.color, hidden: st.hidden })),
    display: { showBugs: s.showBugs, showVotes: s.showVotes, showFilterCounts: s.showFilterCounts },
    areas: { list: areas.map((a) => ({ id: a.id, name: a.name })), show: s.showAreas },
    requests: { ...s.requests, declineTemplates: s.requests.declineTemplates.map((t) => ({ name: t.name, body: t.body })) },
    changelog: { digest: s.changelog.digest, emailFooter: s.emailFooter, defaultArt: s.changelog.defaultArt },
    ai: { ...aiFlags(board), key: "", removeKey: false },
    smtp:
      withSmtp && mail?.source !== "env"
        ? {
            host: smtp?.host ?? "",
            port: String(smtp?.port ?? 587),
            security: smtp?.security ?? "starttls",
            user: smtp?.user ?? "",
            password: "",
            from: smtp?.from ?? "",
          }
        : null,
  };
}

export type Member = { userId: string; name: string; email: string; image: string | null; role: "owner" | "admin" | "editor"; you: boolean };
export type InviteRow = { id: string; email: string; role: "admin" | "editor"; invitedBy: string | null; sentAt: string; expiresAt: string; expired: boolean };

export async function team(scope: AdminScope): Promise<{ members: Member[]; invites: InviteRow[] }> {
  const [members, invites] = await Promise.all([
    db
      .select({ userId: schema.users.id, name: schema.users.name, email: schema.users.email, image: schema.users.image, role: schema.members.role })
      .from(schema.members)
      .innerJoin(schema.users, eq(schema.users.id, schema.members.userId))
      .where(eq(schema.members.boardId, scope.board.id))
      .orderBy(sql`case ${schema.members.role} when 'owner' then 0 when 'admin' then 1 else 2 end`, asc(schema.members.createdAt)),
    db
      .select({ invite: schema.invites, by: schema.users.name })
      .from(schema.invites)
      .leftJoin(schema.users, eq(schema.users.id, schema.invites.invitedById))
      .where(and(eq(schema.invites.boardId, scope.board.id), isNull(schema.invites.acceptedAt)))
      .orderBy(desc(schema.invites.createdAt)),
  ]);
  const now = Date.now();
  return {
    members: members.map((m) => ({ ...m, you: m.userId === scope.user.id })),
    invites: invites.map(({ invite: i, by }) => ({
      id: i.id,
      email: i.email,
      role: i.role === "admin" ? "admin" : "editor",
      invitedBy: by,
      sentAt: i.createdAt.toISOString(),
      expiresAt: i.expiresAt.toISOString(),
      expired: i.expiresAt.getTime() <= now,
    })),
  };
}

/** Everything the Settings screen needs. */
export async function settingsData(scope: AdminScope) {
  const { board } = scope;
  const [work, people, areaUse, counts, mail, ex, keys, billing, domain] = await Promise.all([
    savedWork(board),
    team(scope),
    db
      .select({ areaId: schema.items.areaId, n: count() })
      .from(schema.items)
      .where(and(eq(schema.items.boardId, board.id), isNotNull(schema.items.areaId)))
      .groupBy(schema.items.areaId),
    boardCounts(board.id),
    mode() === "self" ? emailConfig() : null,
    mode() === "self" ? extras() : null,
    listKeys(board.id),
    billingOn() ? billingView(board) : null,
    mode() === "cloud" ? domainView(board) : null,
  ]);
  const url = publicAddress(board);
  return {
    mode: mode(),
    plan: board.plan,
    role: scope.role,
    me: { id: scope.user.id, name: scope.user.name, email: scope.user.email },
    board: { name: board.name, slug: board.slug },
    publicUrl: url,
    host: new URL(url).host,
    version: VERSION,
    saved: work,
    areaUse: Object.fromEntries(areaUse.map((a) => [a.areaId!, a.n])) as Record<string, number>,
    counts,
    statusTones: work.statuses.map((s) => s.color) as Tone[],
    gemini: { source: (ex?.gemini?.source ?? null) as Source | null },
    smtp: mail
      ? {
          source: mail.source,
          hasPassword: !!mail.smtp?.password,
          env: mail.source === "env" && mail.smtp ? { host: mail.smtp.host, port: mail.smtp.port, from: mail.smtp.from } : null,
        }
      : null,
    team: people,
    agents: { keys, url: mcpUrl() },
    /** Cloud with billing set up only (src/lib/server/billing.ts). */
    billing,
    /** Cloud only: the free link and the custom domain (src/lib/server/domains.ts). */
    domain,
  };
}

export type SettingsData = Awaited<ReturnType<typeof settingsData>>;

/** The page's absolute address: the board's domain, or this instance's APP_URL when self-hosted. */
export function publicAddress(board: Pick<Board, "slug" | "customDomain">) {
  const u = publicUrl(board);
  return u.startsWith("http") ? u : appUrl();
}

async function boardCounts(boardId: string) {
  const n = async (table: typeof schema.items | typeof schema.requests | typeof schema.posts, extra?: ReturnType<typeof eq>) => {
    const [row] = await db
      .select({ n: count() })
      .from(table)
      .where(extra ? and(eq(table.boardId, boardId), extra) : eq(table.boardId, boardId));
    return row?.n ?? 0;
  };
  const [items, requests, posts, subs] = await Promise.all([
    n(schema.items),
    n(schema.requests),
    n(schema.posts),
    db
      .select({ n: count() })
      .from(schema.subscriptions)
      .where(and(eq(schema.subscriptions.boardId, boardId), ne(schema.subscriptions.changelog, "never"), isNull(schema.subscriptions.unsubscribedAt))),
  ]);
  return { items, requests, posts, subscribers: subs[0]?.n ?? 0 };
}

/* ---------- invites ---------- */

/** A fresh invite token: 32 random bytes for the link, and the SHA-256 that's stored. */
export function newInviteToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: sha256(token) };
}

export const inviteUrl = (token: string) => `${appUrl()}/invite/${token}`;

/** The invite a link's token belongs to, with what the invite page shows. Null for a token that matches nothing, or a suspended board's. */
export async function inviteByToken(token: string) {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const [row] = await db
    .select({ invite: schema.invites, board: schema.boards, byName: schema.users.name, byEmail: schema.users.email, byId: schema.users.id })
    .from(schema.invites)
    .innerJoin(schema.boards, eq(schema.boards.id, schema.invites.boardId))
    .leftJoin(schema.users, eq(schema.users.id, schema.invites.invitedById))
    .where(eq(schema.invites.tokenHash, sha256(token)))
    .limit(1);
  // A suspended board's invite page doesn't show it: the link just doesn't work (acceptInvite refuses it too).
  if (!row || row.board.suspendedAt) return null;
  const byRole = row.byId
    ? (
        await db
          .select({ role: schema.members.role })
          .from(schema.members)
          .where(and(eq(schema.members.boardId, row.board.id), eq(schema.members.userId, row.byId)))
      )[0]?.role ?? null
    : null;
  const [hasAccount] = await db.select({ id: schema.users.id }).from(schema.users).where(sql`lower(${schema.users.email}) = ${row.invite.email.toLowerCase()}`);
  const tones = (
    await db.select({ color: schema.statuses.color }).from(schema.statuses).where(eq(schema.statuses.boardId, row.board.id)).orderBy(asc(schema.statuses.position))
  ).map((s) => s.color as Tone);
  return {
    email: row.invite.email,
    role: row.invite.role,
    expired: row.invite.expiresAt.getTime() <= Date.now(),
    expiresIn: daysLeft(row.invite.expiresAt, new Date()),
    acceptedAt: row.invite.acceptedAt,
    board: { name: row.board.name, logoUrl: row.board.logoUrl, brandColor: row.board.brandColor, tones },
    by: row.byName ? { name: row.byName, email: row.byEmail!, role: byRole } : null,
    hasAccount: !!hasAccount,
  };
}

/* ---------- export ---------- */

/** Everything on a board as one JSON document (Settings → Data → Export). No secrets, no tokens. */
export async function exportBoard(board: Board) {
  const id = board.id;
  const by = <T extends { boardId: unknown }>(t: T) => eq((t as unknown as typeof schema.items).boardId, id);
  const [statuses, areas, items, requests, votes, visitors, subscriptions, posts, members, invites, activity] = await Promise.all([
    db.select().from(schema.statuses).where(by(schema.statuses)).orderBy(asc(schema.statuses.position)),
    db.select().from(schema.areas).where(by(schema.areas)).orderBy(asc(schema.areas.position)),
    db.select().from(schema.items).where(by(schema.items)).orderBy(asc(schema.items.createdAt)),
    db.select().from(schema.requests).where(by(schema.requests)).orderBy(asc(schema.requests.createdAt)),
    db
      .select({
        visitorId: schema.votes.visitorId,
        requestId: schema.votes.requestId,
        itemId: schema.votes.itemId,
        confirmed: schema.votes.confirmed,
        createdAt: schema.votes.createdAt,
      })
      .from(schema.votes)
      .where(by(schema.votes)),
    db.select().from(schema.visitors).where(by(schema.visitors)),
    db.select().from(schema.subscriptions).where(by(schema.subscriptions)),
    db.select().from(schema.posts).where(by(schema.posts)).orderBy(asc(schema.posts.createdAt)),
    db
      .select({ name: schema.users.name, email: schema.users.email, role: schema.members.role, joinedAt: schema.members.createdAt })
      .from(schema.members)
      .innerJoin(schema.users, eq(schema.users.id, schema.members.userId))
      .where(eq(schema.members.boardId, id)),
    db
      .select({ email: schema.invites.email, role: schema.invites.role, expiresAt: schema.invites.expiresAt, createdAt: schema.invites.createdAt })
      .from(schema.invites)
      .where(and(eq(schema.invites.boardId, id), isNull(schema.invites.acceptedAt))),
    db.select().from(schema.activity).where(by(schema.activity)).orderBy(asc(schema.activity.createdAt)),
  ]);
  const postIds = posts.map((p) => p.id);
  const postItems = postIds.length ? await db.select().from(schema.postItems).where(inArray(schema.postItems.postId, postIds)) : [];
  return {
    format: "ductmap-export",
    version: 1,
    app: VERSION,
    exportedAt: new Date().toISOString(),
    board: { ...board, settings: settingsWithDefaults(board.settings as Partial<BoardSettings>) },
    statuses,
    areas,
    items,
    requests,
    votes,
    visitors,
    subscriptions,
    posts,
    postItems,
    team: members,
    invites,
    activity,
  };
}
