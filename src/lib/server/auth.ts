import "server-only";
import { betterAuth, type BetterAuthPlugin } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { nextCookies } from "better-auth/next-js";
import { emailOTP, magicLink } from "better-auth/plugins";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import * as z from "zod";
import { db, schema } from "@/db";
import { nameFromEmail } from "@/components/admin/settings/model";
import { signInEmail } from "./emails";
import { appUrl, authSecret, extras, instanceName, mode, type Extras } from "./instance";
import { sendMail } from "./mail";
import { sha256 } from "./secrets";
import { SETUP_COOKIE, tokenMatches } from "./setup-token";

/**
 * Team sign-in, with Better Auth. No passwords: an email with a magic link and a 6-digit code, plus GitHub and
 * Google once their apps are set up (env vars or the setup wizard's Extras step).
 *
 * Self-hosted, nobody signs up by signing in. The owner account is made by the setup wizard (the `setupOwner`
 * endpoint below, which needs the setup token); teammates join through invites (`acceptInvite`). Every sign-in method
 * refuses unknown emails.
 *
 * In the cloud anyone can make an account: signing in with an email nobody has yet creates it (from /start, the
 * sign-up flow, or /sign-in), and so do GitHub and Google. Someone with no board lands on /start to make one.
 *
 * The instance is rebuilt when the secret or a provider changes, so saving GitHub keys in the wizard takes effect
 * without a restart.
 */

export const LINK_MINUTES = 10;

const ownerBody = z.object({ name: z.string().trim().min(1).max(80), email: z.email().max(254) });

/** Creates (or, if the owner goes back a step, updates) the one account a fresh instance has, and signs it in. */
const setupPlugin = {
  id: "ductmap-setup",
  endpoints: {
    setupOwner: createAuthEndpoint("/setup/owner", { method: "POST", body: ownerBody }, async (ctx) => {
      if (mode() !== "self" || !(await tokenMatches(ctx.getCookie(SETUP_COOKIE)))) {
        throw new APIError("FORBIDDEN", { message: "Enter the setup token first." });
      }
      const name = ctx.body.name;
      const email = ctx.body.email.toLowerCase();
      const existing = await db.select({ id: schema.users.id }).from(schema.users).limit(2);
      if (existing.length > 1) throw new APIError("CONFLICT", { message: "This instance already has a team." });
      const adapter = ctx.context.internalAdapter;
      const user = existing[0]
        ? await adapter.updateUser(existing[0].id, { name, email })
        : await adapter.createUser({ name, email, emailVerified: false }, { method: "setup" });
      const session = await adapter.createSession(user.id);
      await setSessionCookie(ctx, { session, user });
      return ctx.json({ id: user.id, name: user.name, email: user.email });
    }),
  },
} satisfies BetterAuthPlugin;

const inviteBody = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{20,100}$/), name: z.string().trim().max(80).optional() });

/**
 * Accepts a teammate invite (Settings → Team, /invite/[token]). The link was emailed to the invited address, so
 * opening it proves the address: the person is signed in straight away. Someone with no account gets one (that's
 * the only way to sign up); someone who has one is added to the board. Each link works once, for 7 days.
 */
const invitePlugin = {
  id: "ductmap-invite",
  endpoints: {
    acceptInvite: createAuthEndpoint("/invite/accept", { method: "POST", body: inviteBody }, async (ctx) => {
      const tokenHash = sha256(ctx.body.token);
      // Used up in the same statement that checks it, so a link can't be accepted twice.
      const [invite] = await db
        .update(schema.invites)
        .set({ acceptedAt: new Date() })
        .where(
          and(
            eq(schema.invites.tokenHash, tokenHash),
            isNull(schema.invites.acceptedAt),
            gt(schema.invites.expiresAt, new Date()),
            // A suspended board (scripts/suspend-board.mts) takes on nobody new.
            sql`not exists (select 1 from ${schema.boards} where ${schema.boards.id} = ${schema.invites.boardId} and ${schema.boards.suspendedAt} is not null)`,
          ),
        )
        .returning();
      if (!invite) throw new APIError("BAD_REQUEST", { message: "This invite has expired or was already used. Ask for a new one." });

      const email = invite.email.toLowerCase();
      const adapter = ctx.context.internalAdapter;
      const [found] = await db.select().from(schema.users).where(sql`lower(${schema.users.email}) = ${email}`).limit(1);
      const user = found
        ? found.emailVerified
          ? found
          : await adapter.updateUser(found.id, { emailVerified: true })
        : await adapter.createUser({ name: ctx.body.name || nameFromEmail(email), email, emailVerified: true }, { method: "invite" });
      // Already on the team (an owner who got invited by mistake, say): keep the role they have.
      await db.insert(schema.members).values({ boardId: invite.boardId, userId: user.id, role: invite.role }).onConflictDoNothing();
      const session = await adapter.createSession(user.id);
      await setSessionCookie(ctx, { session, user });
      return ctx.json({ id: user.id, email: user.email });
    }),
  },
} satisfies BetterAuthPlugin;

