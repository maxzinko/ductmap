import "server-only";
import { randomBytes } from "node:crypto";
import { and, asc, count, eq, gte, inArray, isNotNull, isNull, lt, lte, ne, or } from "drizzle-orm";
import { revalidateTag } from "next/cache";
import { db, schema } from "@/db";
import {
  BREAK_AFTER,
  challengeName,
  challengeValue,
  checksOut,
  dnsRecords,
  NOTIFY_COOLDOWN_MS,
  nextCheckIn,
  nextStatus,
  normaliseDomain,
  reasonFor,
  UNPROVEN_DAYS,
  apexOf,
  type DnsRecord,
  type DomainStatus,
  type Observation,
  type ProjectDomain,
} from "@/lib/domains";
import { forgetHosts } from "@/lib/host-cache";
import { subdomainUrl } from "./admin";
import { alertEmail } from "./billing";
import { domainAlertEmail, domainEmail, type DomainNews } from "./emails";
import { appUrl, mode } from "./instance";
import { LIMITS } from "./limits";
import { enqueue } from "./outbox";
import { vercel, VercelError, vercelOn, withDeadline } from "./vercel";

/**
 * Custom domains for Ductmap Cloud (Settings → Domain). The board's domain is added to the app's own Vercel project
 * (./vercel.ts), which issues the HTTPS certificate; the status rules are src/lib/domains.ts.
 *
 * - A domain is a `board_domains` row. `boards.customDomain` is set only while it's live, and that's the column the
 *   host lookup, links, emails and the feed read: a domain that isn't live never shows a board.
 * - Ownership: pointing a domain at Vercel proves nothing (every board shares the project, and a dangling CNAME left
 *   from an old board still points there). So each row has a random token that must show up in the TXT record
 *   `_ductmap-challenge.<host>`, looked up by us. Until it does, the domain is never added to Vercel; several boards
 *   may wait on one host, and the first to prove it lets the others go (their owners hear why). Unproven for 7 days
 *   and it's let go. A live domain's TXT record is looked up on every check too. The operator's other domains are
 *   safe the same way (nobody else can write their TXT records); DOMAIN_DENYLIST keeps them out altogether.
 * - One check per domain at a time: a check holds the row (`checkingUntil`) from before its first outside call until
 *   it writes what it found; a second check meanwhile (the cron and "Check now") just returns.
 * - Only domains we added are ours on Vercel: `addedAt` is stamped before asking Vercel ("adding") and `confirmedAt`
 *   once it said yes ("added"). A domain on the project we never asked for is refused, never adopted. Only an added
 *   domain is ever taken off Vercel; one still being added waits for the check that's adding it.
 * - Adding checks it at once; after that the background jobs check what's due (`domainJobs`). Owners get an email
 *   when it goes live and when it breaks (src/lib/domains.ts `NOTIFY_COOLDOWN_MS`).
 * - Letting go of one (removed, displaced, expired, the board back on Free, the board deleted) detaches the row
 *   (`boardId` null) in the database first, then takes the domain off Vercel; the jobs finish what fails.
 * - Vercel refusing our token, team or project raises an alert to the operator (once a day), and owners see
 *   "temporarily unavailable" meanwhile.
 *
 * Off unless the cloud has VERCEL_API_TOKEN and VERCEL_PROJECT_ID. Self-hosted boards live on APP_URL's host.
 */

export const domainsOn = () => mode() === "cloud" && vercelOn();

/** Custom domains come with Pro (its trial included), whether billing is on or not. */
export const domainAllowed = (board: { plan: string }) => board.plan === "paid";

/** A sentence for the page. */
export class DomainError extends Error {}

const UNAVAILABLE = "Custom domains are temporarily unavailable. We’ve been told and are on it.";
const PAID_ONLY = "Custom domains come with Pro.";

type Row = typeof schema.boardDomains.$inferSelect;
type Board = Pick<typeof schema.boards.$inferSelect, "id" | "slug" | "plan">;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Hosts that are Ductmap's (the app's and the boards' root), and the operator's deny list. */
const ownHosts = () => [new URL(appUrl()).hostname, process.env.ROOT_DOMAIN ?? ""];
const denyList = () => (process.env.DOMAIN_DENYLIST ?? "").split(",");

const freeHost = (slug: string) => new URL(subdomainUrl(slug)).host;
const settingsUrl = () => `${appUrl()}/admin/settings#domain`;
const minutes = (n: number, now: Date) => new Date(now.getTime() + n * 60_000);
const DAY_MS = 86_400_000;

/** How long a check may hold a row; a check that died lets go by then. */
const LEASE_MS = 2 * 60_000;

/** What Settings → Domain shows. */
export type DomainView = {
  on: boolean;
  allowed: boolean;
  free: string;
  custom: { host: string; zone: string; status: DomainStatus; reason: string | null; records: DnsRecord[]; checkedAt: string | null } | null;
};

/** The zone the records go in, from the records shown: the host minus the CNAME's name (the host itself for an A record). */
function zoneOf(host: string, records: DnsRecord[]) {
  const main = records.find((r) => r.type !== "TXT");
  if (!main) return apexOf(host);
  return main.name === "@" ? host : host.slice(main.name.length + 1);
}

