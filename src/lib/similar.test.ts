import { describe, expect, it } from "vitest";
import { isDuplicate, likelyDuplicate, matcher, rank, stem, stems } from "./similar";

// A small invoicing board: "invoice" and "client" are everywhere, so they shouldn't count for much.
const items = [
  { id: "recurring", title: "Recurring invoices", description: "Send invoices on a schedule: weekly, monthly or custom." },
  { id: "reminders", title: "Automatic payment reminders", description: "Friendly reminders before and after the due date." },
  { id: "quotes", title: "Quotes and estimates", description: "Send a quote and turn it into an invoice once the client approves." },
  { id: "receipts", title: "Duplicate receipt emails", description: "Some clients receive two receipts when paying by card." },
  { id: "currency", title: "Multi-currency invoices", description: "Invoice clients in 30+ currencies." },
  { id: "portal", title: "Client portal", description: "One page where a client sees all their invoices." },
];
const requests = [
  { id: "applepay", title: "Let clients pay with Apple Pay", description: "Most of our clients pay from their phone." },
  { id: "zapier", title: "Zapier integration", description: "Create invoices from deals in our CRM." },
  { id: "excel", title: "Export everything to Excel", description: "Our accountant wants a spreadsheet, not a PDF." },
];
const corpus = [...items, ...requests];

describe("stems", () => {
  it("lowercases, drops accents, stop words and short words", () => {
    expect(stems("Let clients pay with Apple Pay")).toEqual(["clien", "pay", "apple"]);
    expect(stems("Invoice in Polish złoty")).toEqual(["invoi", "polis", "zloty"]);
    expect(stems("")).toEqual([]);
    expect(stems(null)).toEqual([]);
  });

  it("meets word forms at the same stem", () => {
    expect(stem("reminders")).toBe(stem("remind"));
    expect(stem("automatically")).toBe(stem("automatic"));
    expect(stem("monthly")).toBe(stem("month"));
    expect(stem("approves")).toBe(stem("approved"));
    expect(stem("quotes")).toBe(stem("quote"));
  });

  it("treats a stop word's other forms as stop words too", () => {
    expect(stems("sending invoices from the sender")).toEqual(["invoi"]);
  });
});

describe("matcher", () => {
  const m = matcher(corpus);

  it("scores nothing in common as zero", () => {
    expect(m.compare({ title: "Two-factor authentication" }, items[0])).toEqual({ score: 0, shared: 0 });
  });

  it("is symmetric", () => {
    const a = { title: "Remind clients automatically when an invoice is late" };
    expect(m.compare(a, items[1]).score).toBe(m.compare(items[1], a).score);
  });

  it("counts a shared title word more than a word only in a description", () => {
    const inTitle = m.compare({ title: "Apple Pay at checkout" }, requests[0]);
    const inBody = m.compare({ title: "Wallets at checkout", description: "Apple Pay please" }, requests[0]);
    expect(inTitle.score).toBeGreaterThan(inBody.score);
  });

  it("gives words that every text uses no weight", () => {
    // "invoice" is in most of the corpus: sharing it alone says nothing.
    expect(m.compare({ title: "Invoices for clients" }, items[4]).shared).toBe(0);
  });
});

describe("likelyDuplicate", () => {
  const m = matcher([...corpus, { title: "Apple Pay and Google Pay at checkout" }]);

  it("finds the request or item that asks for the same thing", () => {
    expect(likelyDuplicate({ title: "Apple Pay and Google Pay at checkout", description: "Our clients pay on their phones." }, [...items, ...requests], m)?.doc.id).toBe(
      "applepay",
    );
    expect(
      likelyDuplicate({ title: "Remind clients automatically when an invoice is late", description: "Could it nudge them for me?" }, items, m)?.doc.id,
    ).toBe("reminders");
    expect(likelyDuplicate({ title: "Zapier or Make integration", description: "Create an invoice when a deal closes." }, requests, m)?.doc.id).toBe(
      "zapier",
    );
    expect(
      likelyDuplicate({ title: "Turn an approved quote into an invoice", description: "Clients approve a quote by email." }, items, m)?.doc.id,
    ).toBe("quotes");
  });

  it("needs more than one shared word", () => {
    // "receipt" is rare, but one word in common isn't the same ask.
    const r = { title: "Attach receipts and files to an invoice", description: "Expenses we re-bill need the receipt attached." };
    const best = rank(r, items, m)[0];
    expect(best.doc.id).toBe("receipts");
    expect(isDuplicate(best)).toBe(false);
    expect(likelyDuplicate(r, items, m)).toBeNull();
  });

  it("finds nothing for an unrelated request", () => {
    expect(likelyDuplicate({ title: "Invoice preview is blank in Safari" }, [...items, ...requests], m)).toBeNull();
    expect(likelyDuplicate({ title: "Anything" }, [], m)).toBeNull();
  });
});

describe("rank", () => {
  it("orders by score and keeps the given order for ties", () => {
    const m = matcher(corpus);
    const ranked = rank({ title: "Quotes to invoices", description: "Turn a quote into an invoice" }, items, m);
    expect(ranked[0].doc.id).toBe("quotes");
    const zeros = ranked.filter((r) => r.score === 0).map((r) => r.doc.id);
    expect(zeros).toEqual(items.map((i) => i.id).filter((id) => zeros.includes(id)));
  });
});
