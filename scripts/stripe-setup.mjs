#!/usr/bin/env node
/**
 * Sets up Ductmap Cloud's Stripe account for billing (src/lib/server/billing.ts). Safe to run again: it only creates
 * or updates what's missing or different.
 *
 *   STRIPE_SECRET_KEY=sk_… node scripts/stripe-setup.mjs [--webhook-url https://ductmap.com/api/stripe/webhook] [--secret-out FILE] [--replace-webhook] [--delete-old-webhook we_…] [--live]
 *
 * A live key (sk_live_…, rk_live_…) also needs --live, so a test run never touches the real account by accident.
 *
 * - The product "Ductmap Cloud Pro" with its description, tax code txcd_10103001 (SaaS, business use; eligible for
 *   Managed Payments). An existing product with another name or description is updated to these.
 * - Four USD prices found by lookup key: paid_monthly ($12), paid_yearly ($120), founding_monthly ($9),
 *   founding_yearly ($90). A changed amount gets a new price that takes the lookup key over; the old one is archived.
 * - The customer portal: card, invoices, billing details and cancelling at the period's end. Tagged
 *   `metadata.ductmap = portal`, which the app looks for.
 * - With --webhook-url, the webhook endpoint for the events the app handles, pinned to the API version this app's
 *   Stripe library speaks. Stripe shows a new endpoint's signing secret once: it goes to --secret-out (a new file,
 *   mode 600; keep it outside the repo), never to the terminal. Set it as STRIPE_WEBHOOK_SECRET. An existing endpoint
 *   on another API version is kept as it is. Replacing it takes two runs, so no event is ever missed:
 *     1. --replace-webhook --secret-out FILE makes the new endpoint next to the old one and saves its secret. Set
 *        STRIPE_WEBHOOK_SECRET=old,new and redeploy: the app accepts both while both send.
 *     2. --delete-old-webhook we_… removes the old endpoint (only once one on this API version exists for its address).
 */
import { closeSync, openSync, writeSync } from "node:fs";
import Stripe from "stripe";

const PRODUCT = {
  name: "Ductmap Cloud Pro",
  description: "No badge, unlimited teammates and your own domain.",
  tax_code: "txcd_10103001",
  metadata: { ductmap: "paid" },
};
const PRICES = [
  { lookup_key: "paid_monthly", unit_amount: 1200, interval: "month" },
  { lookup_key: "paid_yearly", unit_amount: 12000, interval: "year" },
  { lookup_key: "founding_monthly", unit_amount: 900, interval: "month" },
  { lookup_key: "founding_yearly", unit_amount: 9000, interval: "year" },
];
// The events src/lib/server/billing.ts handles (`handleEvent`).
const EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
  "invoice.payment_failed",
  "invoice.paid",
  // Not billing's own, but money: each raises an alert, and a dispute or a full refund cancels the subscription.
  "charge.dispute.created",
  "charge.dispute.funds_withdrawn",
  "charge.dispute.closed",
  "charge.refunded",
  "radar.early_fraud_warning.created",
  "refund.failed",
  "refund.updated",
];

function arg(name) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

const key = process.env.STRIPE_SECRET_KEY;
if (!key) {
  console.error("Set STRIPE_SECRET_KEY first.");
  process.exit(1);
}
const stripe = new Stripe(key);
const live = key.startsWith("sk_live_") || key.startsWith("rk_live_");
if (live && !process.argv.includes("--live")) {
  console.error("That's a live key. Run again with --live to change the real Stripe account.");
  process.exit(1);
}
console.log(`Stripe ${live ? "LIVE" : "test"} mode.`);

// The product
// Listing, not search: search lags behind for a minute after a create, and a quick second run would make a duplicate.
let product;
for await (const p of stripe.products.list({ limit: 100 })) {
  if (p.metadata?.ductmap === "paid") {
    product = p;
    break;
  }
}
if (!product) {
  product = await stripe.products.create(PRODUCT);
  console.log(`Created the product ${product.id}.`);
} else if (product.tax_code !== PRODUCT.tax_code || product.name !== PRODUCT.name || product.description !== PRODUCT.description || !product.active) {
  product = await stripe.products.update(product.id, { name: PRODUCT.name, description: PRODUCT.description, tax_code: PRODUCT.tax_code, active: true });
  console.log(`Updated the product ${product.id}.`);
} else console.log(`Product ${product.id} is up to date.`);

// The prices
const existing = await stripe.prices.list({ lookup_keys: PRICES.map((p) => p.lookup_key), limit: 10 });
for (const want of PRICES) {
  const have = existing.data.find((p) => p.lookup_key === want.lookup_key);
  const same =
    have &&
    have.active &&
    have.product === product.id &&
    have.unit_amount === want.unit_amount &&
    have.currency === "usd" &&
    have.recurring?.interval === want.interval;
  if (same) {
    console.log(`Price ${want.lookup_key} is up to date.`);
    continue;
  }
  const price = await stripe.prices.create({
    product: product.id,
    currency: "usd",
    unit_amount: want.unit_amount,
    recurring: { interval: want.interval },
    lookup_key: want.lookup_key,
    transfer_lookup_key: true,
    tax_behavior: "exclusive",
    metadata: { ductmap: want.lookup_key },
  });
  if (have?.active) await stripe.prices.update(have.id, { active: false });
  console.log(`${have ? "Replaced" : "Created"} price ${want.lookup_key}: ${price.id}.`);
}