export async function domainView(board: Board): Promise<DomainView> {
  const row = await db.query.boardDomains.findFirst({ where: eq(schema.boardDomains.boardId, board.id) });
  const records = row ? (row.records.length ? row.records : dnsRecords(row.host, null, null, row.token)) : [];
  return {
    on: domainsOn(),
    allowed: domainAllowed(board),
    free: freeHost(board.slug),
    custom: row
      ? { host: row.host, zone: zoneOf(row.host, records), status: row.status, reason: row.reason, records, checkedAt: row.checkedAt?.toISOString() ?? null }
      : null,
  };
}

/**
 * Refreshes what's cached for the board and the hosts: the page cache, and this process's proxy (the custom host and
 * the board's free link, which may redirect to it). Proxies elsewhere forget within 15 seconds (src/lib/host-cache.ts).
 */
async function expire(boardId: string | null, ...hosts: string[]) {
  const all = [...hosts];
  if (boardId) {
    const b = await db.query.boards.findFirst({ where: eq(schema.boards.id, boardId), columns: { slug: true } }).catch(() => undefined);
    if (b) all.push(freeHost(b.slug));
  }
  forgetHosts(...all);
  try {
    if (boardId) revalidateTag(`board:${boardId}`, { expire: 0 });
    for (const h of hosts) revalidateTag(`host:${h}`, { expire: 0 });
  } catch {
    // Outside a request (a script or a test) there's no cache to refresh.
  }
}

const isUniqueViolation = (error: unknown) => {
  const e = error as { code?: string; cause?: { code?: string } };
  return (e?.code ?? e?.cause?.code) === "23505";
};
const isConfig = (error: unknown) => error instanceof VercelError && error.kind === "config";
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Our Vercel setup is wrong (token, team, project, payment): logged, and the operator emailed, once a day. */
async function configAlert(error: unknown, now = new Date()) {
  const detail = `Vercel refused a custom domain request: ${message(error)}${error instanceof VercelError ? ` (HTTP ${error.status}${error.code ? `, ${error.code}` : ""})` : ""}`;
  await operatorAlert("config", detail, now);
}

/** Logs `detail` and emails it to the operator, at most once a day per `kind`. */
async function operatorAlert(kind: "config" | "release" | "outside", detail: string, now: Date, hint?: string) {
  console.error(`[ductmap] ${detail}`);
  await db.transaction(async (tx) => {
    const made = await tx
      .insert(schema.billingAlerts)
      .values({ key: `domains:${kind}:${now.toISOString().slice(0, 10)}`, reason: `domains_${kind}` })
      .onConflictDoNothing()
      .returning({ id: schema.billingAlerts.id });
    if (made.length) await enqueue({ ...domainAlertEmail(detail, hint), to: alertEmail(), kind: "domain_alert" }, tx);
  });
}

/**
 * At most 10 tries at adding a domain an hour per board and 20 per person, refused ones included, so nobody churns
 * Vercel or our DNS lookups through us. Counted before anything else is looked at.
 */
export const ADDS_PER_BOARD = LIMITS.domainAddsPerBoard;
export const ADDS_PER_PERSON = LIMITS.domainAddsPerPerson;
async function addLimit(boardId: string, userId: string | null, now: Date) {
  const since = new Date(now.getTime() - 3600_000);
  const [b] = await db
    .select({ n: count() })
    .from(schema.domainChanges)
    .where(and(eq(schema.domainChanges.boardId, boardId), gte(schema.domainChanges.createdAt, since)));
  const [u] = userId
    ? await db
        .select({ n: count() })
        .from(schema.domainChanges)
        .where(and(eq(schema.domainChanges.userId, userId), gte(schema.domainChanges.createdAt, since)))
    : [{ n: 0 }];
  if ((b?.n ?? 0) >= ADDS_PER_BOARD || (u?.n ?? 0) >= ADDS_PER_PERSON) throw new DomainError("That’s a lot of domains in an hour. Try again later.");
  await db.insert(schema.domainChanges).values({ boardId, userId, createdAt: now });
}

/** Settings → Domain → Add: checks the domain and checks it once. Owners and admins (checked by the action). */
export async function addDomain(board: Board, input: string, now = new Date(), userId: string | null = null): Promise<DomainView> {
  if (!domainsOn()) throw new DomainError("Custom domains aren’t set up on this server.");
  if (!domainAllowed(board)) throw new DomainError(PAID_ONLY);
  await addLimit(board.id, userId, now);
  const checked = normaliseDomain(input, ownHosts(), denyList());
  if (!checked.ok) throw new DomainError(checked.error);
  const host = checked.host;

  const mine = await db.query.boardDomains.findFirst({ where: eq(schema.boardDomains.boardId, board.id) });
  if (mine) throw new DomainError(`Remove ${mine.host} first. A board has one custom domain.`);
  const rows = await db.select().from(schema.boardDomains).where(eq(schema.boardDomains.host, host));
  if (rows.some((r) => r.boardId && r.provenAt)) throw new DomainError("That domain is already connected to a board on Ductmap.");
  if (rows.some((r) => !r.boardId && r.addedAt)) throw new DomainError("That domain is being disconnected. Try again in about an hour.");
  const other = await db.query.boards.findFirst({ where: and(eq(schema.boards.customDomain, host), ne(schema.boards.id, board.id)), columns: { id: true } });
  if (other) throw new DomainError("That domain is already connected to a board on Ductmap.");

  let row: Row;
  try {
    [row] = await db
      .insert(schema.boardDomains)
      .values({ boardId: board.id, host, token: randomBytes(12).toString("hex"), unprovenSince: now, nextCheckAt: now, createdAt: now })
      .returning();
  } catch (error) {
    if (isUniqueViolation(error)) throw new DomainError("This board just got a domain. Reload the page.");
    throw error;
  }
  await withDeadline(Date.now() + 30_000, () => checkRow(row, now));
  return domainView(board);
}

