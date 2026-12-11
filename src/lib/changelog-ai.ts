/**
 * "Draft with AI" in the changelog composer (prototype 33): Gemini writes a title, a paragraph or two and one short
 * line per shipped item, in a tone. Optional: it only runs when the instance has a Gemini API key.
 *
 * The prompt and the parsing live here, without any I/O, so they're tested; `geminiDraft` makes the one REST call
 * (generateContent on gemini-2.5-flash, the key in the x-goog-api-key header).
 */

export type AiTone = "friendly" | "concise" | "detailed";
export type AiItem = { id: string; title: string; type: "feature" | "bug"; description: string; tag: "new" | "improved" | "fixed" };
export type AiDraft = { title: string; paragraphs: string[]; lines: Record<string, string> };

export const GEMINI_MODEL = "gemini-2.5-flash";
export const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

const TONE: Record<AiTone, string> = {
  friendly: "Friendly and warm, like a small team talking to customers they like. One or two short paragraphs.",
  concise: "Concise and plain. One paragraph of one to three sentences. No filler.",
  detailed: "Detailed and concrete: what changed, how to use it, and why it matters. One short paragraph per item.",
};

export function aiPrompt(product: { name: string; tagline?: string | null }, items: AiItem[], tone: AiTone): string {
  const list = items
    .map((i) => `- id: ${i.id}\n  kind: ${i.type === "bug" ? "bug fix" : "feature"} (${i.tag})\n  title: ${i.title}\n  description: ${i.description.trim().replace(/\s+/g, " ") || "(none)"}`)
    .join("\n");
  return [
    `You write release notes for ${product.name}${product.tagline ? `, ${product.tagline}` : ""}.`,
    "Write a changelog post about the items below, which just shipped.",
    `Tone: ${TONE[tone]}`,
    "Rules:",
    "- Plain, everyday English. Short sentences. Speak to the reader as \"you\". No hype words (revolutionary, seamless, game-changer), no emoji, no exclamation marks.",
    "- Only describe what the items say. Don't invent features, numbers or dates.",
    "- title: at most 60 characters, sentence case, no full stop, about the most important item.",
    "- paragraphs: the story in plain text, no Markdown, no lists.",
    "- lines: one entry per item, using its id, with a short line (at most 70 characters, no full stop) saying what changed.",
    "",
    "Items:",
    list,
  ].join("\n");
}

/** Asks Gemini for JSON in exactly this shape. */
export const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    title: { type: "STRING" },
    paragraphs: { type: "ARRAY", items: { type: "STRING" } },
    lines: {
      type: "ARRAY",
      items: { type: "OBJECT", properties: { id: { type: "STRING" }, text: { type: "STRING" } }, required: ["id", "text"] },
    },
  },
  required: ["title", "paragraphs", "lines"],
};

const clean = (s: unknown, max: number) =>
  typeof s === "string"
    ? s
        .replace(/[\r\n]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max)
    : "";

/**
 * Reads the model's answer: JSON (sometimes in a ```json fence) with a title, paragraphs and lines. Lines for ids
 * that weren't asked about are dropped. Null when there's no usable title or text.
 */
export function parseAiDraft(text: string, itemIds: string[]): AiDraft | null {
  const raw = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    const m = /\{[\s\S]*\}/.exec(raw);
    if (!m) return null;
    try {
      data = JSON.parse(m[0]);
    } catch {
      return null;
    }
  }
  if (!data || typeof data !== "object") return null;
  const d = data as { title?: unknown; paragraphs?: unknown; lines?: unknown };
  const title = clean(d.title, 120).replace(/\.$/, "");
  const paragraphs = (Array.isArray(d.paragraphs) ? d.paragraphs : typeof d.paragraphs === "string" ? [d.paragraphs] : [])
    .map((p) => clean(p, 1200))
    .filter(Boolean)
    .slice(0, 6);
  const lines: Record<string, string> = {};
  if (Array.isArray(d.lines)) {
    for (const l of d.lines as { id?: unknown; text?: unknown }[]) {
      const id = typeof l?.id === "string" ? l.id.trim() : "";
      const t = clean(l?.text, 160).replace(/\.$/, "");
      if (id && t && itemIds.includes(id) && !lines[id]) lines[id] = t;
    }
  }
  if (!title || !paragraphs.length) return null;
  return { title, paragraphs, lines };
}

export class AiError extends Error {}

/** One generateContent call. Throws AiError with a sentence for the person when it doesn't work out. */
export async function geminiDraft({
  key,
  product,
  items,
  tone,
  fetchImpl = fetch,
}: {
  key: string;
  product: { name: string; tagline?: string | null };
  items: AiItem[];
  tone: AiTone;
  fetchImpl?: typeof fetch;
}): Promise<AiDraft> {
  let res: Response;
  try {
    res = await fetchImpl(GEMINI_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: aiPrompt(product, items, tone) }] }],
        generationConfig: { responseMimeType: "application/json", responseSchema: RESPONSE_SCHEMA, temperature: 0.7 },
      }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new AiError("Couldn’t reach Gemini. Check the server’s internet connection and try again.");
  }
  if (res.status === 400 || res.status === 401 || res.status === 403) throw new AiError("Gemini turned the API key down. Check it in the instance settings.");
  if (res.status === 429) throw new AiError("Gemini’s rate limit for this key is used up. Try again in a minute.");
  if (!res.ok) throw new AiError("Gemini had a problem. Try again in a moment.");
  const body = (await res.json().catch(() => null)) as { candidates?: { content?: { parts?: { text?: string }[] } }[] } | null;
  const text = body?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  const draft = parseAiDraft(text, items.map((i) => i.id));
  if (!draft) throw new AiError("Gemini’s answer didn’t make a usable draft. Try again.");
  return draft;
}
