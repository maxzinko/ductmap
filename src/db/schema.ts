/**
 * Ductmap's data model.
 *
 * Every table that belongs to a board carries `boardId`, so one database can hold one board (self-hosted)
 * or many (cloud) with the same code. Queries always filter by board.
 *
 * Statuses have a fixed `kind` (backlog, planned, progress, done) and a `label` the owner can rename,
 * so renaming "In progress" to "Cooking" never breaks logic that needs to know what "shipped" means.
 */
import { sql } from "drizzle-orm";
import type { ReportReason } from "@/lib/report";
import type { Draft } from "@/lib/signup";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
const boardRef = () =>
  uuid("board_id")
    .notNull()
    .references(() => boards.id, { onDelete: "cascade" });

export const plan = pgEnum("plan", ["self", "free", "paid"]);
export const statusKind = pgEnum("status_kind", ["backlog", "planned", "progress", "done"]);
export const statusColor = pgEnum("status_color", ["gray", "violet", "blue", "cyan", "green", "amber", "orange", "pink"]);
export const itemType = pgEnum("item_type", ["feature", "bug"]);
export const visibility = pgEnum("visibility", ["public", "team"]);
export const targetKind = pgEnum("target_kind", ["none", "soon", "month", "quarter"]);
/** `pending` waits for approval (when the owner chose "Only after approval") and isn't public yet. */
export const requestStatus = pgEnum("request_status", ["pending", "new", "review", "accepted", "declined", "merged"]);
export const postStatus = pgEnum("post_status", ["draft", "scheduled", "published"]);
export const changelogEmails = pgEnum("changelog_emails", ["every", "weekly", "never"]);
/** Owner: everything, billing, delete. Admin: everything but billing and deleting the board. Editor: content only. */
export const memberRole = pgEnum("member_role", ["owner", "admin", "editor"]);

export type DeclineTemplate = { name: string; body: string };
export type HeroArt = "shapes" | "status" | "version" | "none";

/**
 * Owner settings for a board (Settings, prototypes/34). Stored as JSON, so adding a key needs no migration: give it
 * a default in `boardSettingsDefaults`, and read settings through `settingsWithDefaults()`.
 */
export type BoardSettings = {
  sections: { roadmap: boolean; requests: boolean; changelog: boolean };
  showBugs: boolean;
  showVotes: boolean;
  showFilterCounts: boolean;
  showAreas: boolean;
  emailFooter: "minimal" | "links";
  requests: {
    /** "verified": anyone with a confirmed email; "approve": new ideas wait in the inbox as `pending`. */
    whoCanPost: "verified" | "approve";
    suggestDuplicates: boolean;
    duplicateMethod: "keywords" | "gemini";
    declineTemplates: DeclineTemplate[];
    /** Email everyone on the team when a request first reaches them (src/lib/server/notify.ts, `notifyTeamOfRequest`). */
    notifyTeam: boolean;
  };
  changelog: { digest: "instant" | "weekly"; defaultArt: HeroArt };
};

export const DEFAULT_DECLINE_TEMPLATES: DeclineTemplate[] = [
  {
    name: "Not a fit right now",
    body: "Thanks for taking the time to write this up. It isn’t a fit for us right now, so we’re not planning it. We read every request again each quarter, and this one stays on the list.",
  },
  {
    name: "Already possible: here’s how",
    body: "Good news: you can already do this. Here’s how: [steps]. If that doesn’t cover what you need, reply and tell us what’s missing.",
  },
  {
    name: "Out of scope",
    body: "This is outside what we’re building. We’d rather do a few things really well than many things halfway. Thanks for understanding.",
  },
  {
    name: "Needs more votes first",
    body: "We like this idea, but only a few people have asked so far. If more people vote for it, we’ll take another look.",
  },
];

export const boardSettingsDefaults: BoardSettings = {
  sections: { roadmap: true, requests: true, changelog: true },
  showBugs: true,
  showVotes: true,
  showFilterCounts: false,
  showAreas: true,
  emailFooter: "minimal",
  requests: { whoCanPost: "verified", suggestDuplicates: true, duplicateMethod: "keywords", declineTemplates: DEFAULT_DECLINE_TEMPLATES, notifyTeam: true },
  changelog: { digest: "weekly", defaultArt: "shapes" },
};

