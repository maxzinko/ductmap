import { describe, expect, it } from "vitest";
import {
  cleanSlugInput,
  draftSchema,
  emptyDraft,
  finishPath,
  parseReservedOwners,
  RESERVED_SLUGS,
  slugAlternatives,
  slugFromName,
  slugRule,
  stepOrder,
  tonesFor,
  validSlug,
  type Draft,
} from "./signup";
import { safeNext } from "./safe-next";

describe("validSlug", () => {
  it("takes 3 to 30 lowercase letters, digits and single dashes", () => {
    for (const ok of ["abc", "harbor", "harbor-app", "a1b", "123", "a-b-c", "x".repeat(30)]) expect(validSlug(ok), ok).toBe(true);
  });
  it("refuses everything else", () => {
    for (const bad of ["", "ab", "x".repeat(31), "Harbor", "har bor", "-harbor", "harbor-", "har--bor", "har_bor", "har.bor", "härbor", "harbor!"]) {
      expect(validSlug(bad), bad).toBe(false);
    }
  });
});

describe("cleanSlugInput", () => {
  it("keeps what can be part of a link, as it's typed", () => {
    expect(cleanSlugInput("Harbor App")).toBe("harbor-app");
    expect(cleanSlugInput("my--app")).toBe("my-app");
    expect(cleanSlugInput("-start")).toBe("start");
    expect(cleanSlugInput("my-")).toBe("my-"); // on the way to "my-app"
    expect(cleanSlugInput("Café_Crème.io")).toBe("cafe-creme-io");
    expect(cleanSlugInput("a$b%c")).toBe("abc");
    expect(cleanSlugInput("x".repeat(40))).toHaveLength(30);
  });
  it("gives a first suggestion from a product name", () => {
    expect(slugFromName("Harbor Invoicing!")).toBe("harbor-invoicing");
    expect(slugFromName("  Inkwell  ")).toBe("inkwell");
    expect(slugFromName("!!!")).toBe("");
  });
});

describe("reserved links", () => {
  it("reserves at least our own and official-looking names", () => {
    const required = "www app api admin roadmap docs help support status blog mail email ductmap static assets cdn auth login signup start billing dev test";
    for (const s of required.split(" ")) expect(RESERVED_SLUGS.has(s), s).toBe(true);
  });

  it("parses RESERVED_SLUG_OWNERS and skips entries that don't parse", () => {
    const owners = parseReservedOwners(" You@X.com:roadmap , ops@x.com:Status, broken, nobody:help, a@b.c:-bad-, :docs ");
    expect([...owners]).toEqual([
      ["roadmap", "you@x.com"],
      ["status", "ops@x.com"],
    ]);
    expect(parseReservedOwners(undefined).size).toBe(0);
    expect(parseReservedOwners("").size).toBe(0);
  });

  it("lets only the listed owner take a reserved link", () => {
    const owners = parseReservedOwners("you@x.com:roadmap");
    expect(slugRule("roadmap", null, owners)).toBe("reserved");
    expect(slugRule("roadmap", "someone@else.com", owners)).toBe("reserved");
    expect(slugRule("roadmap", "YOU@x.com", owners)).toBe("ok");
    // Owning one reserved word doesn't unlock the others.
    expect(slugRule("admin", "you@x.com", owners)).toBe("reserved");
  });

  it("keeps roadmap reserved when nobody owns it", () => {
    expect(slugRule("roadmap", "you@x.com", new Map())).toBe("reserved");
  });

  it("can hand an ordinary word to an owner too", () => {
    const owners = parseReservedOwners("you@x.com:harbor");
    expect(slugRule("harbor", "you@x.com", owners)).toBe("ok");
    expect(slugRule("harbor", null, owners)).toBe("reserved");
  });

  it("says invalid before anything else", () => {
    expect(slugRule("Roadmap", "you@x.com", parseReservedOwners("you@x.com:roadmap"))).toBe("invalid");
    expect(slugRule("ab", null, new Map())).toBe("invalid");
    expect(slugRule("harbor", null, new Map())).toBe("ok");
  });

  it("suggests valid, unreserved alternatives", () => {
    const alts = slugAlternatives("harbor", 2026);
    expect(alts).toContain("harbor-app");
    expect(alts).toContain("harbor-2026");
    for (const a of alts) {
      expect(validSlug(a), a).toBe(true);
      expect(RESERVED_SLUGS.has(a), a).toBe(false);
    }
    expect(slugAlternatives("x".repeat(30)).every(validSlug)).toBe(true);
    expect(slugAlternatives("harbor").includes("harbor")).toBe(false);
  });
});

