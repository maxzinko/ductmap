/**
 * A fake Vercel (and DNS, and the HTTPS check) for the custom domain tests (src/lib/server/domains.db.test.ts): one
 * project's domains in memory, answering the way the REST API documents
 * (https://vercel.com/docs/rest-api/projects/add-a-domain-to-a-project and the pages next to it). No network.
 *
 * - `add` puts a domain on the project, unverified when it's on another Vercel account (`elsewhere`, which then wants
 *   Vercel's own TXT record, `setVercelTxt`) and verified otherwise. On the project already, or on another project
 *   (`otherProject`), it's a 409; `refuse` makes it a 400 or a 403 about the domain.
 * - `get` is null for a domain not on the project (a 404); `verify` is null (a 400) until `setVercelTxt`.
 * - `config` reports what `setDns` set: misconfigured until pointed, and the project's recommended records (null for
 *   a domain not on the project, as Vercel answers).
 * - `projectFound`: false once `projectGone` is set (a wrong VERCEL_PROJECT_ID). Asked about the wrong project, `get`
 *   and `remove` find nothing there either (a 404 for every domain), and the real project's domains stay as they are.
 * - `txt` answers from `dns` (`setTxt` / `prove`); `dnsDown` makes it not answer.
 * - `probe` is `setCert`: whether https://<domain> answers as Ductmap with a valid certificate.
 * - `fail(name, error?)` makes the next call of that method throw (a lost connection by default); `hold(name)` makes
 *   the next call wait until the returned function is called. `calls` lists every call.
 */
import { challengeName, challengeValue, type DomainConfig, type ProjectDomain } from "@/lib/domains";
import { classify, VercelError, type VercelApi } from "./vercel";

type Entry = { name: string; apexName: string; verified: boolean; token: string };

export const CNAME_TARGET = "d1d4fc829fe7bc7c.vercel-dns-017.com.";
export const A_TARGET = "216.198.79.1";

export const vercelError = (status: number, code: string | null, message: string, body: { domain?: string } = {}) =>
  new VercelError(message, status, code, classify(status, code, body));

export class FakeVercel implements VercelApi {
  project = new Map<string, Entry>();
  /** Domains used on another Vercel account: adding one needs Vercel's TXT record. */
  elsewhere = new Set<string>();
  /** Domains on another project: adding one is a 409. */
  otherProject = new Set<string>();
  refuse = new Map<string, 400 | 403>();
  /** The project isn't there (a wrong VERCEL_PROJECT_ID): `projectFound` is false. */
  projectGone = false;
  dnsConfig = new Map<string, Pick<DomainConfig, "misconfigured" | "configuredBy">>();
  vercelTxt = new Set<string>();
  dns = new Map<string, string[]>();
  dnsDown = false;
  cert = new Set<string>();
  calls: string[] = [];
  private failing = new Map<keyof VercelApi, Error>();
  private holding = new Map<keyof VercelApi, Promise<void>>();
  private n = 0;

  setDns(name: string, pointed: boolean, configuredBy: DomainConfig["configuredBy"] = pointed ? "CNAME" : null) {
    this.dnsConfig.set(name, { misconfigured: !pointed, configuredBy });
  }
  /** Sets the TXT records at a name. */
  setTxt(name: string, values: string[]) {
    this.dns.set(name, values);
  }
  /** Puts a board's token in the domain's `_ductmap-challenge` TXT record (next to whatever is there). */
  prove(host: string, token: string) {
    const name = challengeName(host);
    this.dns.set(name, [...(this.dns.get(name) ?? []), challengeValue(token)]);
  }
  setVercelTxt(name: string) {
    this.vercelTxt.add(name);
  }
  setCert(name: string, on = true) {
    if (on) this.cert.add(name);
    else this.cert.delete(name);
  }
  fail(name: keyof VercelApi, error: Error = new TypeError("fetch failed")) {
    this.failing.set(name, error);
  }
  hold(name: keyof VercelApi): () => void {
    let release!: () => void;
    this.holding.set(name, new Promise<void>((r) => (release = r)));
    return release;
  }

  private async enter(name: keyof VercelApi, arg: string) {
    this.calls.push(`${name} ${arg}`);
    const held = this.holding.get(name);
    if (held) {
      this.holding.delete(name);
      await held;
    }
    const error = this.failing.get(name);
    if (error) {
      this.failing.delete(name);
      throw error;
    }
  }

  private view(e: Entry): ProjectDomain {
    return {
      name: e.name,
      apexName: e.apexName,
      verified: e.verified,
      ...(!e.verified && { verification: [{ type: "TXT", domain: `_vercel.${e.apexName}`, value: `vc-domain-verify=${e.name},${e.token}`, reason: "pending_domain_verification" }] }),
    };
  }

  async add(name: string) {
    await this.enter("add", name);
    const refused = this.refuse.get(name);
    if (refused === 403) throw vercelError(403, "forbidden", `You don't have access to "${name}"`, { domain: name });
    if (refused === 400) throw vercelError(400, "invalid_domain", "The domain is not valid");
    if (this.project.has(name) || this.otherProject.has(name)) throw vercelError(409, "domain_already_in_use", "Domain already in use");
    const apexName = name.split(".").slice(-2).join(".");
    const e = { name, apexName, verified: !this.elsewhere.has(name), token: `t${++this.n}` };
    this.project.set(name, e);
    return this.view(e);
  }

  async get(name: string) {
    await this.enter("get", name);
    const e = this.projectGone ? undefined : this.project.get(name);
    return e ? this.view(e) : null;
  }

  async verify(name: string) {
    await this.enter("verify", name);
    const e = this.project.get(name);
    if (!e || (!e.verified && !this.vercelTxt.has(name))) return null;
    e.verified = true;
    // Verify answers without the challenge list.
    return { name: e.name, apexName: e.apexName, verified: true };
  }

  async remove(name: string) {
    await this.enter("remove", name);
    return !this.projectGone && this.project.delete(name);
  }

  async config(name: string): Promise<DomainConfig | null> {
    await this.enter("config", name);
    // Like Vercel: nothing about a domain that isn't on the project.
    if (this.projectGone || !this.project.has(name)) return null;
    const d = this.dnsConfig.get(name) ?? { misconfigured: true, configuredBy: null };
    // Customers follow the records shown before the domain is added: Vercel's standard ones (still accepted, ranked 2).
    const pointed = !d.misconfigured;
    return {
      ...d,
      recommendedCNAME: [{ rank: 1, value: CNAME_TARGET }, { rank: 2, value: "cname.vercel-dns.com." }],
      recommendedIPv4: [{ rank: 1, value: [A_TARGET] }, { rank: 2, value: ["76.76.21.21"] }],
      cnames: pointed && d.configuredBy === "CNAME" ? ["cname.vercel-dns.com"] : [],
      aValues: pointed && d.configuredBy === "A" ? ["76.76.21.21"] : [],
    };
  }

  async projectFound() {
    await this.enter("projectFound", "");
    return !this.projectGone;
  }

  async txt(name: string) {
    await this.enter("txt", name);
    return this.dnsDown ? null : (this.dns.get(name) ?? []);
  }

  async probe(name: string) {
    await this.enter("probe", name);
    return this.cert.has(name);
  }
}