/** Settings → Domain → Check now. At most every 10 seconds, and only for a board on Pro; returns what Settings shows. */
export async function checkDomainNow(board: Board, now = new Date()): Promise<DomainView> {
  const row = await db.query.boardDomains.findFirst({ where: eq(schema.boardDomains.boardId, board.id) });
  if (row && domainsOn() && domainAllowed(board) && (!row.checkedAt || now.getTime() - row.checkedAt.getTime() > 10_000)) {
    await withDeadline(Date.now() + 30_000, () => checkRow(row, now));
  }
  return domainView(board);
}

/** The row was let go (or is held by another check) while we looked: nothing to write. */
class Stale extends Error {}

/**
 * What a check found: an observation to move the status on, or a sentence to park the domain with for a while
 * (`breaks`: a live one breaks at once with it; `quiet`: without telling the owners).
 */
type Seen = { o: Observation; records: DnsRecord[]; vercelTxt: boolean } | { park: string; ms: number; records?: DnsRecord[]; breaks?: boolean; quiet?: boolean };

/** What DNS said about the token: whether it's there (null: not known), and since when DNS hasn't answered (null: it did). */
type Dns = { owned: boolean | null; silentSince: Date | null };

/** How long a proven domain keeps its proof while DNS doesn't answer for its TXT record. */
const SILENT_MS = 60 * 60_000;

/** Whether `row` is still held by the check that took `held`. */
const holds = (row: Row, held: Row) => !!row.boardId && row.boardId === held.boardId && row.checkingUntil?.getTime() === held.checkingUntil?.getTime();

/** Holds the row for one check, unless another check holds it now. Returns the row as it is, or null. */
async function take(row: Row, now: Date): Promise<Row | null> {
  if (!row.boardId) return null;
  const [held] = await db
    .update(schema.boardDomains)
    .set({ checkingUntil: new Date(now.getTime() + LEASE_MS) })
    .where(
      and(
        eq(schema.boardDomains.id, row.id),
        eq(schema.boardDomains.boardId, row.boardId),
        or(isNull(schema.boardDomains.checkingUntil), lte(schema.boardDomains.checkingUntil, now)),
      ),
    )
    .returning();
  return held ?? null;
}

/**
 * Looks at one domain and moves it on (src/lib/domains.ts `nextStatus`). The row is held for the check first (one
 * check per domain at a time); DNS and Vercel come next, outside any transaction; the result is written under the
 * row's lock, and only if the row is still the same board's and still held by this check. Nothing that didn't answer
 * concludes anything: the domain stays as it was and is tried again in 5 minutes (30 when it's our setup, which the
 * operator hears about). The one bound: DNS silent for an hour about a proven domain's token counts as the token gone.
 * Returns the new status, or null when nothing moved on.
 */
export async function checkRow(row: Row, now = new Date()): Promise<DomainStatus | null> {
  const held = await take(row, now);
  if (!held) return null;
  let cur = held;
  let seen: Seen | undefined;
  let dns: Dns | undefined;
  try {
    const [board] = await db.select({ plan: schema.boards.plan }).from(schema.boards).where(eq(schema.boards.id, held.boardId!));
    if (!board || !domainAllowed(board)) {
      seen = { park: PAID_ONLY, ms: 60 * 60_000, breaks: true, quiet: true };
    } else {
      const txt = await vercel().txt(challengeName(held.host));
      let owned: boolean;
      if (txt === null) {
        // DNS didn't answer (not "no such record"), which proves nothing. A proven domain keeps its proof through an
        // hour of that, a live or broken one standing or falling by Vercel and HTTPS meanwhile (a dropped zone fails
        // those too); after the hour the token counts as gone. Anything else just waits for an answer.
        const since = held.dnsSilentSince ?? now;
        const lapsed = !!held.provenAt && now.getTime() - since.getTime() >= SILENT_MS;
        dns = { owned: lapsed ? false : null, silentSince: since };
        if (!lapsed && !(held.provenAt && (held.status === "live" || held.status === "broken"))) throw new Error(`DNS didn't answer for ${challengeName(held.host)}`);
        owned = !lapsed;
      } else {
        owned = txt.includes(challengeValue(held.token));
        dns = { owned, silentSince: null };
      }
      if (owned && !held.provenAt) {
        const c = await claim(held, now);
        if (c === "stale") return null;
        if (c === "taken") seen = { park: "This domain is connected to another board on Ductmap. If it’s yours, disconnect it there first.", ms: 30 * 60_000 };
        else if (c === "leaving") seen = { park: "This domain is still being disconnected from another board. We’ll try again shortly.", ms: 60_000 };
        else cur = c;
      }
      seen ??= await look(cur, owned, now);
      // Without DNS's answer, the rest checking out isn't news: a live domain stays as it was, a broken one waits for
      // the token to be seen before it's live again.
      if (dns.owned === null && "o" in seen && checksOut(seen.o)) seen = { park: "", ms: 10 * 60_000 };
    }
  } catch (error) {
    if (error instanceof Stale) return null;
    const config = isConfig(error);
    if (config) await configAlert(error, now);
    else console.error(`[ductmap] Checking ${held.host} failed:`, message(error));
    seen = { park: config ? UNAVAILABLE : "", ms: (config ? 30 : 5) * 60_000 };
  } finally {
    // Let go of the row if the check ended without writing (a write lets go itself).
    if (!seen) await letCheckGo(held);
  }
  return write(cur, now, seen, dns);
}

