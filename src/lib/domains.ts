/**
 * Custom domains (Ductmap Cloud, Pro): checking what an owner typed, the DNS records to show, and the status a
 * domain is in. Pure, so it's easy to test and the Settings page can check as you type; the Vercel side is
 * src/lib/server/domains.ts.
 *
 * Every domain needs two things in its DNS: the record pointing it at Vercel (CNAME, or A for a root domain), and a
 * TXT record `_ductmap-challenge.<domain>` holding the board's own random token. The token is the proof that this
 * board's owner controls the domain: pointing at Vercel alone proves nothing, since every board shares the project.
 *
 * A domain goes pending (records not seen yet) → verifying (both there, Vercel still has to confirm the domain is this
 * project's) → issuing (confirmed, HTTPS on its way) → live. Only a live domain serves the board. A live one that stops
 * checking out is broken: the board falls back to its free link until it's fixed.
 */

export type DomainStatus = "pending" | "verifying" | "issuing" | "live" | "broken";
export type DnsRecord = { type: "CNAME" | "A" | "TXT"; name: string; value: string };

/** Hosts and their subdomains no board can take: Ductmap's own (`own`, e.g. APP_URL's host and ROOT_DOMAIN) and Vercel's. */
const ALWAYS_OURS = ["ductmap.com", "ductmap.app", "vercel.app", "vercel.com", "vercel-dns.com"];

/** So `_ductmap-challenge.<host>` stays within DNS's 253 characters. */
export const MAX_HOST = 253 - "_ductmap-challenge.".length;

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export type Checked = { ok: true; host: string } | { ok: false; error: string };

const bare = (hosts: string[]) => hosts.map((h) => h.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.+$/, "")).filter(Boolean);
const under = (host: string, list: string[]) => list.some((o) => host === o || host.endsWith(`.${o}`));

/**
 * Turns what was typed into a bare host: lowercase, no scheme, path, port or trailing dot, international names in
 * punycode (`bücher.example` → `xn--bcher-kva.example`). Refuses IP addresses, single words, wildcards, hosts too long
 * for the TXT record's name, Ductmap's own domains (`own`), and the operator's deny list (`deny`, DOMAIN_DENYLIST: the
 * operator's other domains go there), each with its subdomains.
 */
export function normaliseDomain(input: string, own: string[] = [], deny: string[] = []): Checked {
  const raw = input.trim();
  if (!raw) return { ok: false, error: "Type your domain, like roadmap.yourapp.com." };
  if (raw.length > 300) return { ok: false, error: "That’s too long for a domain." };
  let host: string;
  try {
    host = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `http://${raw}`).hostname;
  } catch {
    return { ok: false, error: "That doesn’t look like a domain. Try something like roadmap.yourapp.com." };
  }
  host = host.replace(/\.+$/, "");
  if (host.startsWith("[") || /^\d+(\.\d+){3}$/.test(host)) return { ok: false, error: "Use a domain name, not an IP address." };
  const labels = host.split(".");
  if (labels.length < 2 || host.length > MAX_HOST || !labels.every((l) => LABEL.test(l)) || /^\d+$/.test(labels.at(-1)!)) {
    return { ok: false, error: "That doesn’t look like a domain. Try something like roadmap.yourapp.com." };
  }
  if (under(host, [...ALWAYS_OURS, ...bare(own)])) return { ok: false, error: "That’s one of Ductmap’s own addresses. Use a domain of yours." };
  if (under(host, bare(deny))) return { ok: false, error: "That domain can’t be connected here." };
  return { ok: true, host };
}

/** Second-level labels under which registrations happen one level down (harbor.co.uk, harbor.com.au). */
const SECOND_LEVEL = new Set(["co", "com", "net", "org", "gov", "ac", "edu", "ltd", "plc", "or", "ne", "go"]);

/**
 * The zone people add records in. Vercel says (it knows the public suffix list) once the domain is on the project;
 * before that, the last two labels, or three under a two-letter country's `co.`, `com.` and the like.
 */
