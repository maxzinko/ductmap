import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { Resolver } from "node:dns/promises";
import type { DomainConfig, ProjectDomain } from "@/lib/domains";

/**
 * What custom domains ask the outside world: the few Vercel REST API calls (Ductmap Cloud runs on Vercel, and a
 * board's domain is added to the same project), a DNS lookup and an HTTPS request. Plain fetch, no SDK. Docs:
 * https://vercel.com/docs/rest-api/projects/add-a-domain-to-a-project and the pages next to it.
 *
 * - add: POST /v10/projects/{project}/domains
 * - get: GET /v9/projects/{project}/domains/{domain} (null when the domain isn't on the project)
 * - verify: POST /v9/projects/{project}/domains/{domain}/verify (null while Vercel's TXT record isn't there)
 * - remove: DELETE /v9/projects/{project}/domains/{domain} (false when it wasn't on the project: a wrong project
 *   answers that for every domain too, so the caller asks `projectFound` before taking it for done)
 * - projectFound: GET /v9/projects/{project} (false on a 404: checked before a domain missing from it is believed)
 * - config: GET /v6/domains/{domain}/config (is DNS pointed here, and which records Vercel recommends; null when the
 *   domain isn't on the project, which is all Vercel says about a domain before it's added)
 * - txt: the TXT records at a name, from DNS (null when DNS didn't answer)
 * - probe: whether https://<domain>/api/health answers as Ductmap with a valid certificate, the one sign that HTTPS is
 *   actually on (the API has no field for it)
 *
 * Every call's timeout is the shorter of its own and what's left of the deadline set with `withDeadline` (the
 * background jobs' budget). Off unless `VERCEL_API_TOKEN` and `VERCEL_PROJECT_ID` are set (`VERCEL_TEAM_ID` too, for
 * a team's project).
 */

export type VercelApi = {
  add(name: string): Promise<ProjectDomain>;
  get(name: string): Promise<ProjectDomain | null>;
  verify(name: string): Promise<ProjectDomain | null>;
  remove(name: string): Promise<boolean>;
  config(name: string): Promise<DomainConfig | null>;
  projectFound(): Promise<boolean>;
  txt(name: string): Promise<string[] | null>;
  probe(name: string): Promise<boolean>;
};

/**
 * How to take a refusal:
 * - `config`: our setup is wrong (token, team, project, payment): tell the operator, try again later;
 * - `refused`: Vercel won't take this domain, and asking again won't change that;
 * - `later`: rate limited, Vercel failing, or a deployment not ready: try again later.
 */
export type Failure = "config" | "refused" | "later";

/** A refusal from Vercel: the HTTP status, Vercel's `error.code`, and how to take it. */
export class VercelError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null,
    readonly kind: Failure,
  ) {
    super(message);
  }
}

/**
 * Vercel's `error.code`s this relies on. Which code Vercel sends for what isn't fully documented, so these are
 * assumptions to confirm on the first real domain; anything else is taken as "try later" and logged with its body.
 * - our setup: a missing project or team, or a token Vercel refuses (`forbidden` without a domain in the body);
 * - a domain that isn't on the project: 404 `not_found` / `domain_not_found`;
 * - Vercel won't take the domain: any 409, a 403 whose body names the domain, or these codes on a 400.
 */
export const CONFIG_CODES = new Set(["project_not_found", "team_not_found", "forbidden", "invalid_token", "not_authorized", "payment_required"]);
export const MISSING_CODES = new Set(["not_found", "domain_not_found"]);
export const REFUSED_CODES = new Set(["domain_already_in_use", "domain_taken", "domain_already_exists", "invalid_domain", "domain_not_allowed"]);

/** How to take Vercel's answer: by HTTP status and `error.code` only, never by its wording. */
export function classify(status: number, code: string | null, body: { domain?: unknown } = {}): Failure {
  if (status === 401 || status === 402) return "config";
  if (status === 429 || status >= 500) return "later";
  if (code === "project_not_found" || code === "team_not_found") return "config";
  if (status === 403 && body.domain) return "refused";
  if (code && CONFIG_CODES.has(code)) return "config";
  if (status === 409) return "refused";
  if (code && (REFUSED_CODES.has(code) || (status === 404 && MISSING_CODES.has(code)))) return "refused";
  return "later";
}

/** A 404 that means "that domain isn't on the project" (not a missing project or team, nor an unknown code). */
export const isMissingDomain = (status: number, code: string | null) => status === 404 && !!code && MISSING_CODES.has(code);

export const vercelOn = () => !!process.env.VERCEL_API_TOKEN && !!process.env.VERCEL_PROJECT_ID;

let override: VercelApi | null = null;

/** For tests: use this instead of the real API. */
export function setVercelForTests(fake: VercelApi | null) {
  override = fake;
}