// The customer portal
const portal = {
  business_profile: { headline: "Ductmap Cloud: your plan, card and invoices.", privacy_policy_url: "https://ductmap.com/privacy", terms_of_service_url: "https://ductmap.com/terms" },
  features: {
    invoice_history: { enabled: true },
    payment_method_update: { enabled: true },
    customer_update: { enabled: true, allowed_updates: ["email", "address", "name", "tax_id"] },
    subscription_cancel: { enabled: true, mode: "at_period_end", cancellation_reason: { enabled: true, options: ["too_expensive", "missing_features", "switched_service", "unused", "other"] } },
    subscription_update: { enabled: false },
  },
  default_return_url: "https://ductmap.com/admin/settings#billing",
  metadata: { ductmap: "portal" },
};
const configs = await stripe.billingPortal.configurations.list({ active: true, limit: 100 });
const config = configs.data.find((c) => c.metadata?.ductmap === "portal");
if (config) {
  await stripe.billingPortal.configurations.update(config.id, portal);
  console.log(`Updated the portal configuration ${config.id}.`);
} else {
  const made = await stripe.billingPortal.configurations.create(portal);
  console.log(`Created the portal configuration ${made.id}.`);
}

// The webhook
const url = arg("--webhook-url");
const out = arg("--secret-out");
const replace = process.argv.includes("--replace-webhook");
const deleteOld = arg("--delete-old-webhook");

/** Creates the endpoint and writes its secret. The file is opened first ("wx": a new file only), so a bad path fails before Stripe makes an endpoint whose secret would have nowhere to go. */
async function createEndpoint() {
  const fd = out ? openSync(out, "wx", 0o600) : null;
  const made = await stripe.webhookEndpoints.create({ url, enabled_events: EVENTS, api_version: Stripe.API_VERSION, description: "Ductmap Cloud billing" });
  if (fd !== null) {
    writeSync(fd, `${made.secret}\n`);
    closeSync(fd);
  }
  return made;
}

if (deleteOld) {
  // Phase two of a replacement: the app has both secrets (old,new) and was redeployed; now the old endpoint goes.
  const old = await stripe.webhookEndpoints.retrieve(deleteOld);
  const twin = (await stripe.webhookEndpoints.list({ limit: 100 })).data.find((e) => e.id !== old.id && e.url === old.url && e.api_version === Stripe.API_VERSION);
  if (!twin) {
    console.error(`Not deleting ${old.id}: there's no endpoint on ${Stripe.API_VERSION} for ${old.url} to take over. Run --replace-webhook first.`);
    process.exit(1);
  }
  await stripe.webhookEndpoints.del(old.id);
  console.log(`Deleted the old webhook ${old.id}; ${twin.id} takes over. STRIPE_WEBHOOK_SECRET can now be just the new secret (redeploy after changing it).`);
} else if (url) {
  const endpoints = (await stripe.webhookEndpoints.list({ limit: 100 })).data.filter((e) => e.url === url);
  const current = endpoints.find((e) => e.api_version === Stripe.API_VERSION);
  const older = endpoints.filter((e) => e.api_version !== Stripe.API_VERSION);
  if (current) {
    await stripe.webhookEndpoints.update(current.id, { enabled_events: EVENTS, disabled: false });
    console.log(`Updated the webhook ${current.id} for ${url}. Its signing secret is unchanged.`);
    for (const o of older) console.log(`An older endpoint, ${o.id}, still sends to ${url}. Once the app has the new secret, remove it with --delete-old-webhook ${o.id}.`);
  } else if (older.length && !replace) {
    for (const o of older) await stripe.webhookEndpoints.update(o.id, { enabled_events: EVENTS, disabled: false });
    console.log(
      `Updated the webhook ${older.map((o) => o.id).join(", ")} for ${url}. It sends events on API version ${older[0].api_version ?? "the account's default"}, not ${Stripe.API_VERSION}. To replace it, run again with --replace-webhook --secret-out FILE.`,
    );
  } else {
    // A first endpoint, or phase one of a replacement: the old endpoint stays until --delete-old-webhook.
    if (older.length && !out) {
      console.error("--replace-webhook needs --secret-out FILE, to save the new endpoint's secret.");
      process.exit(1);
    }
    const made = await createEndpoint();
    if (!older.length) {
      console.log(
        out
          ? `Created the webhook ${made.id} for ${url}. Its signing secret is in ${out}: set it as STRIPE_WEBHOOK_SECRET, then delete the file.`
          : `Created the webhook ${made.id} for ${url}. Pass --secret-out to save its signing secret; Dashboard → Webhooks shows it too.`,
      );
    } else {
      console.log(`Created the webhook ${made.id} for ${url}; its secret is in ${out}. The old one, ${older.map((o) => o.id).join(", ")}, keeps working.`);
      console.warn(
        `Next: set STRIPE_WEBHOOK_SECRET to the old and new secrets, comma-separated (old,new), and redeploy. ` +
          `Then run: node scripts/stripe-setup.mjs --delete-old-webhook ${older[0].id}${live ? " --live" : ""}`,
      );
    }
  }
}
console.log("Done.");
