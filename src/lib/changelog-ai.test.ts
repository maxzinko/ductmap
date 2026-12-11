import { describe, expect, it } from "vitest";
import { aiPrompt, AiError, geminiDraft, GEMINI_URL, parseAiDraft, type AiItem } from "./changelog-ai";

const items: AiItem[] = [
  { id: "i1", title: "Recurring invoices", type: "feature", description: "Send invoices on a schedule.", tag: "new" },
  { id: "i2", title: "PDF cuts off long line items", type: "bug", description: "", tag: "fixed" },
];

describe("aiPrompt", () => {
  it("names the product, the tone and every item with its id", () => {
    const p = aiPrompt({ name: "Harbor", tagline: "invoicing for freelancers" }, items, "concise");
    expect(p).toContain("release notes for Harbor, invoicing for freelancers");
    expect(p).toContain("Concise and plain");
    expect(p).toContain("id: i1");
    expect(p).toContain("kind: bug fix (fixed)");
    expect(p).toContain("description: (none)");
  });
});

describe("parseAiDraft", () => {
  it("reads JSON, in a fence or not, and drops lines for unknown ids", () => {
    const text = '```json\n{"title":"Invoices that send themselves.","paragraphs":["Set it once.\\nGet paid."],"lines":[{"id":"i1","text":"Send invoices on a schedule."},{"id":"zz","text":"x"}]}\n```';
    expect(parseAiDraft(text, ["i1", "i2"])).toEqual({
      title: "Invoices that send themselves",
      paragraphs: ["Set it once. Get paid."],
      lines: { i1: "Send invoices on a schedule" },
    });
  });

  it("gives up on nonsense", () => {
    expect(parseAiDraft("Sorry, I can't help.", ["i1"])).toBeNull();
    expect(parseAiDraft('{"title":"","paragraphs":[]}', ["i1"])).toBeNull();
  });
});

describe("geminiDraft", () => {
  it("posts to generateContent with the key in a header", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const fake = (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"title":"Hi","paragraphs":["Text."],"lines":[]}' }] } }] }));
    }) as unknown as typeof fetch;
    const d = await geminiDraft({ key: "k-123", product: { name: "Harbor" }, items, tone: "friendly", fetchImpl: fake });
    expect(d).toEqual({ title: "Hi", paragraphs: ["Text."], lines: {} });
    expect(seen!.url).toBe(GEMINI_URL);
    expect((seen!.init.headers as Record<string, string>)["x-goog-api-key"]).toBe("k-123");
    expect(JSON.parse(String(seen!.init.body)).generationConfig.responseMimeType).toBe("application/json");
  });

  it("explains a refused key", async () => {
    const fake = (async () => new Response("{}", { status: 403 })) as unknown as typeof fetch;
    await expect(geminiDraft({ key: "bad", product: { name: "H" }, items, tone: "friendly", fetchImpl: fake })).rejects.toBeInstanceOf(AiError);
  });
});
