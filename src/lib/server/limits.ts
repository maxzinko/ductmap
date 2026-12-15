/**
 * Every rate limit and abuse ceiling, in one place (PRODUCT.md, "Abuse protection" lists them in words). Change a number
 * here and in that table together.
 *
 * Two kinds:
 * - `{ max, windowMs }` windows are counted in memory per process (rate-limit.ts `hit`), per IP address or per key.
 *   One self-hosted process sees everything; the cloud runs many, so these are a speed bump there, not a wall.
 * - Plain numbers are counted in the database (rows in the last hour or day), so they hold across processes.
 *
 * Self-hosted instances apply the per-IP and per-address ones that always applied; the ones marked "cloud" exist
 * because anyone can sign up there.
 */

export type Window = { max: number; windowMs: number };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const LIMITS = {
  /* ---------- team sign-in and sign-up ---------- */

  /** Sign-in emails (a link and a code) per IP. Cloud only: asking is how you sign up there. */
  signInEmailsPerIp: { max: 10, windowMs: 10 * MINUTE },
  /** Sign-in emails to one address, from anywhere (on top of the 30 s cooldown in app/sign-in/pending.ts). Cloud. */
  signInEmailsPerAddress: { max: 6, windowMs: HOUR },
  /** /start, per IP: new page drafts, link checks, website reads, logo uploads and sign-up emails. */
  signupDrafts: { max: 20, windowMs: HOUR },
  signupSlugChecks: { max: 60, windowMs: MINUTE },
  signupSiteLookups: { max: 20, windowMs: 10 * MINUTE },
  signupLogos: { max: 20, windowMs: 10 * MINUTE },
  signupEmails: { max: 10, windowMs: 10 * MINUTE },
  /** New boards one account can make in a day (database). Cloud. */
  boardsPerDay: 3,
  /** Boards one account can own at once (database). Cloud. */
  boardsOwned: 10,

  /* ---------- visitors on a public board ---------- */

  /** Confirmation emails (a code and a link) per IP. */
  visitorCodes: { max: 20, windowMs: HOUR },
  /** Code guesses per IP. */
  visitorCodeTries: { max: 30, windowMs: 10 * MINUTE },
  /** Confirmation emails to one address on one board in an hour (database; also one per 30 s). */
  visitorCodesPerAddress: 6,
  /** Confirmation emails one board sends in an hour, across all visitors (database). VISITOR_CODES_PER_HOUR changes it. */
  visitorCodesPerBoard: Number(process.env.VISITOR_CODES_PER_HOUR) || 300,
  /** The same while the board's owner hasn't verified their email (database). Cloud. */
  visitorCodesPerUnverifiedBoard: 20,
  /** The same for a board made in the last `newBoardDays` days, owner verified (database). Cloud. */
  visitorCodesPerNewBoard: 60,
  newBoardDays: 7,
  /** Requests one visitor posts in an hour (database). */
  visitorPosts: 10,
  /** Requests posted per IP, counted once the visitor is confirmed and the request checks out. Cloud, like the next
   *  three. Room for an office behind one address; each visitor also has their own 10. */
  visitorPostsPerIp: { max: 40, windowMs: HOUR },
  /** Votes and unvotes per IP. */
  votes: { max: 120, windowMs: 10 * MINUTE },
  /** Changelog subscriptions per IP. */
  subscribes: { max: 20, windowMs: HOUR },
  /** "Similar ideas" lookups while typing a request, per IP. */
  similar: { max: 120, windowMs: 10 * MINUTE },
  /** Name changes from the email-preferences page, per IP (each one refreshes the board's pages). Everywhere. */
  nameChanges: { max: 10, windowMs: HOUR },

  /* ---------- the team ---------- */

  /** Invite emails (new ones and resends) one person sends, per hour. Cloud. */
  invitesPerPerson: { max: 30, windowMs: HOUR },
  /** Invite emails to one address from one board, per hour. Cloud. */
  invitesPerAddress: { max: 3, windowMs: HOUR },
  /** Invite emails (new or resent) one board sends in a day (database, invite_sends). Cloud. */
  invitesPerBoardDay: 50,
  /** Tries at adding a custom domain per board and per person, per hour (database). */
  domainAddsPerBoard: 10,
  domainAddsPerPerson: 20,
  /** MCP requests and changes (write tools) per API key per minute (database). */
  agentRequests: 120,
  agentWrites: 30,
  /** Wrong API keys per IP before the MCP server makes it wait. */
  agentAuthFailures: { max: 20, windowMs: 10 * MINUTE },

  /* ---------- abuse reports (cloud) ---------- */

  /** Reports per IP. */
  reportsPerIp: { max: 5, windowMs: HOUR },
  /** Reports emailed to the operator in an hour, from everyone (database). Past it they're still stored, not emailed. */
  reportsEmailedPerHour: 50,
  /** Reports stored in an hour, from everyone (database); past it, the form asks people to try later or email us. */
  reportsPerHour: 500,
} as const satisfies Record<string, Window | number>;