async function letCheckGo(held: Row) {
  if (!held.checkingUntil) return;
  await db
    .update(schema.boardDomains)
    .set({ checkingUntil: null })
    .where(and(eq(schema.boardDomains.id, held.id), eq(schema.boardDomains.checkingUntil, held.checkingUntil)))
    .catch(() => {});
}

/**
 * The board proved the domain: it becomes the host's proven row, and other boards waiting on it (unproven) are let
 * go, their owners emailed. A row of theirs that's on Vercel from before (it lost its proof) passes that on, so the
 * domain isn't taken off and added again: the stamps say Ductmap asked Vercel for the host, whichever board's row did
 * (a refused add clears them, so a stale one isn't passed on). Refused while another board's proven row holds the
 * host, or while a let-go row's domain is still coming off Vercel.
 */
async function claim(held: Row, now: Date): Promise<Row | "stale" | "taken" | "leaving"> {
  let displaced: { boardId: string; host: string }[] = [];
  let result: Row | "stale" | "taken" | "leaving";
  try {
    result = await db.transaction(async (tx) => {
      const rows = await tx.select().from(schema.boardDomains).where(eq(schema.boardDomains.host, held.host)).for("update");
      const me = rows.find((r) => r.id === held.id);
      if (!me || !holds(me, held) || me.provenAt) return "stale" as const;
      if (rows.some((r) => r.id !== me.id && r.boardId && r.provenAt)) return "taken" as const;
      if (rows.some((r) => !r.boardId && r.addedAt)) return "leaving" as const;
      const others = rows.filter((r) => r.id !== me.id && r.boardId);
      const onVercel = me.addedAt ? null : others.find((r) => r.addedAt);
      const [mine] = await tx
        .update(schema.boardDomains)
        .set({
          provenAt: now,
          unprovenSince: null,
          dnsSilentSince: null,
          ...(onVercel && { addedAt: onVercel.addedAt, confirmedAt: onVercel.confirmedAt }),
        })
        .where(eq(schema.boardDomains.id, me.id))
        .returning();
      for (const o of others) {
        await tx
          .update(schema.boardDomains)
          .set({ boardId: null, addedAt: null, confirmedAt: null, nextCheckAt: new Date(0) })
          .where(eq(schema.boardDomains.id, o.id));
        await tx.update(schema.boards).set({ customDomain: null }).where(and(eq(schema.boards.id, o.boardId!), eq(schema.boards.customDomain, o.host)));
        await tellOwners(tx, o.boardId!, o.host, "displaced");
      }
      displaced = others.map((o) => ({ boardId: o.boardId!, host: o.host }));
      return mine;
    });
  } catch (error) {
    // Two boards proving the same host at once: the other one won.
    if (isUniqueViolation(error)) return "taken";
    throw error;
  }
  for (const d of displaced) await expire(d.boardId, d.host);
  return result;
}

/** Why Vercel won't take a domain, as a sentence for Settings. */
function refusalText(error: VercelError) {
  if (error.status === 403) return "Vercel won’t let us use that domain: it belongs to another Vercel account. Remove it there, or use a subdomain.";
  if (error.status === 409 || error.code === "domain_already_in_use") return "That domain is in use on another Vercel project. Remove it there first, then add it again here.";
  return "Vercel doesn’t accept that domain. Check the spelling, or try a subdomain like roadmap.yourapp.com.";
}

/** Whether the row is still attached to the board it was read with. */
async function attached(row: Row) {
  const now = await db.query.boardDomains.findFirst({ where: eq(schema.boardDomains.id, row.id), columns: { boardId: true } });
  return !!now?.boardId && now.boardId === row.boardId;
}

/**
 * Takes the host off Vercel unless another board's row has it there (or is adding it) now. False when Vercel said it
 * wasn't on the project, which a wrong project says too: the caller checks the project before believing it.
 */
async function removeIfUnused(host: string): Promise<boolean> {
  const inUse = await db.query.boardDomains.findFirst({
    where: and(eq(schema.boardDomains.host, host), isNotNull(schema.boardDomains.boardId), isNotNull(schema.boardDomains.addedAt)),
    columns: { id: true },
  });
  return inUse ? true : vercel().remove(host);
}

const NO_PROJECT = "The Vercel project isn’t there (check VERCEL_PROJECT_ID and VERCEL_TEAM_ID).";
const OUTSIDE = "That domain is already set up on this server’s hosting outside Ductmap, so it can’t be connected here.";

