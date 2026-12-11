import { describe, expect, it } from "vitest";
import { apexOf, challengeName, challengeValue, dnsRecords, nextCheckIn, nextStatus, MAX_HOST, normaliseDomain, reasonFor, type Observation } from "./domains";

const own = ["ductmap.com", "ductmap.app", "localhost"];
const host = (input: string) => {
  const r = normaliseDomain(input, own);
  return r.ok ? r.host : `error: ${r.error}`;
};

describe("normaliseDomain", () => {
  it("strips the scheme, path, query, port, trailing dot and case", () => {
    expect(host("roadmap.harbor.app")).toBe("roadmap.harbor.app");
    expect(host("  HTTPS://Roadmap.Harbor.App:8443/requests?x=1#top ")).toBe("roadmap.harbor.app");
    expect(host("roadmap.harbor.app.")).toBe("roadmap.harbor.app");
    expect(host("http://user:pw@roadmap.harbor.app/")).toBe("roadmap.harbor.app");
  });

  it("turns international names into punycode", () => {
    expect(host("roadmap.bücher.example")).toBe("roadmap.xn--bcher-kva.example");
    expect(host("ROADMAP.BÜCHER.EXAMPLE")).toBe("roadmap.xn--bcher-kva.example");
  });

  it("refuses IP addresses", () => {
    for (const ip of ["127.0.0.1", "http://10.0.0.1:3000", "[::1]", "0x7f.0.0.1", "2130706433"]) expect(host(ip)).toMatch(/^error/);
    expect(host("10.0.0.1")).toMatch(/IP address/);
  });

  it("refuses single words, wildcards, bad labels and empty input", () => {
    for (const bad of ["", "   ", "localhost", "harbor", "*.harbor.app", "-x.harbor.app", "x-.harbor.app", "a_b.harbor.app", "harbor.123", `${"a".repeat(64)}.com`, "a..b.com"]) {
      expect(host(bad)).toMatch(/^error/);
    }
  });

  it("refuses Ductmap's own domains and Vercel's, and their subdomains", () => {
    for (const ours of ["ductmap.com", "www.ductmap.com", "ductmap.app", "harbor.ductmap.app", "a.b.ductmap.app", "x.vercel.app", "cname.vercel-dns.com"]) {
      expect(host(ours)).toMatch(/Ductmap’s own/);
    }
    // ...and the deployment's own hosts, passed in (APP_URL's host, ROOT_DOMAIN), port or not.
    expect(normaliseDomain("roadmap.staging.example", ["staging.example:3000"]).ok).toBe(false);
    // A look-alike isn't a subdomain.
    expect(host("notductmap.com")).toBe("notductmap.com");
  });

  it("refuses the operator's deny list (DOMAIN_DENYLIST), with subdomains", () => {
    const deny = [" Acme.io ", "", "other.dev."];
    expect(normaliseDomain("acme.io", own, deny)).toEqual({ ok: false, error: "That domain can’t be connected here." });
    expect(normaliseDomain("roadmap.acme.io", own, deny).ok).toBe(false);
    expect(normaliseDomain("x.other.dev", own, deny).ok).toBe(false);
    expect(normaliseDomain("notacme.io", own, deny).ok).toBe(true);
  });

  it("refuses a host too long for its TXT record's name", () => {
    const long = (n: number) => `${["a".repeat(60), "b".repeat(60), "c".repeat(60)].join(".")}.${"d".repeat(n - 187)}.com`;
    expect(long(MAX_HOST)).toHaveLength(MAX_HOST);
    expect(host(long(MAX_HOST))).toBe(long(MAX_HOST));
    expect(host(long(MAX_HOST + 1))).toMatch(/^error/);
    expect(`_ductmap-challenge.${long(MAX_HOST)}`.length).toBe(253);
  });

  it("allows a root domain and long subdomains", () => {
    expect(host("harbor.app")).toBe("harbor.app");
    expect(host("a.b.c.harbor.co.uk")).toBe("a.b.c.harbor.co.uk");
  });
});

