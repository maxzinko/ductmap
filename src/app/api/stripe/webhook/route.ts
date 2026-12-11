import { connection } from "next/server";
import { billingOn, handleEvent, stripe } from "@/lib/server/billing";

/**
 * Stripe's webhook (cloud, app host only; see src/proxy.ts). The signature is checked against the raw body with
 * STRIPE_WEBHOOK_SECRET: one secret, or several comma-separated while an endpoint is being replaced. Each event only
 * names a subscription, which `handleEvent` fetches fresh from Stripe, so a repeated or late event can't roll a
 * board's plan back. A failure (Stripe unreachable, a board's lock busy) answers 500, and Stripe retries; a request
 * Stripe refuses for good is an alert instead (`handleEvent`), so an event never fails forever.
 */
/** A board's lock can be waited on and Stripe asked a few times; past a minute Stripe has given up and retries anyway. */
export const maxDuration = 60;

export async function POST(request: Request) {
  await connection();
  // Comma-separated, so a new endpoint's secret can go in next to the old one while the endpoint is replaced.
  const secrets = (process.env.STRIPE_WEBHOOK_SECRET ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  if (!billingOn() || !secrets.length) return new Response("Not found", { status: 404 });
  const signature = request.headers.get("stripe-signature");
  if (!signature) return new Response("Missing signature", { status: 400 });
  const body = await request.text();
  let event;
  for (const secret of secrets) {
    try {
      event = await stripe().webhooks.constructEventAsync(body, signature, secret);
      break;
    } catch {
      // Try the next secret.
    }
  }
  if (!event) return new Response("Bad signature", { status: 400 });
  try {
    await handleEvent(event);
  } catch (error) {
    console.error(`[ductmap] Stripe event ${event.id} (${event.type}) failed:`, error instanceof Error ? error.message : error);
    return new Response("Failed", { status: 500 });
  }
  return Response.json({ received: true });
}
