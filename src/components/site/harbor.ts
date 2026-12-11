import type { PreviewBrand, PreviewItem } from "@/components/setup/PublicPreview";

/**
 * Harbor, the made-up invoicing app whose public page the site shows (prototypes/shared/roadmap.js, the same story as
 * the demo seed). Its roadmap, as the hero's preview shows it.
 */
const ITEMS: [title: string, type: "feature" | "bug", kind: PreviewItem["kind"], votes: number][] = [
  ["Automatic payment reminders", "feature", "progress", 91],
  ["Recurring invoices", "feature", "progress", 88],
  ["Import from FreshBooks", "feature", "progress", 57],
  ["PDF cuts off long line items", "bug", "progress", 14],
  ["Turn tracked time into invoices", "feature", "planned", 64],
  ["Multi-currency invoices", "feature", "planned", 52],
  ["Bank transfers (SEPA, ACH)", "feature", "planned", 47],
  ["Tax summary export", "feature", "planned", 44],
  ["Audit log", "feature", "planned", 11],
  ["Duplicate receipt emails", "bug", "planned", 9],
  ["Client portal", "feature", "backlog", 36],
  ["Partial payments", "feature", "backlog", 23],
  ["Quotes and estimates", "feature", "backlog", 19],
  ["Multiple workspaces", "feature", "backlog", 14],
  ["Shareable dashboards", "feature", "backlog", 8],
  ["Chart tooltips overlap on small screens", "bug", "backlog", 3],
  ["Card payments with Stripe", "feature", "done", 66],
  ["Custom branding", "feature", "done", 35],
  ["Revenue by client", "feature", "done", 31],
  ["Import clients from CSV", "feature", "done", 28],
  ["Sign in with Google", "feature", "done", 18],
  ["Wrong due date after editing", "bug", "done", 12],
  ["Stripe payouts showing twice", "bug", "done", 6],
];

export const HARBOR: PreviewBrand = {
  name: "Harbor",
  tagline: "Invoicing and payments for small agencies",
  logoUrl: null,
  sections: { roadmap: true, requests: true, changelog: true },
  items: ITEMS.map(([title, type, kind, votes]) => ({ title, type, kind, votes, sample: false })),
  demo: true,
};
