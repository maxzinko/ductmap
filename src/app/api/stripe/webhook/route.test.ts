import Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The route only needs billing's switch, its client and the event handler: the handler is a spy here, and the
// client is a real Stripe library (signature checks need no network).
const handleEvent = vi.fn(async () => {});
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/server/billing", () => ({
  billingOn: () => process.env.DUCTMAP_MODE === "cloud" && !!process.env.STRIPE_SECRET_KEY,
  stripe: () => new Stripe(process.env.STRIPE_SECRET_KEY!),
  handleEvent: (...a: unknown[]) => handleEvent(...(a as [])),
}));

const { POST } = await import("./route");

const SECRET = "whsec_test_secret";
const env = { ...process.env };
const post = (body: string, headers: Record<string, string> = {}) => POST(new Request("http://localhost/api/stripe/webhook", { method: "POST", body, headers }));

describe("Stripe webhook route", () => {
  beforeEach(() => {
    process.env.DUCTMAP_MODE = "cloud";
    process.env.STRIPE_SECRET_KEY = "sk_test_fake";
    process.env.STRIPE_WEBHOOK_SECRET = SECRET;
    handleEvent.mockClear();
  });
  afterEach(() => {
    process.env = { ...env };
  });

  it("is a 404 when billing is off", async () => {
    process.env.STRIPE_SECRET_KEY = "";
    expect((await post("{}", { "stripe-signature": "t=1,v1=x" })).status).toBe(404);
    process.env.STRIPE_SECRET_KEY = "sk_test_fake";
    process.env.DUCTMAP_MODE = "self";
    expect((await post("{}", { "stripe-signature": "t=1,v1=x" })).status).toBe(404);
    process.env.DUCTMAP_MODE = "cloud";
    process.env.STRIPE_WEBHOOK_SECRET = "";
    expect((await post("{}", { "stripe-signature": "t=1,v1=x" })).status).toBe(404);
  });

  it("refuses a missing or bad signature", async () => {
    expect((await post("{}")).status).toBe(400);
    expect((await post("{}", { "stripe-signature": "t=1,v1=abc" })).status).toBe(400);
    expect(handleEvent).not.toHaveBeenCalled();
  });

  it("accepts any of several comma-separated secrets, the second one too, and no other", async () => {
    process.env.STRIPE_WEBHOOK_SECRET = `${SECRET}, whsec_second`;
    const body = JSON.stringify({ id: "evt_1", object: "event", type: "invoice.paid", data: { object: {} } });
    const signed = (secret: string) => ({ "stripe-signature": new Stripe("sk_test_fake").webhooks.generateTestHeaderString({ payload: body, secret }) });
    expect((await post(body, signed(SECRET))).status).toBe(200);
    expect((await post(body, signed("whsec_second"))).status).toBe(200);
    expect((await post(body, signed("whsec_other"))).status).toBe(400);
    expect(handleEvent).toHaveBeenCalledTimes(2);
  });

  it("handles a correctly signed event, and answers 500 when handling fails so Stripe retries", async () => {
    const body = JSON.stringify({ id: "evt_1", object: "event", type: "customer.subscription.updated", data: { object: { id: "sub_1" } } });
    const header = new Stripe("sk_test_fake").webhooks.generateTestHeaderString({ payload: body, secret: SECRET });
    expect((await post(body, { "stripe-signature": header })).status).toBe(200);
    expect(handleEvent).toHaveBeenCalledTimes(1);

    handleEvent.mockRejectedValueOnce(new Error("database down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await post(body, { "stripe-signature": header })).status).toBe(500);
    spy.mockRestore();
  });
});