export function apexOf(host: string, apex?: string | null) {
  if (apex) return apex;
  const l = host.split(".");
  const three = l.length >= 3 && l.at(-1)!.length === 2 && SECOND_LEVEL.has(l.at(-2)!);
  return l.slice(three ? -3 : -2).join(".");
}

/** Where the board's ownership token goes, and what it says. */
export const CHALLENGE_PREFIX = "_ductmap-challenge";
export const challengeName = (host: string) => `${CHALLENGE_PREFIX}.${host}`;
export const challengeValue = (token: string) => `ductmap-verify=${token}`;

/** What Vercel says about a domain on the project (GET /v9/projects/{id}/domains/{domain}). */
export type ProjectDomain = {
  name: string;
  apexName: string;
  verified: boolean;
  verification?: { type: string; domain: string; value: string; reason?: string }[];
};

/** What Vercel says about its DNS (GET /v6/domains/{domain}/config). */
export type DomainConfig = {
  configuredBy?: "A" | "CNAME" | "http" | "dns-01" | null;
  misconfigured: boolean;
  recommendedIPv4?: { rank: number; value: string[] }[];
  recommendedCNAME?: { rank: number; value: string }[];
  /** What DNS has now. */
  cnames?: string[];
  aValues?: string[];
};

/** Vercel's defaults, for when its recommendations aren't known yet. */
const FALLBACK_CNAME = "cname.vercel-dns.com";
const FALLBACK_A = "76.76.21.21";

const first = <T extends { rank: number }>(list: T[] | undefined) => list?.slice().sort((a, b) => a.rank - b.rank)[0];
const bareName = (v: string) => v.replace(/\.$/, "").toLowerCase();
/**
 * The record to show: the recommendation DNS already has, else Vercel's standard one while Vercel still accepts it
 * (what was shown before the domain was added), else Vercel's first. So a record shown once isn't changed mid-setup.
 */
const kept = <T extends { rank: number }>(list: T[] | undefined, has: (t: T) => boolean, standard: (t: T) => boolean) =>
  list?.find(has) ?? list?.find(standard) ?? first(list);

/** A record's name relative to the zone: `roadmap` for roadmap.yourapp.com, `@` for the apex itself. */
export const relativeName = (name: string, apex: string) => (name === apex ? "@" : name.endsWith(`.${apex}`) ? name.slice(0, -apex.length - 1) : name);

/**
 * The records to add: a CNAME for a subdomain or an A record for a root domain (values from Vercel, which can differ
 * per project), the board's ownership TXT record when `token` is given, and the TXT record Vercel asks for when the
 * domain is in use on another Vercel account.
 */
export function dnsRecords(
  host: string,
  domain: Pick<ProjectDomain, "apexName" | "verification"> | null,
  config: DomainConfig | null,
  token?: string | null,
): DnsRecord[] {
  const apex = apexOf(host, domain?.apexName);
  const records: DnsRecord[] =
    host === apex
      ? [{ type: "A", name: "@", value: kept(
              config?.recommendedIPv4,
              (r) => r.value.some((ip) => config?.aValues?.includes(ip)),
              (r) => r.value.includes(FALLBACK_A),
            )?.value[0] ?? FALLBACK_A }]
      : [
          {
            type: "CNAME",
            name: relativeName(host, apex),
            value: (
              kept(
                config?.recommendedCNAME,
                (r) => !!config?.cnames?.some((c) => bareName(c) === bareName(r.value)),
                (r) => bareName(r.value) === FALLBACK_CNAME,
              )?.value ?? FALLBACK_CNAME
            ).replace(/\.$/, ""),
          },
        ];
  if (token) records.push({ type: "TXT", name: relativeName(challengeName(host), apex), value: challengeValue(token) });
  for (const v of domain?.verification ?? []) {
    if (v.type === "TXT") records.push({ type: "TXT", name: relativeName(v.domain, apex), value: v.value });
  }
  return records;
}

/**
 * One look at a domain: whether our TXT record holds the board's token (`owned`), Vercel's answers, and whether
 * https://<host> answered as Ductmap with a valid certificate. `gone`: Vercel no longer has a domain we had added.
 */