/** DNS and Vercel's view of one domain. Only a proven row whose token is in DNS now is ever added to Vercel. */
async function look(row: Row, owned: boolean, now: Date): Promise<Seen> {
  const api = vercel();
  // Nothing is added to Vercel. Vercel says nothing about a domain that isn't on the project (its DNS check answers
  // 404), so the records shown are its standard ones, which it keeps accepting once the domain is added.
  const waiting = async (): Promise<Seen> => ({
    o: { owned: false, verified: false, misconfigured: false, configuredBy: null, https: false },
    records: dnsRecords(row.host, null, null, row.token),
    vercelTxt: false,
  });
  if (!row.provenAt) return waiting();
  let domain: ProjectDomain | null = await api.get(row.host);
  if (!domain) {
    // Believed only once the project itself is there (a wrong project or team would look like every domain gone).
    if (!(await api.projectFound())) throw new VercelError(NO_PROJECT, 404, null, "config");
    // A live domain taken off Vercel (by hand) breaks at once; it's never quietly added back.
    if (row.status === "live" || row.status === "broken") {
      // Nothing of ours is on Vercel now: if the host turns up there later, it's someone else's (never adopted or removed).
      await dropStamps(row);
      return { o: { owned, verified: false, misconfigured: true, https: false, gone: true }, records: row.records, vercelTxt: false };
    }
    // Proven once, but the token is gone from DNS: nothing is added, and the proof lapses with this check.
    if (!owned) {
      await dropStamps(row);
      return waiting();
    }
    const added = await addToVercel(row, now);
    if ("refused" in added) return { park: added.refused, ms: DAY_MS };
    domain = added;
  } else if (!row.addedAt) {
    // On the project, but we never asked for it: set up by hand or by something else. Never adopted; a live one breaks.
    // Met again on a proven domain, it's for the operator: something outside Ductmap holds a domain a board has proved.
    if (owned && row.reason === OUTSIDE) {
      await operatorAlert(
        "outside",
        `${row.host} is on the Vercel project without Ductmap having added it, and a board has proved it's theirs.`,
        now,
        "If nothing else should serve it, take it off the Vercel project; the board's next daily check adds it for them.",
      );
    }
    return { park: OUTSIDE, ms: DAY_MS, breaks: true };
  } else if (!row.confirmedAt) {
    // We asked before and the answer was lost (or the check stopped): it's ours.
    await db
      .update(schema.boardDomains)
      .set({ confirmedAt: now })
      .where(and(eq(schema.boardDomains.id, row.id), eq(schema.boardDomains.addedAt, row.addedAt)));
  }
  if (!domain.verified) {
    const v = await api.verify(row.host);
    if (v?.verified) domain = { ...domain, verified: true, verification: [] };
  }
  // Vercel just said the domain is on the project; a DNS check that says otherwise concludes nothing (tried again soon).
  const config = await api.config(row.host);
  if (!config) throw new Error(`Vercel's DNS check doesn't know ${row.host}, which is on the project`);
  const https = owned && domain.verified && !config.misconfigured ? await api.probe(row.host) : false;
  return {
    o: { owned, verified: domain.verified, misconfigured: config.misconfigured, configuredBy: config.configuredBy, https },
    records: dnsRecords(row.host, domain, config, row.token),
    vercelTxt: !!domain.verification?.some((v) => v.type === "TXT"),
  };
}

/** Clears our add stamps once Vercel's project is known not to have the host, while this check still holds the row. */
async function dropStamps(row: Row) {
  if (!row.addedAt && !row.confirmedAt) return;
  await db
    .update(schema.boardDomains)
    .set({ addedAt: null, confirmedAt: null })
    .where(and(eq(schema.boardDomains.id, row.id), eq(schema.boardDomains.checkingUntil, row.checkingUntil!)));
}

/**
 * Asks Vercel to add the domain. `addedAt` is stamped first, and only by this check (`added_at is null`), so if the
 * answer is lost, the next check knows a domain on the project is ours; `confirmedAt` once Vercel says yes. Refused,
 * and not on the project: both stamps come off (nothing of ours is on Vercel, whatever an earlier try stamped), and
 * why. Let go while Vercel was adding it: taken off again.
 */
async function addToVercel(row: Row, now: Date): Promise<ProjectDomain | { refused: string }> {
  const api = vercel();
  let stamp = row.addedAt;
  if (!stamp) {
    const [s] = await db
      .update(schema.boardDomains)
      .set({ addedAt: now })
      .where(
        and(
          eq(schema.boardDomains.id, row.id),
          eq(schema.boardDomains.boardId, row.boardId!),
          isNull(schema.boardDomains.addedAt),
          eq(schema.boardDomains.checkingUntil, row.checkingUntil!),
        ),
      )
      .returning({ addedAt: schema.boardDomains.addedAt });
    if (!s?.addedAt) throw new Stale();
    stamp = s.addedAt;
  }
  let domain: ProjectDomain;
  try {
    domain = await api.add(row.host);
  } catch (error) {
    if (!(error instanceof VercelError) || error.kind !== "refused") throw error;
    // Already on the project: ours only if we asked for it before (an add whose answer was lost). Never adopted otherwise.
    const here = row.addedAt ? await api.get(row.host) : null;
    if (!here) {
      // Only while this check still holds the row and the stamp is the one it went by.
      await db
        .update(schema.boardDomains)
        .set({ addedAt: null, confirmedAt: null })
        .where(and(eq(schema.boardDomains.id, row.id), eq(schema.boardDomains.addedAt, stamp), eq(schema.boardDomains.checkingUntil, row.checkingUntil!)));
      return { refused: refusalText(error) };
    }
    domain = here;
  }
  await db
    .update(schema.boardDomains)
    .set({ confirmedAt: now })
    .where(and(eq(schema.boardDomains.id, row.id), eq(schema.boardDomains.addedAt, stamp)));
  if (!(await attached(row))) {
    await removeIfUnused(row.host);
    throw new Stale();
  }
  return domain;
}