describe("apexOf", () => {
  it("guesses the zone until Vercel says, country second levels included", () => {
    expect(apexOf("roadmap.harbor.app")).toBe("harbor.app");
    expect(apexOf("roadmap.harbor.co.uk")).toBe("harbor.co.uk");
    expect(apexOf("roadmap.harbor.com.au")).toBe("harbor.com.au");
    expect(apexOf("roadmap.harbor.co")).toBe("harbor.co");
    expect(apexOf("roadmap.harbor.co.uk", "harbor.co.uk")).toBe("harbor.co.uk");
  });
});

describe("dnsRecords", () => {
  const config = { misconfigured: true, recommendedCNAME: [{ rank: 2, value: "other.vercel-dns.com." }, { rank: 1, value: "abc.vercel-dns-017.com." }], recommendedIPv4: [{ rank: 1, value: ["216.198.79.1", "216.198.79.65"] }] };

  it("is a CNAME for a subdomain, named relative to the zone, with Vercel's first-ranked target", () => {
    expect(dnsRecords("roadmap.harbor.app", { apexName: "harbor.app" }, config)).toEqual([{ type: "CNAME", name: "roadmap", value: "abc.vercel-dns-017.com" }]);
    expect(dnsRecords("a.b.harbor.co.uk", { apexName: "harbor.co.uk" }, config)[0]).toMatchObject({ name: "a.b" });
  });

  it("is an A record for a root domain", () => {
    expect(dnsRecords("harbor.app", { apexName: "harbor.app" }, config)).toEqual([{ type: "A", name: "@", value: "216.198.79.1" }]);
  });

  it("adds the board's ownership TXT record, then the one Vercel asks for", () => {
    const d = { apexName: "harbor.app", verification: [{ type: "TXT", domain: "_vercel.harbor.app", value: "vc-domain-verify=x" }] };
    expect(dnsRecords("roadmap.harbor.app", d, config, "tok")).toEqual([
      { type: "CNAME", name: "roadmap", value: "abc.vercel-dns-017.com" },
      { type: "TXT", name: "_ductmap-challenge.roadmap", value: "ductmap-verify=tok" },
      { type: "TXT", name: "_vercel", value: "vc-domain-verify=x" },
    ]);
    expect(dnsRecords("harbor.app", null, null, "tok")[1]).toEqual({ type: "TXT", name: "_ductmap-challenge", value: "ductmap-verify=tok" });
    expect([challengeName("x.y.app"), challengeValue("t")]).toEqual(["_ductmap-challenge.x.y.app", "ductmap-verify=t"]);
  });

  it("keeps showing the recommendation DNS already has, so a record that works isn't shown as one to change", () => {
    const c = { ...config, cnames: ["other.vercel-dns.com"], recommendedIPv4: [...config.recommendedIPv4, { rank: 2, value: ["76.76.21.21"] }], aValues: ["76.76.21.21"] };
    expect(dnsRecords("roadmap.harbor.app", { apexName: "harbor.app" }, c)[0].value).toBe("other.vercel-dns.com");
    expect(dnsRecords("harbor.app", { apexName: "harbor.app" }, c)[0].value).toBe("76.76.21.21");
    expect(dnsRecords("roadmap.harbor.app", { apexName: "harbor.app" }, { ...config, cnames: ["elsewhere.example.com"] })[0].value).toBe("abc.vercel-dns-017.com");
    // Not pointed yet: Vercel's standard record (shown before it was added) while Vercel still lists it.
    const std = { misconfigured: true, recommendedCNAME: [{ rank: 1, value: "abc.vercel-dns-017.com." }, { rank: 2, value: "cname.vercel-dns.com." }] };
    expect(dnsRecords("roadmap.harbor.app", { apexName: "harbor.app" }, std)[0].value).toBe("cname.vercel-dns.com");
  });

  it("falls back to Vercel's defaults before it has answered", () => {
    expect(dnsRecords("roadmap.harbor.app", null, null)).toEqual([{ type: "CNAME", name: "roadmap", value: "cname.vercel-dns.com" }]);
  });
});