export type Observation = {
  owned: boolean;
  verified: boolean;
  misconfigured: boolean;
  configuredBy?: DomainConfig["configuredBy"];
  https: boolean;
  gone?: boolean;
};

/** Whether everything checks out: the token in DNS, Vercel's yes, the records in place, and HTTPS answering. */
export const checksOut = (o: Observation) => o.owned && o.verified && !o.misconfigured && o.https && !o.gone;

/** A live domain is let go after this many failed checks in a row (one blip doesn't email the owner). */
export const BREAK_AFTER = 2;

/**
 * The status after a check. A domain that was never live just reports where it is. A live one stays live through one
 * failed check (the TXT record missing counts) and breaks on the second, or at once if Vercel no longer says it's this
 * project's or no longer has it. A broken one is live again as soon as everything checks out.
 */
export function nextStatus(current: DomainStatus, failures: number, o: Observation): { status: DomainStatus; failures: number } {
  const good = checksOut(o);
  if (current === "live" || current === "broken") {
    if (good) return { status: "live", failures: 0 };
    const n = failures + 1;
    return { status: current === "broken" || !o.verified || o.gone || n >= BREAK_AFTER ? "broken" : "live", failures: n };
  }
  if (good) return { status: "live", failures: 0 };
  if (!o.owned || o.misconfigured) return { status: "pending", failures: 0 };
  if (!o.verified) return { status: "verifying", failures: 0 };
  return { status: "issuing", failures: 0 };
}

/** A sentence about what's wrong, or null when nothing is. `vercelTxt`: Vercel asked for its own TXT record too. */
export function reasonFor(o: Observation, vercelTxt: boolean): string | null {
  if (checksOut(o)) return null;
  if (o.gone) return "The domain was taken off our hosting by hand. Disconnect it and add it again.";
  if (!o.owned && o.misconfigured) return "We can’t see the records yet. DNS changes usually show within minutes, sometimes up to an hour.";
  if (!o.owned) return "We can’t see the TXT record with your board’s token. It shows the domain is yours, so add it and keep it.";
  if (!o.verified && vercelTxt) return "This domain is used on another Vercel account. Add Vercel’s TXT record below too, to show it’s yours.";
  if (o.misconfigured && o.configuredBy === "http") return "The record points here through a proxy (like Cloudflare’s orange cloud). Turn the proxy off for it, so HTTPS can be issued.";
  if (o.misconfigured && o.configuredBy) return "The CNAME or A record is there, but not the one below yet. DNS changes can take up to an hour to show.";
  if (o.misconfigured) return "We can’t see the CNAME or A record yet. DNS changes usually show within minutes, sometimes up to an hour.";
  if (!o.verified) return "The records are in place. Vercel is confirming the domain.";
  return "The records are in place. The HTTPS certificate is on its way, usually within a few minutes.";
}

/**
 * When to look again. Waiting for DNS: every minute at first (in practice each run of the jobs, every hour in the
 * cloud, while Settings checks every 30 seconds for 10 minutes when it's open), then less often (5, 15, 60 minutes)
 * as the hours pass.
 * Live: every 6 hours, or in 10 minutes after a failed check. Broken: every 30 minutes.
 */
export function nextCheckIn(status: DomainStatus, failures: number, addedAt: Date, now: Date): number {
  const min = 60_000;
  if (status === "live") return failures ? 10 * min : 360 * min;
  if (status === "broken") return 30 * min;
  const age = now.getTime() - addedAt.getTime();
  if (age < 15 * min) return min;
  if (age < 2 * 60 * min) return 5 * min;
  if (age < 24 * 60 * min) return 15 * min;
  return 60 * min;
}

/** An unproven domain (no TXT token seen) is let go after this long. */
export const UNPROVEN_DAYS = 7;
/**
 * Owners hear when the domain goes live or breaks: whenever it's in a different one of the two than they last heard,
 * at most once an hour. A flap (live, broken, live again within the hour) sends nothing new; a domain still broken
 * after the hour gets its email on the next check.
 */
export const NOTIFY_COOLDOWN_MS = 3600_000;