/**
 * Owners hear when the domain goes live or breaks: when it's in a different one of the two than they last heard, at
 * most once per `NOTIFY_COOLDOWN_MS`. A domain still broken after that gets its email on the next check.
 */
function toTell(cur: Row, status: DomainStatus, now: Date): "live" | "broken" | null {
  if (status !== "live" && status !== "broken") return null;
  if (status === cur.notifiedStatus) return null;
  // Never heard about it and it's broken: it was never live for them either.
  if (!cur.notifiedStatus && status === "broken") return null;
  if (cur.notifiedAt && now.getTime() - cur.notifiedAt.getTime() < NOTIFY_COOLDOWN_MS) return null;
  return status;
}

/**
 * Writes what a check found (and what DNS said, `dns`, when it was asked), under the row's lock, and lets go of the
 * row. Returns the new status, or null.
 */
async function write(held: Row, now: Date, seen: Seen, dns?: Dns): Promise<DomainStatus | null> {
  const done = await db.transaction(async (tx) => {
    const [cur] = await tx.select().from(schema.boardDomains).where(eq(schema.boardDomains.id, held.id)).for("update");
    if (!cur || !holds(cur, held)) return null;
    // The board left Pro while we looked: nothing goes live (the jobs let the domain go).
    const [board] = await tx.select({ plan: schema.boards.plan }).from(schema.boards).where(eq(schema.boards.id, cur.boardId!));
    if (!board || !domainAllowed(board)) seen = { park: PAID_ONLY, ms: 60 * 60_000, breaks: true, quiet: true };

    let status = cur.status;
    let failures = cur.failures;
    let reason = cur.reason;
    let records = cur.records;
    let nextCheckAt: Date;
    let moved = false;
    if ("park" in seen) {
      // Nothing concluded: the status stays (a live one with `breaks` breaks); a waiting domain shows why it waits.
      if (seen.breaks && (cur.status === "live" || cur.status === "broken")) {
        status = "broken";
        failures = cur.failures + 1;
        reason = seen.park;
        moved = true;
      } else if (dns?.owned === false && (cur.status === "live" || cur.status === "broken")) {
        // DNS did answer, without the token: that's a failed check even while Vercel can't be asked (it breaks after
        // BREAK_AFTER, then loses its proof below).
        failures = cur.failures + 1;
        status = cur.status === "broken" || failures >= BREAK_AFTER ? "broken" : "live";
        if (status === "broken") reason = reasonFor({ owned: false, verified: true, misconfigured: false, https: false }, false);
        moved = true;
      } else if (seen.park && cur.status !== "live") {
        reason = seen.park;
      }
      if (seen.records) records = seen.records;
      nextCheckAt = new Date(now.getTime() + seen.ms);
    } else {
      const { o } = seen;
      const next = nextStatus(cur.status, cur.failures, o);
      status = next.status;
      failures = next.failures;
      reason = reasonFor(o, seen.vercelTxt);
      records = seen.records;
      nextCheckAt = new Date(now.getTime() + nextCheckIn(next.status, next.failures, cur.createdAt, now));
      moved = true;
    }
    // Without its TXT record a domain loses its proof (a live one once it breaks): another board can prove it then. A
    // parked domain too (refused, outside Ductmap, Vercel not answering), when DNS answered without the token.
    const unowned = "park" in seen ? dns?.owned === false : !seen.o.owned;
    const losesProof = unowned && !!cur.provenAt && status !== "live";
    const live = status === "live";
    const tell = "park" in seen && seen.quiet ? null : toTell(cur, status, now);
    await tx
      .update(schema.boardDomains)
      .set({
        status,
        failures,
        reason,
        records,
        checkedAt: now,
        nextCheckAt,
        checkingUntil: null,
        liveAt: live && cur.status !== "live" ? now : cur.liveAt,
        ...(losesProof && { provenAt: null, unprovenSince: now }),
        ...(dns && { dnsSilentSince: dns.silentSince }),
        ...(tell && { notifiedAt: now, notifiedStatus: tell }),
      })
      .where(eq(schema.boardDomains.id, cur.id));
    if (live) await tx.update(schema.boards).set({ customDomain: cur.host }).where(eq(schema.boards.id, cur.boardId!));
    else await tx.update(schema.boards).set({ customDomain: null }).where(and(eq(schema.boards.id, cur.boardId!), eq(schema.boards.customDomain, cur.host)));
    if (tell) await tellOwners(tx, cur.boardId!, cur.host, tell, reason);
    return { boardId: cur.boardId!, status: moved ? status : null };
  });
  if (done) await expire(done.boardId, held.host);
  else await letCheckGo(held);
  return done?.status ?? null;
}