describe("nextStatus", () => {
  const seen = (o: Partial<Observation>): Observation => ({ owned: true, verified: true, misconfigured: false, https: true, ...o });
  const notPointed = seen({ misconfigured: true, https: false });
  const unverified = seen({ verified: false, https: false });
  const noCert = seen({ https: false });
  const noTxt = seen({ owned: false });

  it("walks a new domain from DNS to live", () => {
    expect(nextStatus("pending", 0, notPointed).status).toBe("pending");
    expect(nextStatus("pending", 0, unverified).status).toBe("verifying");
    expect(nextStatus("verifying", 0, noCert).status).toBe("issuing");
    expect(nextStatus("issuing", 0, seen({}))).toEqual({ status: "live", failures: 0 });
  });

  it("never calls a domain live without the board's TXT record, whatever else checks out", () => {
    expect(nextStatus("pending", 0, noTxt).status).toBe("pending");
    expect(nextStatus("issuing", 0, noTxt).status).toBe("pending");
  });

  it("never calls an unverified domain live, and breaks a live one Vercel stops verifying or no longer has", () => {
    expect(nextStatus("pending", 0, seen({ verified: false })).status).toBe("verifying");
    expect(nextStatus("live", 0, seen({ verified: false })).status).toBe("broken");
    expect(nextStatus("live", 0, seen({ gone: true })).status).toBe("broken");
  });

  it("keeps a live domain through one failed check and breaks it on the second, a missing TXT record included", () => {
    const one = nextStatus("live", 0, notPointed);
    expect(one).toEqual({ status: "live", failures: 1 });
    expect(nextStatus("live", one.failures, noCert)).toEqual({ status: "broken", failures: 2 });
    expect(nextStatus("live", 1, seen({}))).toEqual({ status: "live", failures: 0 });
    expect(nextStatus("live", 0, noTxt)).toEqual({ status: "live", failures: 1 });
    expect(nextStatus("live", 1, noTxt)).toEqual({ status: "broken", failures: 2 });
  });

  it("brings a broken domain back as soon as it checks out", () => {
    expect(nextStatus("broken", 5, notPointed).status).toBe("broken");
    expect(nextStatus("broken", 5, seen({}))).toEqual({ status: "live", failures: 0 });
  });
});

describe("reasonFor", () => {
  const o = (x: Partial<Observation>): Observation => ({ owned: true, verified: true, misconfigured: false, https: true, ...x });
  it("says what's wrong, and nothing when nothing is", () => {
    expect(reasonFor(o({}), false)).toBeNull();
    expect(reasonFor(o({ owned: false, misconfigured: true, https: false }), false)).toMatch(/can’t see the records/);
    expect(reasonFor(o({ owned: false, https: false }), false)).toMatch(/TXT record with your board’s token/);
    expect(reasonFor(o({ verified: false, misconfigured: true, https: false }), true)).toMatch(/Vercel’s TXT record/);
    expect(reasonFor(o({ misconfigured: true, configuredBy: "http", https: false }), false)).toMatch(/proxy/);
    expect(reasonFor(o({ misconfigured: true, configuredBy: null, https: false }), false)).toMatch(/CNAME or A record yet/);
    expect(reasonFor(o({ https: false }), false)).toMatch(/certificate/);
    expect(reasonFor(o({ gone: true }), false)).toMatch(/taken off/);
  });
});

describe("nextCheckIn", () => {
  const added = new Date("2026-12-01T10:00:00Z");
  const at = (min: number) => new Date(added.getTime() + min * 60_000);
  it("checks a waiting domain often at first, then backs off", () => {
    expect(nextCheckIn("pending", 0, added, at(1))).toBe(60_000);
    expect(nextCheckIn("pending", 0, added, at(30))).toBe(5 * 60_000);
    expect(nextCheckIn("verifying", 0, added, at(300))).toBe(15 * 60_000);
    expect(nextCheckIn("issuing", 0, added, at(3000))).toBe(60 * 60_000);
  });
  it("re-checks a live domain every 6 hours, sooner after a failed check", () => {
    expect(nextCheckIn("live", 0, added, at(1))).toBe(6 * 3600_000);
    expect(nextCheckIn("live", 1, added, at(1))).toBe(10 * 60_000);
    expect(nextCheckIn("broken", 3, added, at(1))).toBe(30 * 60_000);
  });
});
