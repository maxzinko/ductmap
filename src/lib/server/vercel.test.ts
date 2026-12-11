/** The Vercel client's requests (paths, team, token), how it reads answers and refusals, and the HTTPS check, against a stubbed fetch. */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { classify, probeHealth, timeoutMs, vercel, VercelError, withDeadline } from "./vercel";

const saved = { ...process.env };
const fetchMock = vi.fn();

beforeEach(() => {
  Object.assign(process.env, { VERCEL_API_TOKEN: "tok", VERCEL_PROJECT_ID: "prj_1", VERCEL_TEAM_ID: "team_1" });
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterAll(() => {
  vi.unstubAllGlobals();
  process.env = saved;
});

const answer = (status: number, body: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
const sent = (i = 0) => {
  const [url, init] = fetchMock.mock.calls[i] as [URL, RequestInit];
  return { url: String(url), method: init.method, auth: (init.headers as Record<string, string>).authorization, body: init.body };
};
const refusal = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e as VercelError);

describe("vercel()", () => {
  it("adds a domain to the project, as the team, with the token", async () => {
    answer(200, { name: "roadmap.harbor.app", apexName: "harbor.app", verified: true });
    expect(await vercel().add("roadmap.harbor.app")).toMatchObject({ verified: true });
    expect(sent()).toEqual({ url: "https://api.vercel.com/v10/projects/prj_1/domains?teamId=team_1", method: "POST", auth: "Bearer tok", body: '{"name":"roadmap.harbor.app"}' });
  });

  it("reads a missing domain as null, and a refused verification as null", async () => {
    answer(404, { error: { code: "not_found", message: "Domain name not found" } });
    expect(await vercel().get("roadmap.harbor.app")).toBeNull();
    expect(sent().url).toBe("https://api.vercel.com/v9/projects/prj_1/domains/roadmap.harbor.app?teamId=team_1");
    answer(400, { error: { code: "missing_txt_record", message: "No TXT record" } });
    expect(await vercel().verify("roadmap.harbor.app")).toBeNull();
  });

  it("takes only a missing-domain code for a missing domain, never a missing project or team, nor a code it doesn't know", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    answer(404, { error: { code: "project_not_found", message: "Project not found" } });
    expect(await refusal(vercel().remove("roadmap.harbor.app"))).toMatchObject({ status: 404, kind: "config" });
    answer(404, { error: { code: "team_not_found", message: "Team not found" } });
    expect(await refusal(vercel().get("roadmap.harbor.app"))).toMatchObject({ kind: "config" });
    answer(404, { error: { code: "something_new", message: "Domain not found" } });
    expect(await refusal(vercel().get("roadmap.harbor.app"))).toMatchObject({ kind: "later" });
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("404 we don't know"), expect.stringContaining("something_new"));
    answer(404, { error: { code: "not_found", message: "Domain name not found" } });
    await expect(vercel().remove("roadmap.harbor.app")).resolves.toBe(false);
  });

  it("says whether remove took the domain off, or found it missing (for the caller to check the project)", async () => {
    answer(200, {});
    expect(await vercel().remove("roadmap.harbor.app")).toBe(true);
    expect(sent()).toMatchObject({ url: "https://api.vercel.com/v9/projects/prj_1/domains/roadmap.harbor.app?teamId=team_1", method: "DELETE" });
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    expect(await vercel().remove("roadmap.harbor.app")).toBe(true);
    answer(404, { error: { code: "domain_not_found", message: "Domain not found" } });
    expect(await vercel().remove("roadmap.harbor.app")).toBe(false);
    answer(500, { error: { code: "internal", message: "Oops" } });
    expect(await refusal(vercel().remove("roadmap.harbor.app"))).toMatchObject({ kind: "later" });
  });

  it("asks for the config with the project, and whether the project is there", async () => {
    answer(200, { misconfigured: true, configuredBy: null });
    expect(await vercel().config("roadmap.harbor.app")).toMatchObject({ misconfigured: true });
    expect(sent().url).toBe("https://api.vercel.com/v6/domains/roadmap.harbor.app/config?teamId=team_1&projectIdOrName=prj_1");
    // What Vercel answers for a domain that isn't on the project (seen on the real API).
    answer(404, { error: { code: "not_found", message: "Domain Check Config not found." } });
    expect(await vercel().config("roadmap.harbor.app")).toBeNull();
    answer(200, { id: "prj_1" });
    expect(await vercel().projectFound()).toBe(true);
    expect(sent(2).url).toBe("https://api.vercel.com/v9/projects/prj_1?teamId=team_1");
    answer(404, { error: { code: "not_found", message: "Project not found" } });
    expect(await vercel().projectFound()).toBe(false);
    answer(403, { error: { code: "forbidden", message: "Not authorized", invalidToken: true } });
    expect(await refusal(vercel().projectFound())).toMatchObject({ kind: "config" });
  });

  it("throws Vercel's refusals with the status, code and how to take them", async () => {
    answer(409, { error: { code: "domain_already_in_use", message: "Already in use" } });
    const e = await refusal(vercel().add("roadmap.harbor.app"));
    expect(e).toBeInstanceOf(VercelError);
    expect(e).toMatchObject({ status: 409, code: "domain_already_in_use", message: "Already in use", kind: "refused" });
  });

  it("leaves the team out for a personal account's project", async () => {
    delete process.env.VERCEL_TEAM_ID;
    answer(200, { name: "x.harbor.app", apexName: "harbor.app", verified: true });
    await vercel().get("x.harbor.app");
    expect(sent().url).toBe("https://api.vercel.com/v9/projects/prj_1/domains/x.harbor.app");
  });
});