async function tellOwners(tx: Tx | typeof db, boardId: string, host: string, kind: DomainNews, reason?: string | null) {
  const [board] = await tx.select({ name: schema.boards.name, slug: schema.boards.slug }).from(schema.boards).where(eq(schema.boards.id, boardId));
  if (!board) return;
  const owners = await tx
    .select({ email: schema.users.email })
    .from(schema.members)
    .innerJoin(schema.users, eq(schema.users.id, schema.members.userId))
    .where(and(eq(schema.members.boardId, boardId), eq(schema.members.role, "owner")));
  const mail = domainEmail({ board: board.name, host, free: freeHost(board.slug), kind, reason, url: settingsUrl() });
  await enqueue(
    owners.map((o) => ({ ...mail, to: o.email, kind: "domain", boardId })),
    tx,
  );
}

const releasedColumns = {
  id: schema.boardDomains.id,
  host: schema.boardDomains.host,
  addedAt: schema.boardDomains.addedAt,
  confirmedAt: schema.boardDomains.confirmedAt,
  releaseFailingSince: schema.boardDomains.releaseFailingSince,
};
type Released = Pick<Row, "id" | "host" | "addedAt" | "confirmedAt" | "releaseFailingSince">;

/**
 * Lets go of the board's domain in the database: the row is detached and due at once for taking off Vercel, and the
 * board stops serving it. Returns the row, or null if the board had none. Deleting a board calls it in the delete's
 * transaction (the foreign key would detach the row too, but only due at its next check).
 */
export async function detach(boardId: string, q: Tx | typeof db = db): Promise<Released | null> {
  const [row] = await q
    .update(schema.boardDomains)
    .set({ boardId: null, nextCheckAt: new Date(0) })
    .where(eq(schema.boardDomains.boardId, boardId))
    .returning(releasedColumns);
  if (!row) return null;
  await q.update(schema.boards).set({ customDomain: null }).where(and(eq(schema.boards.id, boardId), eq(schema.boards.customDomain, row.host)));
  return row;
}

/** Settings → Domain → Remove: the board is back on its free link at once, and the domain comes off Vercel. */
export async function removeDomain(board: Board, now = new Date()): Promise<DomainView> {
  const row = await detach(board.id);
  if (row) {
    await expire(board.id, row.host);
    const [mine] = await lease([row.id], now);
    if (mine) await release(mine, now);
  }
  return domainView(board);
}

/**
 * Claims let-go rows for two minutes (`nextCheckAt` moved on), skipping rows another process holds and rows a check
 * still holds (an add may be on its way: its outcome decides), so the cron and a Settings request never both take one
 * domain off Vercel. With `ids`, only those; otherwise the 20 due first.
 */
async function lease(ids: string[] | null, now: Date): Promise<Released[]> {
  return db.transaction(async (tx) => {
    const due = await tx
      .select({ id: schema.boardDomains.id })
      .from(schema.boardDomains)
      .where(
        and(
          isNull(schema.boardDomains.boardId),
          lte(schema.boardDomains.nextCheckAt, now),
          or(isNull(schema.boardDomains.checkingUntil), lte(schema.boardDomains.checkingUntil, now)),
          ids ? inArray(schema.boardDomains.id, ids) : undefined,
        ),
      )
      .orderBy(asc(schema.boardDomains.nextCheckAt))
      .limit(20)
      .for("update", { skipLocked: true });
    if (!due.length) return [];
    return tx
      .update(schema.boardDomains)
      .set({ nextCheckAt: minutes(2, now) })
      .where(
        inArray(
          schema.boardDomains.id,
          due.map((d) => d.id),
        ),
      )
      .returning(releasedColumns);
  });
}

/**
 * Takes a let-go domain off Vercel and deletes its row: an added one (unless another board's row has it there now),
 * or one whose add never got an answer if Vercel has it (we asked for it moments after Vercel didn't have it). A
 * refused or never-asked one is just deleted. False if Vercel didn't answer: the jobs try again in 5 minutes (30 for
 * our setup), and after a day of that the operator hears.
 */
async function release(row: Released, now: Date, projectThere = projectCheck()): Promise<boolean> {
  try {
    let missing = false;
    if (row.confirmedAt || row.addedAt) {
      const onVercel = row.confirmedAt || (await vercel().get(row.host));
      missing = !onVercel || !(await removeIfUnused(row.host));
    }
    // Vercel saying the domain isn't on the project is believed only once the project is found: a wrong project or
    // team says that for every domain, and the row would go while the domain stays on the real project for good.
    if (missing && !(await projectThere())) throw new VercelError(NO_PROJECT, 404, null, "config");
  } catch (error) {
    if (isConfig(error)) await configAlert(error, now);
    else console.error(`[ductmap] Removing ${row.host} from Vercel failed:`, message(error));
    const since = row.releaseFailingSince ?? now;
    await db
      .update(schema.boardDomains)
      .set({ nextCheckAt: minutes(isConfig(error) ? 30 : 5, now), releaseFailingSince: since })
      .where(and(eq(schema.boardDomains.id, row.id), isNull(schema.boardDomains.boardId)));
    if (now.getTime() - since.getTime() > DAY_MS) {
      await operatorAlert(
        "release",
        `Taking ${row.host} off Vercel has failed since ${since.toISOString()}: ${message(error)}`,
        now,
        "Ductmap keeps trying. If it keeps failing, take the domain off the Vercel project by hand; the next try then finishes.",
      );
    }
    return false;
  }
  await db.delete(schema.boardDomains).where(and(eq(schema.boardDomains.id, row.id), isNull(schema.boardDomains.boardId)));
  await expire(null, row.host);
  return true;
}