/** A board's settings with every missing key (older rows, new settings) filled from the defaults. */
export function settingsWithDefaults(stored: Partial<BoardSettings> | null | undefined): BoardSettings {
  const s = stored ?? {};
  return {
    ...boardSettingsDefaults,
    ...s,
    sections: { ...boardSettingsDefaults.sections, ...s.sections },
    requests: { ...boardSettingsDefaults.requests, ...s.requests },
    changelog: { ...boardSettingsDefaults.changelog, ...s.changelog },
  };
}

export const boards = pgTable("boards", {
  id: id(),
  /** Cloud subdomain (`harbor` → harbor.ductmap.app). Self-hosted boards keep one too, for links. */
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  tagline: text("tagline"),
  websiteUrl: text("website_url"),
  /** Seed colour for the whole palette, as #rrggbb. */
  brandColor: text("brand_color").notNull().default("#5a3cf0"),
  logoUrl: text("logo_url"),
  /** Pro cloud boards and self-hosted ones can serve on their own domain. */
  customDomain: text("custom_domain").unique(),
  plan: plan("plan").notNull().default("self"),
  settings: jsonb("settings").$type<BoardSettings>().notNull().default(boardSettingsDefaults),
  /**
   * Set by the operator (scripts/suspend-board.mts) when a report holds up: the board's public pages answer "This page
   * isn't available", it sends no email, and search engines drop it. The team can still sign in and export.
   */
  suspendedAt: timestamp("suspended_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const statuses = pgTable(
  "statuses",
  {
    id: id(),
    boardId: boardRef(),
    kind: statusKind("kind").notNull(),
    label: text("label").notNull(),
    description: text("description"),
    color: statusColor("color").notNull(),
    position: integer("position").notNull(),
    hidden: boolean("hidden").notNull().default(false),
  },
  (t) => [uniqueIndex("statuses_board_kind").on(t.boardId, t.kind)],
);

export const areas = pgTable(
  "areas",
  {
    id: id(),
    boardId: boardRef(),
    name: text("name").notNull(),
    position: integer("position").notNull(),
  },
  (t) => [uniqueIndex("areas_board_name").on(t.boardId, sql`lower(${t.name})`)],
);

export const items = pgTable(
  "items",
  {
    id: id(),
    boardId: boardRef(),
    type: itemType("type").notNull().default("feature"),
    statusId: uuid("status_id")
      .notNull()
      .references(() => statuses.id),
    areaId: uuid("area_id").references(() => areas.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    /** Markdown. */
    description: text("description").notNull().default(""),
    targetKind: targetKind("target_kind").notNull().default("none"),
    /** "2026-12" for a month, "2027-Q1" for a quarter. */
    targetValue: text("target_value"),
    visibility: visibility("visibility").notNull().default("public"),
    /** Order inside its status column. */
    position: integer("position").notNull().default(0),
    shippedOn: date("shipped_on"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("items_board_status").on(t.boardId, t.statusId, t.position)],
);

/** People outside the team: they vote, post requests and subscribe. Identified by a confirmed email. */
export const visitors = pgTable(
  "visitors",
  {
    id: id(),
    boardId: boardRef(),
    email: text("email").notNull(),
    name: text("name"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("visitors_board_email").on(t.boardId, sql`lower(${t.email})`)],
);

export const requests = pgTable(
  "requests",
  {
    id: id(),
    boardId: boardRef(),
    type: itemType("type").notNull().default("feature"),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    status: requestStatus("status").notNull().default("new"),
    authorId: uuid("author_id").references(() => visitors.id, { onDelete: "set null" }),
    /** Set when the request is accepted onto the roadmap. */
    itemId: uuid("item_id").references(() => items.id, { onDelete: "set null" }),
    /** Set when merged into another request; its voters move there. */
    mergedIntoId: uuid("merged_into_id"),
    declineReason: text("decline_reason"),
    /** The team's public reply, shown under the request. */
    reply: text("reply"),
    replyById: uuid("reply_by_id").references(() => users.id, { onDelete: "set null" }),
    replyAt: timestamp("reply_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("requests_board_status").on(t.boardId, t.status)],
);

/** One vote per visitor per request or item. Exactly one of requestId / itemId is set. */
export const votes = pgTable(
  "votes",
  {
    id: id(),
    boardId: boardRef(),
    visitorId: uuid("visitor_id")
      .notNull()
      .references(() => visitors.id, { onDelete: "cascade" }),
    requestId: uuid("request_id").references(() => requests.id, { onDelete: "cascade" }),
    itemId: uuid("item_id").references(() => items.id, { onDelete: "cascade" }),
    /** Votes from unconfirmed emails don't count until the visitor confirms. */
    confirmed: boolean("confirmed").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("votes_visitor_request").on(t.visitorId, t.requestId),
    uniqueIndex("votes_visitor_item").on(t.visitorId, t.itemId),
    index("votes_request").on(t.requestId),
    index("votes_item").on(t.itemId),
    check("votes_one_target", sql`(${t.requestId} is null) <> (${t.itemId} is null)`),
  ],
);

export type PostArt =
  | { kind: "shapes"; color: string; seed: number }
  | { kind: "status" }
  | { kind: "version" }
  | { kind: "image"; url: string }
  | { kind: "none" };

export const posts = pgTable(
  "posts",
  {
    id: id(),
    boardId: boardRef(),
    title: text("title").notNull(),
    /** Markdown. */
    body: text("body").notNull().default(""),
    version: text("version"),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    status: postStatus("status").notNull().default("draft"),
    publishAt: timestamp("publish_at", { withTimezone: true }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    /** Hero art: generated from shapes in a colour, an uploaded image, or none. */
    art: jsonb("art").$type<PostArt>(),
    authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("posts_board_published").on(t.boardId, t.publishedAt)],
);

export const postItems = pgTable(
  "post_items",
  {
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.postId, t.itemId] })],
);

export const subscriptions = pgTable(
  "subscriptions",
  {
    visitorId: uuid("visitor_id")
      .primaryKey()
      .references(() => visitors.id, { onDelete: "cascade" }),
    boardId: boardRef(),
    /** Emails about requests and items this visitor voted on or posted. */
    updates: boolean("updates").notNull().default(true),
    changelog: changelogEmails("changelog").notNull().default("never"),
    unsubscribedAt: timestamp("unsubscribed_at", { withTimezone: true }),
  },
  (t) => [index("subscriptions_board").on(t.boardId)],
);

/* ---------- Team accounts (Better Auth) ----------
 * People who run boards sign in here. Visitors (voters) are a separate table above: they never get an account.
 * The four tables below follow Better Auth's schema (users, sessions, accounts, verifications); don't rename columns.
 */

const ts = (name: string) => timestamp(name, { withTimezone: true });

export const users = pgTable("users", {
  id: id(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    expiresAt: ts("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [index("sessions_user").on(t.userId)],
);

/** Sign-in methods linked to a user: "github", "google", or "credential" (unused: no passwords). */
export const accounts = pgTable(
  "accounts",
  {
    id: id(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: ts("access_token_expires_at"),
    refreshTokenExpiresAt: ts("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("accounts_user").on(t.userId)],
);

/** Short-lived tokens: magic links and sign-in codes. */
export const verifications = pgTable(
  "verifications",
  {
    id: id(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("verifications_identifier").on(t.identifier)],
);

/** Who can manage a board. A self-hosted instance has one board; a cloud user can belong to several. */
export const members = pgTable(
  "members",
  {
    boardId: boardRef(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: memberRole("role").notNull().default("editor"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.boardId, t.userId] }), index("members_user").on(t.userId)],
);

/** Outgoing email. `password` is encrypted (see src/lib/secrets.ts). */
export type EmailSettings = {
  provider: "resend" | "postmark" | "mailgun" | "ses" | "other";
  host: string;
  port: number;
  security: "starttls" | "tls" | "none";
  user: string;
  password: string;
  from: string;
};

/** Optional sign-in providers and AI key. Secrets are encrypted. */
export type ExtrasSettings = {
  github?: { clientId: string; clientSecret: string };
  google?: { clientId: string; clientSecret: string };
  geminiKey?: string;
};

/**
 * Settings for this running instance, as one row (id = 1). Set in the setup wizard; environment variables win
 * over anything stored here (see src/lib/instance.ts).
 */
export const instance = pgTable(
  "instance",
  {
    id: integer("id").primaryKey().default(1),
    /** Signs sessions when AUTH_SECRET isn't set. Generated on first start. */
    authSecret: text("auth_secret").notNull(),
    /** SHA-256 of the one-time setup token printed to the server log. Cleared when setup finishes. */
    setupTokenHash: text("setup_token_hash"),
    setupCompletedAt: ts("setup_completed_at"),
    email: jsonb("email").$type<EmailSettings>(),
    /** The owner chose "Skip for now" on the email step. */
    emailSkipped: boolean("email_skipped").notNull().default(false),
    extras: jsonb("extras").$type<ExtrasSettings>().notNull().default({}),
    updatedAt: updatedAt(),
  },
  (t) => [check("instance_single_row", sql`${t.id} = 1`)],
);

/** Teammate invites. The link carries a token; only its hash is stored. */
export const invites = pgTable(
  "invites",
  {
    id: id(),
    boardId: boardRef(),
    email: text("email").notNull(),
    role: memberRole("role").notNull().default("editor"),
    tokenHash: text("token_hash").notNull().unique(),
    invitedById: uuid("invited_by_id").references(() => users.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("invites_board_email_open").on(t.boardId, sql`lower(${t.email})`).where(sql`${t.acceptedAt} is null`)],
);

/**
 * What happened to an item, request or post, newest first in the editor's history: created, moved, renamed,
 * merged, declined, replied, published… `data` holds the details (from/to status, the old title, how many voters
 * were told).
 */
export const activity = pgTable(
  "activity",
  {
    id: id(),
    boardId: boardRef(),
    itemId: uuid("item_id").references(() => items.id, { onDelete: "cascade" }),
    requestId: uuid("request_id").references(() => requests.id, { onDelete: "cascade" }),
    postId: uuid("post_id").references(() => posts.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    /** Set when an AI agent made the change with an API key. `actorId` is null then, and `data.agent` has the key's name. */
    apiKeyId: uuid("api_key_id").references(() => apiKeys.id, { onDelete: "set null" }),
    kind: text("kind").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [
    index("activity_item").on(t.itemId, t.createdAt),
    index("activity_request").on(t.requestId, t.createdAt),
    index("activity_post").on(t.postId, t.createdAt),
  ],
);

/** What an API key may do: read the board, or read it and make changes (triage, roadmap, changelog). */
export const apiKeyScope = pgEnum("api_key_scope", ["read", "write"]);

/**
 * Keys an AI agent uses to work on one board through the MCP server (/api/mcp, src/lib/server/mcp). The key is shown
 * once, when it's made. Only its SHA-256 is stored, with `prefix` (its first characters, unique) to find the row and
 * to recognise the key in Settings. A revoked key keeps its row, so history made with it still shows its name.
 */
export const apiKeys = pgTable(
  "api_keys",
  {
    id: id(),
    boardId: boardRef(),
    name: text("name").notNull(),
    /** "dm_live_" and the first 8 characters of the secret: how the server finds the key, and what Settings shows. */
    prefix: text("prefix").notNull().unique(),
    /** SHA-256 of the whole key, hex. */
    hash: text("hash").notNull(),
    scope: apiKeyScope("scope").notNull().default("read"),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    /** The rate limit's current one-minute window, and how many requests and changes the key made in it. */
    windowStart: timestamp("window_start", { withTimezone: true }),
    windowRequests: integer("window_requests").notNull().default(0),
    windowWrites: integer("window_writes").notNull().default(0),
  },
  (t) => [index("api_keys_board").on(t.boardId, t.createdAt)],
);

/**
 * A cloud board's plan as Stripe and the trial see it (src/lib/server/billing.ts). `boards.plan` stays the stored
 * result, so the rest of the app only ever reads that; `effectivePlan` (src/lib/billing.ts) works it out from here.
 *
 * - `trialEndsAt`: the 14 days of Pro every new cloud board starts with, no card needed.
 * - `comped`: Pro for free (Ductmap's own board).
 * - The Stripe columns mirror the board's subscription as last fetched from Stripe: its status, the price's lookup
 *   key (`paid_yearly`, `founding_monthly`…), when the current period ends and whether it cancels then, and since
 *   when it has been past due.
 */
export const boardBilling = pgTable("board_billing", {
  boardId: uuid("board_id")
    .primaryKey()
    .references(() => boards.id, { onDelete: "cascade" }),
  comped: boolean("comped").notNull().default(false),
  trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }),
  trialRemindedAt: timestamp("trial_reminded_at", { withTimezone: true }),
  stripeCustomerId: text("stripe_customer_id").unique(),
  stripeSubscriptionId: text("stripe_subscription_id").unique(),
  status: text("status"),
  price: text("price"),
  currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
  cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
  /** When the subscription first turned past_due (cleared when it recovers): the grace runs from here. */
  pastDueSince: timestamp("past_due_since", { withTimezone: true }),
  /** When the daily check against Stripe last looked, and since when it has seen a different status there. */
  reconciledAt: timestamp("reconciled_at", { withTimezone: true }),
  mismatchSince: timestamp("mismatch_since", { withTimezone: true }),
  updatedAt: updatedAt(),
});

/**
 * Cloud boards that were deleted, kept so billing can tell "this board was deleted here" from "this board isn't in this
 * database" (another deployment or a restored copy sharing the Stripe account): a subscription of ours for a board
 * listed here is cancelled, and a payment on it after `deletedAt` raises a billing alert. `subscriptionId` is no longer
 * written (billing before 0008 kept the board's subscription here); it stays so a deploy's old code keeps working.
 */
export const deletedBoards = pgTable(
  "deleted_boards",
  {
    boardId: uuid("board_id").primaryKey(),
    subscriptionId: text("subscription_id"),
    /** The board's Stripe customer, so a payment on one of its subscriptions made by hand is still recognised. */
    stripeCustomerId: text("stripe_customer_id"),
    reconciledAt: timestamp("reconciled_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("deleted_boards_customer").on(t.stripeCustomerId)],
);

/**
 * Subscriptions that aren't their board's and have to be closed. Written in the same transaction as the decision
 * (src/lib/billing-rules.ts), carried out after it commits and by a sweep until it's done, so a failure in between
 * can't lose the cancel or the refund. The row stays: a subscription listed here never becomes a board's again.
 *
 * - `duplicate`: cancelled, its open invoices voided, and every payment made on it since `since` (its creation) refunded.
 * - `superseded`: cancelled and its open invoices voided. Never refunded.
 * - `deleted`: its board was deleted. Cancelled and its open invoices voided, never refunded. Written by the delete, so
 *   nothing is cancelled unless the delete commits.
 *
 * `version` goes up when there's more to do (a payment that settled later), so finishing an older round doesn't mark
 * the newer one done. No foreign key: the board may be gone.
 */
export const billingClosures = pgTable(
  "billing_closures",
  {
    subscriptionId: text("subscription_id").primaryKey(),
    boardId: uuid("board_id").notNull(),
    kind: text("kind").$type<"duplicate" | "superseded" | "deleted">().notNull(),
    since: timestamp("since", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    /** When the work now pending was asked for, and when it was last tried. */
    armedAt: timestamp("armed_at", { withTimezone: true }).notNull().defaultNow(),
    triedAt: timestamp("tried_at", { withTimezone: true }),
    lastError: text("last_error"),
    doneAt: timestamp("done_at", { withTimezone: true }),
  },
  (t) => [index("billing_closures_pending").on(t.armedAt).where(sql`${t.doneAt} is null`)],
);

/**
 * What billing won't settle by itself: a payment on a deleted board's subscription, a refund Stripe refused, something
 * the daily check against Stripe found. Each one is logged and emailed to BILLING_ALERT_EMAIL once (`key` keeps a retried event from repeating it),
 * and a person settles it in Stripe. No foreign key: the board may be gone.
 */
export const billingAlerts = pgTable("billing_alerts", {
  id: id(),
  key: text("key").notNull().unique(),
  boardId: uuid("board_id"),
  subscriptionId: text("subscription_id"),
  invoiceId: text("invoice_id"),
  amount: integer("amount"),
  currency: text("currency"),
  reason: text("reason").notNull(),
  createdAt: createdAt(),
});

/**
 * Cloud sign-up (/start): the page someone is building before they have an account. Kept on the server so the
 * sign-in link works on another device. `data` is checked against `draftSchema` (src/lib/signup.ts) on every save.
 * Finishing makes the board in one transaction and sets `usedAt` and `boardId`, so a second finish finds the board
 * instead of making another. Deleted a day after it was started (src/lib/server/jobs.ts).
 */
export const signupDrafts = pgTable(
  "signup_drafts",
  {
    id: id(),
    data: jsonb("data").$type<Draft>().notNull(),
    createdAt: createdAt(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    boardId: uuid("board_id").references(() => boards.id, { onDelete: "set null" }),
  },
  (t) => [index("signup_drafts_expires").on(t.expiresAt)],
);

/* ---------- Visitors confirming their email, and outgoing mail ---------- */

/** What a visitor asked to do before their email was confirmed. It runs when they type the code or open the link. */
export type VisitorAction =
  | { kind: "vote"; target: "item" | "request"; id: string }
  | { kind: "post"; type: "feature" | "bug"; title: string; details: string; name?: string }
  | { kind: "subscribe" }
  | { kind: "signin" };

/**
 * A pending email confirmation: one 6-digit code and one link token (only their SHA-256 hashes), the action to run,
 * and how many wrong codes were tried. Used once, then `usedAt` is set.
 */
export const visitorCodes = pgTable(
  "visitor_codes",
  {
    id: id(),
    boardId: boardRef(),
    visitorId: uuid("visitor_id")
      .notNull()
      .references(() => visitors.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull(),
    linkHash: text("link_hash").notNull().unique(),
    action: jsonb("action").$type<VisitorAction>().notNull(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("visitor_codes_visitor").on(t.visitorId, t.createdAt)],
);

/**
 * Every email waits here before it goes out. A worker sends what's due (src/lib/server/outbox.ts). Emails that
 * follow an admin decision wait a minute, so the snackbar's Undo can still cancel them (`group` ties them to the
 * decision).
 */
export const outbox = pgTable(
  "outbox",
  {
    id: id(),
    boardId: uuid("board_id").references(() => boards.id, { onDelete: "cascade" }),
    /** shipped, planned, review, declined, merged, reply, post, digest, confirm, invite, signin… */
    kind: text("kind").notNull(),
    to: text("to").notNull(),
    visitorId: uuid("visitor_id").references(() => visitors.id, { onDelete: "cascade" }),
    subject: text("subject").notNull(),
    html: text("html").notNull(),
    text: text("text").notNull(),
    headers: jsonb("headers").$type<Record<string, string>>().notNull().default({}),
    /** Cancels a batch together, e.g. the activity row of the decision that queued it. */
    group: text("group"),
    sendAfter: timestamp("send_after", { withTimezone: true }).notNull().defaultNow(),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("outbox_due").on(t.sendAfter).where(sql`${t.sentAt} is null and ${t.cancelledAt} is null`),
    index("outbox_group").on(t.group),
    index("outbox_board_kind").on(t.boardId, t.kind, t.createdAt),
  ],
);

/**
 * A cloud board's custom domain on its way to live, or live (src/lib/server/domains.ts). `boards.customDomain` is only
 * set while `status` is `live`, so links, emails and the host lookup use the domain once it works, and never before.
 *
 * - `token` is the board's proof of ownership: it has to show up in the TXT record `_ductmap-challenge.<host>`.
 *   `provenAt` is set once it did; only a proven row is added to Vercel (`addedAt`: when we first asked Vercel to add
 *   it, so a domain on the project that we never added is never taken for ours). Several boards may wait on the same
 *   host, unproven; the first to prove it lets the others go. At most one attached, proven row per host.
 * - `unprovenSince`: since when it has had no proof (added, or lost it). After 7 days it's let go.
 * - `dnsSilentSince`: since when DNS hasn't answered for the TXT record (not "no record": no answer). A proven row
 *   keeps its proof through an hour of that, then the token counts as gone.
 * - `releaseFailingSince`: a let-go row's first failed try at taking the domain off Vercel; a day of that alerts the
 *   operator.
 * - `boardId` goes null when the domain is let go (removed, displaced, expired, the board lost Pro or was deleted):
 *   the row then waits for the background jobs to take the domain off Vercel, and is deleted after. One per board.
 */
export const boardDomains = pgTable(
  "board_domains",
  {
    id: id(),
    boardId: uuid("board_id")
      .unique()
      .references(() => boards.id, { onDelete: "set null" }),
    host: text("host").notNull(),
    token: text("token").notNull(),
    status: text("status").$type<"pending" | "verifying" | "issuing" | "live" | "broken">().notNull().default("pending"),
    /** What's wrong, as a sentence for Settings; null when nothing is. */
    reason: text("reason"),
    /** The DNS records to add, as last worked out. */
    records: jsonb("records").$type<{ type: "CNAME" | "A" | "TXT"; name: string; value: string }[]>().notNull().default([]),
    /** Failed checks in a row since it was last live. */
    failures: integer("failures").notNull().default(0),
    provenAt: timestamp("proven_at", { withTimezone: true }),
    unprovenSince: timestamp("unproven_since", { withTimezone: true }),
    /** When we asked Vercel to add it (it may be on the project from then on: "adding")... */
    addedAt: timestamp("added_at", { withTimezone: true }),
    /** ...and when Vercel said it did ("added"). Only an added domain is ever taken off Vercel. */
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    /** A check holds the row until then (one check per domain at a time). */
    checkingUntil: timestamp("checking_until", { withTimezone: true }),
    dnsSilentSince: timestamp("dns_silent_since", { withTimezone: true }),
    releaseFailingSince: timestamp("release_failing_since", { withTimezone: true }),
    checkedAt: timestamp("checked_at", { withTimezone: true }),
    nextCheckAt: timestamp("next_check_at", { withTimezone: true }).notNull().defaultNow(),
    liveAt: timestamp("live_at", { withTimezone: true }),
    /** When the owners last got a "live" or "broken" email about it, and which. */
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    notifiedStatus: text("notified_status").$type<"live" | "broken">(),
    createdAt: createdAt(),
  },
  (t) => [
    index("board_domains_due").on(t.nextCheckAt),
    index("board_domains_host").on(t.host),
    uniqueIndex("board_domains_proven_host").on(t.host).where(sql`${t.boardId} is not null and ${t.provenAt} is not null`),
  ],
);

/** Custom domains people tried to add, for the per-board and per-person limit (src/lib/server/domains.ts `addLimit`); pruned after a day. */
export const domainChanges = pgTable(
  "domain_changes",
  {
    id: id(),
    boardId: uuid("board_id"),
    userId: text("user_id"),
    createdAt: createdAt(),
  },
  (t) => [index("domain_changes_board").on(t.boardId, t.createdAt), index("domain_changes_user").on(t.userId, t.createdAt)],
);

/**
 * One row per invite email a board sends (new or resent), for the per-board daily limit in the cloud
 * (app/admin/settings/actions.ts `inviteLimit`). Kept apart from `invites`, whose rows a resend renews and a revoke
 * deletes, so neither can wind the count back. No foreign key, like domain_changes; pruned after two days.
 */
export const inviteSends = pgTable(
  "invite_sends",
  {
    id: id(),
    boardId: uuid("board_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("invite_sends_board").on(t.boardId, t.createdAt)],
);

/**
 * Abuse reports from /report (src/lib/server/reports.ts): the board's address as the reporter gave it, the board it
 * pointed at when one matched, why, and an optional note and email. The operator is emailed each one and suspends a
 * board with scripts/suspend-board.mts. Deleted a year after they came in (src/lib/server/prune.ts).
 */
export const reports = pgTable(
  "reports",
  {
    id: id(),
    boardId: uuid("board_id").references(() => boards.id, { onDelete: "set null" }),
    url: text("url").notNull(),
    reason: text("reason").$type<ReportReason>().notNull(),
    details: text("details").notNull().default(""),
    email: text("email"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("reports_created").on(t.createdAt), index("reports_board").on(t.boardId)],
);