describe("classify", () => {
  it("goes by status and code only: our setup, the domain refused, or try later", () => {
    expect(classify(401, "invalid_token")).toBe("config");
    expect(classify(402, "payment_required")).toBe("config");
    expect(classify(403, "forbidden")).toBe("config");
    expect(classify(403, "forbidden", { domain: "roadmap.harbor.app" })).toBe("refused");
    expect(classify(404, "project_not_found")).toBe("config");
    expect(classify(404, "team_not_found")).toBe("config");
    expect(classify(404, "not_found")).toBe("refused");
    expect(classify(400, "domain_already_in_use")).toBe("refused");
    expect(classify(400, "invalid_domain")).toBe("refused");
    expect(classify(409, "owned-on-other-team")).toBe("refused");
    // Codes it doesn't know (a deployment not ready, say) are passing until shown otherwise.
    expect(classify(400, "bad_request")).toBe("later");
    expect(classify(404, null)).toBe("later");
    expect(classify(403, "something_new")).toBe("later");
    expect(classify(429, "rate_limited")).toBe("later");
    expect(classify(503, null)).toBe("later");
  });
});

describe("probeHealth", () => {
  const url = "https://roadmap.harbor.app/api/health";
  it("is true only for a 2xx answer carrying Ductmap's marker", async () => {
    answer(200, { ok: true, db: "up", app: "ductmap" });
    expect(await probeHealth(url)).toBe(true);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: "manual" });
  });
  it("is false for another app's page, a redirect, a refusal, a proxy error or no answer", async () => {
    answer(200, { ok: true });
    expect(await probeHealth(url)).toBe(false);
    fetchMock.mockResolvedValueOnce(new Response("<html>parked</html>", { status: 200 }));
    expect(await probeHealth(url)).toBe(false);
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 308, headers: { location: "https://elsewhere.example/" } }));
    expect(await probeHealth(url)).toBe(false);
    answer(403, { app: "ductmap" });
    expect(await probeHealth(url)).toBe(false);
    answer(525, { app: "ductmap" });
    expect(await probeHealth(url)).toBe(false);
    fetchMock.mockRejectedValueOnce(Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }));
    expect(await probeHealth(url)).toBe(false);
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed", { cause: new Error("CERT_HAS_EXPIRED") }));
    expect(await probeHealth(url)).toBe(false);
  });
});

describe("withDeadline", () => {
  it("shortens timeouts to what's left, never under a second", async () => {
    expect(timeoutMs(10_000)).toBe(10_000);
    await withDeadline(Date.now() + 4_000, async () => {
      expect(timeoutMs(10_000)).toBeLessThanOrEqual(4_000);
      expect(timeoutMs(2_000)).toBe(2_000);
    });
    await withDeadline(Date.now() - 1, async () => expect(timeoutMs(10_000)).toBe(1_000));
  });
});