/** Whether the Vercel project is there, asked when first needed; a yes holds for the rest of the run. */
function projectCheck() {
  let found = false;
  return async () => (found ||= await vercel().projectFound());
}

/** Let-go domains (a deleted board's included) still to come off Vercel: a few at a time, until `end`. */
export async function releaseDomains(now = new Date(), end = Infinity): Promise<number> {
  if (!domainsOn() || Date.now() >= end) return 0;
  const projectThere = projectCheck();
  let n = 0;
  for (const row of await lease(null, now)) {
    if (Date.now() >= end) break;
    if (await release(row, now, projectThere)) n++;
  }
  return n;
}

/** Lets go of one attached row (re-read under its lock) when `still(row)` says so, and emails the owners. */
async function letGo(id: string, kind: DomainNews, still: (row: Row, tx: Tx) => Promise<boolean>): Promise<boolean> {
  const done = await db.transaction(async (tx) => {
    const [row] = await tx.select().from(schema.boardDomains).where(eq(schema.boardDomains.id, id)).for("update");
    if (!row?.boardId || !(await still(row, tx))) return null;
    await detach(row.boardId, tx);
    await tellOwners(tx, row.boardId, row.host, kind);
    return row;
  });
  if (done) await expire(done.boardId, done.host);
  return !!done;
}

/**
 * Boards not on Pro (the trial ended, the subscription lapsed after its grace) lose their domain. `boards.plan` is
 * the plan billing settled on; it's read again under the board's lock before anything is let go.
 */
export async function dropUnpaid(end = Infinity): Promise<number> {
  if (!domainsOn()) return 0;
  const rows = await db
    .select({ id: schema.boardDomains.id })
    .from(schema.boardDomains)
    .innerJoin(schema.boards, eq(schema.boards.id, schema.boardDomains.boardId))
    .where(ne(schema.boards.plan, "paid"))
    .limit(20);
  let n = 0;
  for (const { id } of rows) {
    if (Date.now() >= end) break;
    const dropped = await letGo(id, "dropped", async (row, tx) => {
      const [b] = await tx.select({ plan: schema.boards.plan }).from(schema.boards).where(eq(schema.boards.id, row.boardId!)).for("update");
      return !!b && !domainAllowed(b);
    });
    if (dropped) n++;
  }
  return n;
}

/** Domains whose TXT record hasn't shown up (or came back) within 7 days are let go; the owners hear why. */
export async function expireUnproven(now = new Date(), end = Infinity): Promise<number> {
  const cutoff = new Date(now.getTime() - UNPROVEN_DAYS * DAY_MS);
  const rows = await db
    .select({ id: schema.boardDomains.id })
    .from(schema.boardDomains)
    .where(and(isNotNull(schema.boardDomains.boardId), isNull(schema.boardDomains.provenAt), lt(schema.boardDomains.unprovenSince, cutoff)))
    .limit(20);
  let n = 0;
  for (const { id } of rows) {
    if (Date.now() >= end) break;
    if (await letGo(id, "expired", async (row) => !row.provenAt && !!row.unprovenSince && row.unprovenSince < cutoff)) n++;
  }
  return n;
}

/** A row's check needs about this much time left: Vercel's calls, DNS and the HTTPS check, one after another. */
const ROW_NEEDS_MS = 10_000;

/** How early a check may run: see `domainJobs`. */
const DUE_EARLY_MS = 2 * 60_000;

/**
 * The background part (src/lib/server/jobs.ts): lets go of domains of boards not on Pro and of ones unproven for a
 * week, takes let-go domains off Vercel, then checks the domains that are due, oldest first. Every call finishes by
 * `end`, and no row is started with less than 10 seconds left. A row that fails is put off 5 minutes; the rest go on.
 */
export async function domainJobs(now = new Date(), end = Infinity): Promise<{ checked: number; released: number; dropped: number; expired: number }> {
  if (!domainsOn()) return { checked: 0, released: 0, dropped: 0, expired: 0 };
  return withDeadline(end, async () => {
    const dropped = await dropUnpaid(end);
    const expired = await expireUnproven(now, end);
    const released = await releaseDomains(now, end);
    const due = await db
      .select()
      .from(schema.boardDomains)
      // A minute or two early counts as due: in the cloud the next chance is an hour away, and a check due an hour
      // after the last run's start would otherwise just miss this run (starting a few seconds early) and wait two.
      .where(and(isNotNull(schema.boardDomains.boardId), lte(schema.boardDomains.nextCheckAt, new Date(now.getTime() + DUE_EARLY_MS))))
      .orderBy(asc(schema.boardDomains.nextCheckAt))
      .limit(25);
    let checked = 0;
    for (const row of due) {
      if (end - Date.now() < ROW_NEEDS_MS) break;
      try {
        await checkRow(row, now);
        checked++;
      } catch (error) {
        console.error(`[ductmap] Checking ${row.host} failed:`, message(error));
        await db
          .update(schema.boardDomains)
          .set({ nextCheckAt: minutes(5, now) })
          .where(eq(schema.boardDomains.id, row.id))
          .catch(() => {});
      }
    }
    return { checked, released, dropped, expired };
  });
}
