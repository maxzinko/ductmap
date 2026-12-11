/**
 * Keyword similarity between requests and roadmap items: what the admin's triage suggests as a possible duplicate,
 * and how it ranks the "link to an item" and "merge into" lists. No AI, no network: words are reduced to rough stems,
 * and each shared stem counts by how rare it is on the board (a word every request uses, like "invoice" on an
 * invoicing app, tells you nothing). A word shared by two titles counts most, title against description less,
 * description against description least.
 *
 * Pure and safe to import anywhere (the server computes the hints, the client ranks the pick lists).
 */

export type Doc = { title: string; description?: string | null };

/** Words that say nothing about what is being asked for. */
const STOP = new Set(
  (
    "the and for with from into onto that this these those your our you can add let all one not are have has had " +
    "when more new option options support feature features please would could should make able way want need needs " +
    "allow get use using there them they their what which who why how send sent show shows work works after before " +
    "does doesn don isn just like also any some very really thing things time every same than then only its it's " +
    "per out off over under about via but was were been being will shall may might must here where while each such " +
    "lot lots bit much many most other others another again still even ever never always now today yet so too own " +
    "app apps page pages site user users people someone something way ways help thanks thank"
  ).split(" "),
);

const SUFFIXES = ["ations", "ation", "ments", "ment", "ingly", "ings", "ing", "ers", "er", "edly", "ed", "ly"];

/** A rough stem: drop one common ending, keep the first five letters. "reminders" and "remind" meet at "remin". */
export function stem(word: string): string {
  let w = word;
  if (w.length > 4 && w.endsWith("ies")) w = `${w.slice(0, -3)}y`;
  else {
    const suf = w.length > 5 ? SUFFIXES.find((x) => w.endsWith(x) && w.length - x.length >= 3) : undefined;
    if (suf) w = w.slice(0, -suf.length);
    else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
  }
  return w.slice(0, 5);
}

/** Letters that don't decompose into a base letter and an accent. */
const FOLD: Record<string, string> = { ł: "l", đ: "d", ø: "o", æ: "ae", œ: "oe", ß: "ss" };

/** The distinct stems of a text, stop words and very short words left out. */
export function stems(text: string | null | undefined): string[] {
  const words = (text ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[łđøæœß]/g, (c) => FOLD[c] ?? c)
    .replace(/[’']/g, "")
    .split(/[^a-z0-9]+/);
  const out = new Set<string>();
  for (const w of words) {
    if (w.length < 3 || STOP.has(w)) continue;
    const s = stem(w);
    if (!STOP.has(s)) out.add(s); // "sending" and "sender" are "send", a stop word
  }
  return [...out];
}

type Parsed = { title: Set<string>; body: Set<string> };

function parse(d: Doc): Parsed {
  const title = new Set(stems(d.title));
  return { title, body: new Set(stems(d.description).filter((s) => !title.has(s))) };
}

export type Match = { score: number; shared: number };

export type Matcher = {
  /** How alike two texts are, and how many distinct meaningful words they share. 0 for nothing in common. */
  compare: (a: Doc, b: Doc) => Match;
};

/** A score at which a match is shown as "Suggested" in a pick list. */
export const SUGGEST_SCORE = 1.2;
/** A score at which a request gets the "Possible duplicate" hint (it also needs two shared words, not one). */
export const DUPLICATE_SCORE = 2.4;

/**
 * A matcher that weighs words by how rare they are across `corpus` (every request and item on the board).
 * Texts are parsed once and remembered by identity, so ranking a list against one request stays cheap.
 */
export function matcher(corpus: Doc[]): Matcher {
  const df = new Map<string, number>();
  for (const d of corpus) {
    const p = parse(d);
    for (const s of new Set([...p.title, ...p.body])) df.set(s, (df.get(s) ?? 0) + 1);
  }
  // A word only one text uses weighs 1; a word in half the board or more weighs nothing. Scaled this way, scores
  // mean the same on a board with ten requests and one with a thousand.
  const n = Math.max(corpus.length, 2);
  const top = Math.log((n + 1) / 2) - Math.log(2) || 1;
  const weight = (s: string) => Math.max(0, Math.log((n + 1) / ((df.get(s) ?? 0) + 1)) - Math.log(2)) / top;

  const memo = new WeakMap<Doc, Parsed>();
  const parsed = (d: Doc) => {
    let p = memo.get(d);
    if (!p) memo.set(d, (p = parse(d)));
    return p;
  };

  return {
    compare(a, b) {
      const x = parsed(a);
      const y = parsed(b);
      let total = 0;
      let shared = 0;
      const add = (s: string, factor: number) => {
        const w = weight(s);
        total += factor * w;
        if (w > 0.2) shared++;
      };
      for (const s of x.title) {
        if (y.title.has(s)) add(s, 3);
        else if (y.body.has(s)) add(s, 1.25);
      }
      for (const s of x.body) {
        if (y.title.has(s)) add(s, 1.25);
        else if (y.body.has(s)) add(s, 0.5);
      }
      return { score: Math.round(total * 100) / 100, shared };
    },
  };
}

/** Candidates ordered by score, best first; ties keep their order. Zero scores stay in, at the end. */
export function rank<T extends Doc>(target: Doc, candidates: T[], m: Matcher): ({ doc: T } & Match)[] {
  return candidates
    .map((doc, i) => ({ doc, ...m.compare(target, doc), i }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map(({ doc, score, shared }) => ({ doc, score, shared }));
}

/** Whether a match is close enough to call a possible duplicate: a high score from at least two shared words. */
export const isDuplicate = (m: Match) => m.score >= DUPLICATE_SCORE && m.shared >= 2;

/** The one candidate that looks like the same ask, or null when nothing is close enough. */
export function likelyDuplicate<T extends Doc>(target: Doc, candidates: T[], m: Matcher): ({ doc: T } & Match) | null {
  const best = rank(target, candidates, m)[0];
  return best && isDuplicate(best) ? best : null;
}