describe("draftSchema", () => {
  const good = (): Draft => ({
    ...emptyDraft(),
    step: "items",
    site: { url: "https://harbor.app/", name: "Harbor", tagline: "Invoicing for agencies", color: "#5a3cf0", logoUrl: "/uploads/3f2a1b4c-1111-4222-8333-444455556666.png" },
    slug: "harbor",
    items: [{ title: "Dark mode", type: "feature", kind: "progress", sample: false }],
  });

  it("takes a complete draft, and the empty one a new page starts with", () => {
    expect(draftSchema.parse(good())).toEqual(good());
    expect(draftSchema.safeParse(emptyDraft()).success).toBe(true);
  });

  it("trims text", () => {
    const d = good();
    d.site.name = "  Harbor  ";
    d.statuses.done = " Live ";
    const out = draftSchema.parse(d);
    expect(out.site.name).toBe("Harbor");
    expect(out.statuses.done).toBe("Live");
  });

  const refuse = (change: (d: Draft) => void, path: string) => {
    const d = good();
    change(d);
    const r = draftSchema.safeParse(d);
    expect(r.success).toBe(false);
    expect(r.error!.issues[0].path.join(".")).toBe(path);
  };

  it("refuses bad links, colours, logos and addresses", () => {
    refuse((d) => (d.slug = "Not A Slug"), "slug");
    refuse((d) => (d.site.color = "red"), "site.color");
    refuse((d) => (d.site.color = "#5A3CF0"), "site.color");
    refuse((d) => (d.site.logoUrl = "https://evil.example/logo.png"), "site.logoUrl");
    refuse((d) => (d.site.logoUrl = "/uploads/../../etc/passwd"), "site.logoUrl");
    refuse((d) => (d.site.url = "javascript:alert(1)"), "site.url");
    refuse((d) => (d.site.url = "ftp://harbor.app"), "site.url");
  });

  it("refuses too much text", () => {
    refuse((d) => (d.site.name = "x".repeat(61)), "site.name");
    refuse((d) => (d.site.tagline = "x".repeat(141)), "site.tagline");
    refuse((d) => (d.statuses.planned = "x".repeat(25)), "statuses.planned");
    refuse((d) => (d.statuses.planned = "   "), "statuses.planned");
    refuse((d) => (d.items = [{ title: "x".repeat(81), type: "feature", kind: "done", sample: false }]), "items.0.title");
    refuse((d) => (d.items = Array.from({ length: 41 }, () => ({ title: "Item", type: "feature" as const, kind: "done" as const, sample: false }))), "items");
  });

  it("refuses unknown values and keys", () => {
    refuse((d) => (d.whoCanPost = "anyone" as Draft["whoCanPost"]), "whoCanPost");
    refuse((d) => (d.step = "billing" as Draft["step"]), "step");
    refuse((d) => (d.items = [{ title: "Dark mode", type: "epic" as "feature", kind: "done", sample: false }]), "items.0.type");
    refuse((d) => (d.items = [{ title: "Dark mode", type: "feature", kind: "shipped" as "done", sample: false }]), "items.0.kind");
    const extra = { ...good(), plan: "paid" };
    expect(draftSchema.safeParse(extra).success).toBe(false);
  });

  it("keeps at least one section on", () => {
    refuse((d) => (d.sections = { roadmap: false, requests: false, changelog: false }), "sections");
    const d = good();
    d.sections = { roadmap: false, requests: false, changelog: true };
    expect(draftSchema.safeParse(d).success).toBe(true);
  });
});

describe("the flow", () => {
  it("drops the items step when the roadmap is off", () => {
    expect(stepOrder({ roadmap: true, requests: true, changelog: true })).toEqual(["website", "link", "statuses", "sections", "items", "account", "live"]);
    expect(stepOrder({ roadmap: false, requests: true, changelog: true })).toEqual(["website", "link", "statuses", "sections", "account", "live"]);
  });

  it("comes back from sign-in to /start/finish for the draft, a path sign-in accepts as is", () => {
    const id = "3f2a1b4c-1111-4222-8333-444455556666";
    expect(finishPath(id)).toBe(`/start/finish?d=${id}`);
    expect(safeNext(finishPath(id))).toBe(finishPath(id));
  });

  it("picks status colours that suit the brand", () => {
    expect(tonesFor("#5a3cf0")).toEqual({ backlog: "gray", planned: "violet", progress: "amber", done: "green" });
    expect(tonesFor("#0d9488").planned).toBe("cyan");
    expect(tonesFor("#2563eb").planned).toBe("blue");
    expect(tonesFor("#f97316")).toMatchObject({ planned: "orange", progress: "violet" });
    expect(tonesFor("#18181b")).toEqual({ backlog: "gray", planned: "violet", progress: "amber", done: "green" });
    expect(tonesFor("nope").planned).toBe("violet");
  });
});