/**
 * Where the visitor's IP comes from, for sign-in rate limits. Behind a reverse proxy (Caddy, Traefik, nginx) the
 * proxy appends it to X-Forwarded-For; the proxies are usually on a private network, so those are trusted by
 * default. Behind Cloudflare, set CLIENT_IP_HEADER=cf-connecting-ip. Set TRUSTED_PROXIES to narrow the list.
 */
const PRIVATE_NETWORKS = ["127.0.0.1", "::1", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7"];
/** "a, b" → ["a", "b"]; unset or empty (compose passes "") → undefined, so the default applies. */
const list = (v: string | undefined) => {
  const items = v?.split(",").map((x) => x.trim()).filter(Boolean);
  return items?.length ? items : undefined;
};
function ipAddress() {
  return {
    ipAddressHeaders: list(process.env.CLIENT_IP_HEADER) ?? ["x-forwarded-for"],
    trustedProxies: list(process.env.TRUSTED_PROXIES) ?? PRIVATE_NETWORKS,
  };
}

function build(secret: string, ex: Extras) {
  // Only the cloud lets a sign-in make a new account (see the top of this file).
  const disableSignUp = mode() !== "cloud";
  const providers = {
    ...(ex.github && { github: { clientId: ex.github.clientId, clientSecret: ex.github.clientSecret, disableSignUp } }),
    ...(ex.google && { google: { clientId: ex.google.clientId, clientSecret: ex.google.clientSecret, disableSignUp } }),
  };

  const auth = betterAuth({
    appName: "Ductmap",
    baseURL: appUrl(),
    secret,
    telemetry: { enabled: false },
    database: drizzleAdapter(db, {
      provider: "pg",
      usePlural: true,
      schema: { users: schema.users, sessions: schema.sessions, accounts: schema.accounts, verifications: schema.verifications },
    }),
    advanced: { cookiePrefix: "ductmap", database: { generateId: "uuid" }, ipAddress: ipAddress() },
    // Self-hosted instances are often opened at an address other than APP_URL (a LAN IP, a new domain). Accept
    // requests from the page's own origin; links in emails still use APP_URL, and the setup check says so.
    // The app asks for sign-in emails from the server (auth.api, which skips this list) with its own limits; nobody
    // calls the HTTP endpoint, so it's closed rather than left as a way around those limits.
    disabledPaths: ["/sign-in/magic-link"],
    trustedOrigins: (request) => [appUrl(), mode() === "self" && request ? new URL(request.url).origin : null],
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    socialProviders: providers,
    // GitHub or Google links to an existing account only when the provider says the email is verified (no
    // trustedProviders override), now that anyone can sign up in the cloud.
    account: { accountLinking: { enabled: true } },
    // A new account from an email link or code has no name yet: start with one made from the address.
    databaseHooks: {
      user: { create: { before: async (user) => ({ data: { ...user, name: user.name?.trim() || nameFromEmail(user.email) } }) } },
    },
    plugins: [
      magicLink({
        disableSignUp,
        expiresIn: LINK_MINUTES * 60,
        async sendMagicLink({ email, url }) {
          // Self-hosted: same answer either way on screen, so nobody can probe which emails have accounts. The cloud
          // sends to anyone, since opening the link makes the account.
          if (disableSignUp && !(await db.query.users.findFirst({ where: eq(schema.users.email, email.toLowerCase()) }))) {
            return console.log(`[ductmap] Sign-in asked for ${email}, which has no account here.`);
          }
          const code = await auth.api.createVerificationOTP({ body: { email, type: "sign-in" } });
          await sendMail({ to: email, ...signInEmail({ instance: await instanceName(), url, code, minutes: LINK_MINUTES }) });
        },
      }),
      // Only the code half of the sign-in email: the magic link above creates it and sends both together.
      emailOTP({
        disableSignUp,
        otpLength: 6,
        expiresIn: LINK_MINUTES * 60,
        allowedAttempts: 5,
        async sendVerificationOTP() {},
      }),
      setupPlugin,
      invitePlugin,
      nextCookies(), // keep last: lets server actions set the session cookie
    ],
  });
  return auth;
}

export type Auth = ReturnType<typeof build>;

let current: { key: string; auth: Auth } | null = null;

export async function getAuth(): Promise<Auth> {
  const [secret, ex] = await Promise.all([authSecret(), extras()]);
  const key = JSON.stringify([secret.value, ex.github, ex.google]);
  if (current?.key !== key) current = { key, auth: build(secret.value, ex) };
  return current.auth;
}

/** Which buttons the sign-in page shows. */
export async function signInMethods() {
  const ex = await extras();
  return { email: true, github: !!ex.github, google: !!ex.google };
}