export const vercel = (): VercelApi => override ?? rest;

const deadline = new AsyncLocalStorage<number>();

/** Runs `fn` with every call in it finishing by `end` (a Date.now() time). */
export const withDeadline = <T>(end: number, fn: () => Promise<T>) => (Number.isFinite(end) ? deadline.run(end, fn) : fn());

/** `ms`, or less if the deadline is closer; never under a second. */
export function timeoutMs(ms: number) {
  const end = deadline.getStore();
  return end === undefined ? ms : Math.max(1_000, Math.min(ms, end - Date.now()));
}

/**
 * One request. Throws Vercel's refusal as a VercelError. With `missing`, a domain that isn't on the project is null
 * (only a 404 with a missing-domain code: a missing project or team is never taken for it). With `unverified`, a 400
 * from verify (Vercel's TXT record not there yet) is null.
 */
async function request<T>(method: string, path: string, opts: { body?: unknown; query?: Record<string, string>; missing?: boolean; unverified?: boolean } = {}): Promise<T | null> {
  const token = process.env.VERCEL_API_TOKEN;
  if (!token) throw new Error("Custom domains aren't set up: VERCEL_API_TOKEN is missing.");
  const url = new URL(path, "https://api.vercel.com");
  const team = process.env.VERCEL_TEAM_ID;
  if (team) url.searchParams.set("teamId", team);
  for (const [k, v] of Object.entries(opts.query ?? {})) url.searchParams.set(k, v);
  const res = await fetch(url, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(opts.body !== undefined && { "content-type": "application/json" }) },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    signal: AbortSignal.timeout(timeoutMs(10_000)),
  });
  const data = (await res.json().catch(() => null)) as (T & { error?: { code?: string; message?: string; domain?: unknown } }) | null;
  if (res.ok) return data;
  const code = data?.error?.code ?? null;
  const message = data?.error?.message ?? `Vercel answered ${res.status}`;
  if (opts.missing && isMissingDomain(res.status, code)) return null;
  if (opts.unverified && res.status === 400 && !(code && CONFIG_CODES.has(code))) return null;
  const kind = classify(res.status, code, data?.error ?? {});
  if (kind === "later" && res.status !== 429 && res.status < 500) {
    console.error(`[ductmap] Vercel answered ${method} ${url.pathname} with ${res.status} we don't know:`, JSON.stringify(data)?.slice(0, 500));
  }
  throw new VercelError(message, res.status, code, kind);
}

const project = () => encodeURIComponent(process.env.VERCEL_PROJECT_ID ?? "");
const enc = encodeURIComponent;

/** DNS answers that mean "no such record" rather than "DNS didn't answer". */
const NO_RECORD = new Set(["ENODATA", "ENOTFOUND", "NXDOMAIN"]);

const rest: VercelApi = {
  add: async (name) => (await request<ProjectDomain>("POST", `/v10/projects/${project()}/domains`, { body: { name } }))!,
  get: (name) => request<ProjectDomain>("GET", `/v9/projects/${project()}/domains/${enc(name)}`, { missing: true }),
  verify: (name) => request<ProjectDomain>("POST", `/v9/projects/${project()}/domains/${enc(name)}/verify`, { unverified: true }),
  remove: async (name) => {
    try {
      await request("DELETE", `/v9/projects/${project()}/domains/${enc(name)}`);
      return true;
    } catch (error) {
      if (error instanceof VercelError && isMissingDomain(error.status, error.code)) return false;
      throw error;
    }
  },
  projectFound: async () => {
    try {
      return !!(await request("GET", `/v9/projects/${project()}`));
    } catch (error) {
      if (error instanceof VercelError && error.status === 404) return false;
      throw error;
    }
  },
  config: (name) => request<DomainConfig>("GET", `/v6/domains/${enc(name)}/config`, { query: { projectIdOrName: process.env.VERCEL_PROJECT_ID ?? "" }, missing: true }),
  txt: async (name) => {
    try {
      const r = new Resolver({ timeout: timeoutMs(5_000), tries: 1 });
      return (await r.resolveTxt(name)).map((chunks) => chunks.join(""));
    } catch (error) {
      return NO_RECORD.has((error as { code?: string }).code ?? "") ? [] : null;
    }
  },
  probe: (name) => probeHealth(`https://${name}/api/health`),
};

/**
 * Whether `url` (a board's https://<domain>/api/health) answers 2xx with Ductmap's marker: proof the certificate is
 * valid (fetch refuses an invalid one) and the domain reaches this app, not a parking page or another proxy.
 */
export async function probeHealth(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(timeoutMs(5_000)) });
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return false;
    }
    const body = (await res.json().catch(() => null)) as { app?: unknown } | null;
    return body?.app === "ductmap";
  } catch {
    return false;
  }
}
