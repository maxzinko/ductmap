/**
 * Ductmap Cloud's prices (PRODUCT.md, Business model), for the pricing page, the home page's teaser and Settings →
 * Plan & billing. US dollars, before tax. The plan is called Pro wherever people read it; in code, the database and
 * Stripe's lookup keys it stays `paid`.
 */

export type Billing = "monthly" | "yearly";

/** What one billing period costs, in whole dollars. */
export type Prices = { monthly: number; yearly: number };

/** Pro at the regular price. */
export const PAID: Prices = { monthly: 12, yearly: 120 };
/** The founding price, locked in for life for teams who join early. No cap on how many. */
export const FOUNDING: Prices = { monthly: 9, yearly: 90 };
/** The pricing page opens on yearly billing. */
export const DEFAULT_BILLING: Billing = "yearly";
/** Days of Pro to try before choosing, no card needed. */
export const TRIAL_DAYS = 14;
/** Free's team size, open invites included (src/lib/server/seats.ts). */
export const FREE_TEAMMATES = 5;

/** "$10", or "$7.50" when there are cents. */
export function money(amount: number): string {
  const cents = Math.round(amount * 100);
  return cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`;
}

/** What a month comes to on this billing period: yearly is the year's price spread over 12 months. */
export const perMonth = (prices: Prices, billing: Billing) => (billing === "yearly" ? prices.yearly / 12 : prices.monthly);

/** How many months a year of yearly billing saves against paying monthly (2 for $120 against $12). */
export const monthsFree = (prices: Prices) => (prices.monthly * 12 - prices.yearly) / prices.monthly;

const NUMBER_WORDS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six"];
const monthsWord = (n: number) => (Number.isInteger(n) && n < NUMBER_WORDS.length ? NUMBER_WORDS[n] : String(n));

/**
 * Pro's price as the pricing pages show it big: what a new subscriber pays now for one period (the founding price while
 * it's offered), as the whole period's price, never a yearly price spread over months. `sub` is the line under a plan
 * card's price, and `spoken` one sentence for screen readers, with both prices while the founding one is shown. `was`
 * is then the regular price for the same period, to strike through next to it ("$120"); null otherwise.
 */
export function proPrice(
  billing: Billing,
  founding: boolean,
): { big: string; per: "month" | "year"; sub: string; was: string | null; spoken: string } {
  const prices = founding ? FOUNDING : PAID;
  const yearly = billing === "yearly";
  const big = money(yearly ? prices.yearly : prices.monthly);
  const per = yearly ? "year" : "month";
  const free = yearly ? monthsFree(prices) : 0;
  const saved = free > 0 ? ` ${monthsWord(free)} month${free === 1 ? "" : "s"} free.` : "";
  const sub = yearly ? `Billed yearly.${saved}` : "Billed monthly. Cancel any time.";
  const regular = money(yearly ? PAID.yearly : PAID.monthly);
  const was = founding ? regular : null;
  const spoken = founding ? `${big} a ${per}, the founding price. The regular price is ${regular} a ${per}.` : `${big} a ${per}.${saved}`;
  return { big, per, sub, was, spoken };
}

/** "$90/yr" or "$9/mo": a price for its whole period, short. */
export const periodPrice = (prices: Prices, billing: Billing) =>
  billing === "yearly" ? `${money(prices.yearly)}/yr` : `${money(prices.monthly)}/mo`;

/** The yearly toggle's chip: "2 months free". */
export function savingChip(prices: Prices): string {
  const free = monthsFree(prices);
  return `${free} month${free === 1 ? "" : "s"} free`;
}
