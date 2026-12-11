/**
 * A fake Stripe for the billing tests (src/lib/server/billing.db.test.ts): an in-memory account with Stripe's
 * behaviour where billing depends on it.
 *
 * - Errors are Stripe's own classes: StripeInvalidRequestError for 400/404 (`resource_missing`,
 *   `charge_already_refunded`), StripeAPIError for 409 and 5xx, StripeConnectionError, StripeIdempotencyError.
 * - Idempotency keys: a key used again with the same parameters gets the first answer (an error too, 5xx included, but
 *   not a 409 or a lost connection), with other parameters a StripeIdempotencyError. Refunding a payment again under a new key is `charge_already_refunded`.
 * - Cancelling sets `status` and `ended_at` (an incomplete one expires, its invoice voided); cancelling one that's
 *   cancelled already is `resource_missing`, as Stripe answers, and so is listing a missing subscription's invoices.
 * - Lists filter by `status` and are a snapshot taken when they're called.
 * - What's there of cancelling, missing objects, refunding twice and voiding was compared with the Stripe sandbox.
 * - A payment is a PaymentIntent with a charge (`pi_<invoice>`, `ch_<invoice>`), or a charge alone, or a payment
 *   recorded by hand (`method`). Refunds take either; `refundStatus` sets what a refund comes back as, and
 *   `refundOutside` is one made in the Dashboard (it returns the charge, for `charge.refunded`); `failRefund` fails one
 *   later. `refunded` holds what
 *   was refunded, by PaymentIntent or charge; adding to it is a refund made elsewhere.
 * - `fail(name, error)` makes the next call of that method throw (before it reaches Stripe, like a network error);
 *   `hold(name)` makes calls wait until released, to catch the app halfway.
 */
import Stripe from "stripe";

const { StripeAPIError, StripeAuthenticationError, StripeConnectionError, StripeIdempotencyError, StripeInvalidRequestError, StripePermissionError } =
  Stripe.errors;

export const errors = {
  missing: (id: string) => new StripeInvalidRequestError({ message: `No such object: '${id}'`, code: "resource_missing", statusCode: 404 }),
  invalid: (message: string, code?: string) => new StripeInvalidRequestError({ message, code, statusCode: 400 }),
  server: () => new StripeAPIError({ message: "An unknown error occurred", statusCode: 500 }),
  // As Stripe answers it: an invalid request (409), though trying again later is right.
  conflict: () =>
    new StripeInvalidRequestError({
      message: "There is currently another in-progress request using this Stripe-Idempotency-Key",
      code: "idempotency_key_in_use",
      statusCode: 409,
    }),
  auth: () => new StripeAuthenticationError({ message: "Invalid API Key provided", statusCode: 401 }),
  permission: () => new StripePermissionError({ message: "The provided key does not have the required permissions", statusCode: 403 }),
  idempotency: () =>
    new StripeIdempotencyError({
      message: "Keys for idempotent requests can only be used with the same parameters they were first used with.",
      type: "idempotency_error",
      statusCode: 400,
    }),
  connection: () => new StripeConnectionError({ message: "An error occurred with our connection to Stripe." }),
};

type Payment = {
  id: string;
  intent: string | null;
  charge: string | null;
  record: string | null;
  status: "paid" | "open";
  created: number;
  paidAt: number | null;
  amount: number;
};
type Invoice = {
  id: string;
  subscription: string;
  customer: string;
  status: "draft" | "open" | "paid" | "void";
  created: number;
  currency: string;
  payments: Payment[];
};
type Session = { id: string; customer: string; status: "open" | "complete" | "expired"; metadata: Record<string, string>; params?: unknown };

export function fakeStripe() {
  let clock = Math.floor(Date.now() / 1000);
  let frozen = false;
  const tick = () => (frozen ? clock : clock++);
  let n = 0;
  const next = (prefix: string) => `${prefix}_${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const subs = new Map<string, Stripe.Subscription>();
  const invoices = new Map<string, Invoice>();
  const sessions = new Map<string, Session>();
  const refunded = new Set<string>();
  const disputed = new Set<string>();
  const unvoidable = new Set<string>();
  /** What a refund of this PaymentIntent or charge comes back as ("pending", "failed"…); "succeeded" otherwise. */
  const refundStatus = new Map<string, string>();
  const refundRows: { id: string; payment: Payment; amount: number; status: string; metadata: Record<string, string> }[] = [];
  /** The payment with this PaymentIntent or charge. */
  const paymentBy = (x: string) => [...invoices.values()].flatMap((i) => i.payments).find((p) => p.intent === x || p.charge === x);
  const isRefunded = (p: Payment) => refunded.has(p.intent ?? "") || refunded.has(p.charge ?? "");
  /** A payment's refunds: the ones made here, and one for a refund made elsewhere (added to `refunded`). */
  const refundsOf = (p: Payment) => {
    const rows = refundRows.filter((r) => r.payment === p);
    return rows.length || !isRefunded(p) ? rows : [{ id: `re_elsewhere_${p.id}`, payment: p, amount: p.amount, status: "succeeded", metadata: {} }];
  };
  const refundOut = (r: (typeof refundRows)[number]) => ({
    id: r.id,
    object: "refund",
    status: r.status,
    amount: r.amount,
    payment_intent: r.payment.intent,
    charge: r.payment.charge,
    metadata: r.metadata,
  });
  const keys = new Map<string, { body: string; result?: unknown; error?: unknown }>();
  const failures = new Map<string, { error: unknown; after: boolean }[]>();
  const holds = new Map<string, { gate: Promise<void>; reached: boolean }>();
  /** What was done, in order: "cancel sub_x", "void in_x", "refund pi_x", "expire cs_x", "list-invoices sub_x"… */
  const log: string[] = [];

  /**
   * One API call: waits while held, answers from its idempotency key if that was used before, then fails if a failure is
   * queued (before acting, or after with `after`). A 5xx is kept under the key like any other answer.
   */
  async function op<T>(name: string, fn: () => T, key?: string, params?: unknown): Promise<T> {
    const hold = holds.get(name);
    if (hold) {
      hold.reached = true;
      await hold.gate;
    }
    const body = JSON.stringify(params ?? {});
    const seen = key ? keys.get(key) : undefined;
    if (seen) {
      if (seen.body !== body) throw errors.idempotency();
      if (seen.error) throw seen.error;
      return seen.result as T;
    }
    const f = failures.get(name)?.shift();
    try {
      if (f?.error && !f.after) throw f.error;
      const result = fn();
      if (f?.error) throw f.error;
      if (key) keys.set(key, { body, result });
      return result;
    } catch (error) {
      // Not kept: what never reached Stripe, and a conflict with a request still running.
      const status = (error as { statusCode?: number }).statusCode;
      if (key && status && status !== 409) keys.set(key, { body, error });
      throw error;
    }
  }

  /** Like a Stripe list: awaitable for a page, or `for await` through everything. The snapshot is taken now. */
  function list<T>(name: string, items: () => T[]) {
    const run = op(name, items);
    const page = run.then((data) => ({ object: "list", data, has_more: false }));
    // Callers use one form or the other; a failure is theirs to see through the one they use.
    page.catch(() => {});
    return Object.assign(page, {
      async *[Symbol.asyncIterator]() {
        yield* await run;
      },
    });
  }

  const copy = <T>(x: T): T => structuredClone(x);
  const sub = (id: string) => {
    const s = subs.get(id);
    if (!s) throw errors.missing(id);
    return s;
  };
  // As Stripe answers here: a 400, not a 404.
  const missingInvoice = (id: string): never => {
    throw errors.invalid(`No such invoice: '${id}'`, "resource_missing");
  };
  const invoiceOut = (i: Invoice) => ({
    id: i.id,
    object: "invoice",
    status: i.status,
    created: i.created,
    currency: i.currency,
    customer: i.customer,
    amount_paid: i.status === "paid" ? i.payments.reduce((t, p) => t + p.amount, 0) : 0,
    amount_due: i.payments.reduce((t, p) => t + p.amount, 0),
    status_transitions: { paid_at: i.status === "paid" ? Math.max(...i.payments.map((p) => p.paidAt ?? 0)) : null },
    parent: { subscription_details: { subscription: i.subscription } },
    lines: { data: [{ description: "Ductmap Cloud Pro" }] },
    invoice_pdf: null,
    hosted_invoice_url: null,
  });

  const api = {
    subscriptions: {
      retrieve: (id: string) => op("subscriptions.retrieve", () => copy(sub(id))),
      cancel: (id: string, params: unknown, opts?: Stripe.RequestOptions) =>
        op(
          "subscriptions.cancel",
          () => {
            const s = sub(id);
            // As Stripe answers: a cancelled subscription can't be found to cancel.
            if (s.status === "canceled" || s.status === "incomplete_expired") throw errors.missing(id);
            // An incomplete one expires instead, and Stripe voids its first invoice.
            s.status = s.status === "incomplete" ? "incomplete_expired" : "canceled";
            for (const i of invoices.values()) if (s.status === "incomplete_expired" && i.subscription === id && i.status === "open") i.status = "void";
            s.canceled_at = clock;
            s.ended_at = tick();
            log.push(`cancel ${id}`);
            return copy(s);
          },
          opts?.idempotencyKey,
          params,
        ),
      list: ({ customer, status }: { customer: string; status?: string }) =>
        list("subscriptions.list", () =>
          [...subs.values()]
            .filter(
              (s) => s.customer === customer && (status === "all" || (status ? s.status === status : !["canceled", "incomplete_expired"].includes(s.status))),
            )
            .map(copy),
        ),
    },
    invoices: {
      retrieve: (id: string) => op("invoices.retrieve", () => invoiceOut(invoices.get(id) ?? missingInvoice(id))),
      list: ({ customer, subscription, status }: { customer?: string; subscription?: string; status?: string }) => {
        if (subscription) log.push(`list-invoices ${subscription}`);
        return list("invoices.list", () => {
          if (subscription) sub(subscription);
          return [...invoices.values()]
            .filter((i) => (!customer || i.customer === customer) && (!subscription || i.subscription === subscription) && (!status || i.status === status))
            .sort((a, b) => b.created - a.created)
            .map(invoiceOut);
        });
      },
      voidInvoice: (id: string) =>
        op("invoices.voidInvoice", () => {
          const i = invoices.get(id);
          if (!i) throw errors.missing(id);
          if (i.status !== "open" || unvoidable.has(id)) throw errors.invalid("You can only void open invoices whose payment isn't processing.");
          i.status = "void";
          log.push(`void ${id}`);
          return invoiceOut(i);
        }),
    },
    invoicePayments: {
      list: ({ invoice, payment, status }: { invoice?: string; payment?: { payment_intent?: string }; status?: string }) =>
        list("invoicePayments.list", () =>
          (invoice ? [invoices.get(invoice) ?? missingInvoice(invoice)] : [...invoices.values()])
            .flatMap((i) => i.payments.map((p) => ({ i, p })))
            .filter(({ p }) => (!status || p.status === status) && (!payment || p.intent === payment.payment_intent))
            .map(({ i, p }) => ({
              id: p.id,
              invoice: i.id,
              status: p.status,
              created: p.created,
              amount_paid: p.status === "paid" ? p.amount : null,
              amount_requested: p.amount,
              currency: "usd",
              status_transitions: { paid_at: p.paidAt },
              payment: p.intent
                ? { type: "payment_intent", payment_intent: p.intent }
                : p.charge
                  ? { type: "charge", charge: p.charge }
                  : { type: "payment_record", payment_record: p.record },
            })),
        ),
    },
    charges: {
      retrieve: (id: string) =>
        op("charges.retrieve", () => {
          const p = [...invoices.values()].flatMap((i) => i.payments).find((x) => x.charge === id);
          if (!p) throw errors.missing(id);
          // What Stripe counts as refunded on the charge: refunds that went through or are under way (or one made
          // elsewhere, for the whole payment), plus any it counts without listing (`hideRefund`).
          const back = refundRows.filter((r) => r.payment === p && (r.status === "succeeded" || r.status === "pending" || r.status === "requires_action"));
          const amountRefunded = back.length ? back.reduce((t, r) => t + r.amount, 0) : isRefunded(p) ? p.amount : 0;
          return { id, object: "charge", payment_intent: p.intent, amount: p.amount, amount_refunded: amountRefunded, currency: "usd" };
        }),
    },
    refunds: {
      create: (params: { payment_intent?: string; charge?: string; metadata?: Record<string, string> }, opts?: Stripe.RequestOptions) =>
        op(
          "refunds.create",
          () => {
            const what = params.payment_intent ?? params.charge!;
            const payment = paymentBy(what);
            if (!payment) throw errors.missing(what);
            if (disputed.has(what)) throw errors.invalid(`Charge for ${what} has been disputed.`, "charge_disputed");
            if (isRefunded(payment)) throw errors.invalid(`Charge for ${what} has already been refunded.`, "charge_already_refunded");
            refunded.add(what);
            log.push(`refund ${what}`);
            const status = refundStatus.get(what) ?? "succeeded";
            const row = { id: next("re"), payment, amount: payment.amount, status, metadata: params.metadata ?? {} };
            refundRows.push(row);
            return { ...refundOut(row), failure_reason: status === "failed" ? "expired_or_canceled_card" : undefined };
          },
          opts?.idempotencyKey,
          params,
        ),
      list: ({ payment_intent, charge }: { payment_intent?: string; charge?: string }) =>
        list("refunds.list", () => {
          const payment = paymentBy(payment_intent ?? charge!);
          return payment ? refundsOf(payment).map(refundOut) : [];
        }),
    },
    checkout: {
      sessions: {
        list: ({ customer, status }: { customer: string; status?: string }) =>
          list("checkout.sessions.list", () => [...sessions.values()].filter((c) => c.customer === customer && (!status || c.status === status)).map(copy)),
        expire: (id: string) =>
          op("checkout.sessions.expire", () => {
            const c = sessions.get(id);
            if (!c) throw errors.missing(id);
            if (c.status !== "open") throw errors.invalid("Only open sessions can be expired.");
            c.status = "expired";
            log.push(`expire ${id}`);
            return copy(c);
          }),
        create: (params: { customer: string; metadata: Record<string, string> }) =>
          op("checkout.sessions.create", () => {
            const id = next("cs");
            sessions.set(id, { id, customer: params.customer, status: "open", metadata: params.metadata, params });
            log.push(`checkout ${id}`);
            return { id, url: `https://checkout.stripe.test/${id}` };
          }),
        retrieve: (id: string) =>
          op("checkout.sessions.retrieve", () => {
            if (!sessions.has(id)) throw errors.missing(id);
            return copy(sessions.get(id)!);
          }),
      },
    },
    prices: {
      list: ({ lookup_keys }: { lookup_keys: string[] }) => list("prices.list", () => lookup_keys.map((k) => ({ id: `price_${k}`, lookup_key: k }))),
    },
    customers: {
      create: (params: unknown, opts?: Stripe.RequestOptions) => op("customers.create", () => ({ id: next("cus") }), opts?.idempotencyKey, params),
    },
  };

  return {
    client: api as unknown as Stripe,
    log,
    sessions,
    refunded,
    disputed,
    unvoidable,
    refundStatus,
    /** A refund made in the Dashboard (or by Link's support) of `amount` (all of it by default): the charge, as `charge.refunded` carries it. */
    /**
     * A refund Stripe counts on the charge but doesn't list as done or under way (one still needing action, say): the
     * charge, for `charge.refunded`.
     */
    hideRefund(chargeOrIntent: string, amount?: number) {
      const payment = paymentBy(chargeOrIntent)!;
      refundRows.push({ id: next("re"), payment, amount: amount ?? payment.amount, status: "requires_action", metadata: {} });
      return { id: payment.charge, object: "charge", amount: payment.amount, amount_refunded: amount ?? payment.amount, payment_intent: payment.intent, currency: "usd" };
    },
    refundOutside(chargeOrIntent: string, amount?: number) {
      const payment = paymentBy(chargeOrIntent)!;
      refundRows.push({ id: next("re"), payment, amount: amount ?? payment.amount, status: "succeeded", metadata: {} });
      const back = refundRows.filter((r) => r.payment === payment && r.status === "succeeded").reduce((t, r) => t + r.amount, 0);
      if (back >= payment.amount) refunded.add(payment.charge ?? payment.intent!);
      return { id: payment.charge, object: "charge", amount: payment.amount, amount_refunded: back, refunded: back >= payment.amount, payment_intent: payment.intent, currency: "usd" };
    },
    /**
     * The latest refund of a payment fails (or is cancelled) after Stripe took it: the refund, as `refund.failed` or
     * `refund.updated` carries it. The payment counts as refunded only by what's left.
     */
    failRefund(chargeOrIntent: string, status: "failed" | "canceled" = "failed") {
      const payment = paymentBy(chargeOrIntent)!;
      const row = refundRows.filter((r) => r.payment === payment).at(-1)!;
      row.status = status;
      const back = refundRows.filter((r) => r.payment === payment && r.status === "succeeded").reduce((t, r) => t + r.amount, 0);
      if (back < payment.amount) for (const x of [payment.intent, payment.charge]) if (x) refunded.delete(x);
      return { ...refundOut(row), currency: "usd", failure_reason: status === "failed" ? "lost_or_stolen_card" : null };
    },
    /**
     * Queues an outcome for the next call of `name` ("subscriptions.cancel", "refunds.create"…): it throws `error`
     * before acting, or after acting with `after` (a timeout once Stripe did it). `null` lets that call through.
     */
    fail(name: string, error: unknown = errors.server(), opts: { after?: boolean } = {}) {
      failures.set(name, [...(failures.get(name) ?? []), { error, after: !!opts.after }]);
    },
    /** Calls of `name` wait until `release()`. `reached()` says whether one has arrived. */
    hold(name: string) {
      let release!: () => void;
      const hold = { gate: new Promise<void>((r) => (release = r)), reached: false };
      holds.set(name, hold);
      return {
        reached: () => hold.reached,
        release: () => {
          holds.delete(name);
          release();
        },
      };
    },
    /** Stops the clock: everything made from now on is in the same second. */
    freeze() {
      frozen = true;
      return clock;
    },
    /** A day later: Stripe has forgotten every idempotency key. */
    forgetKeys: () => keys.clear(),
    /** A subscription in the account, made now. */
    subscription(over: Partial<Stripe.Subscription> & { lookup?: string; priceMeta?: Record<string, string>; periodEnd?: number } = {}): Stripe.Subscription {
      const { lookup, priceMeta, periodEnd, ...rest } = over;
      const s = {
        id: next("sub"),
        object: "subscription",
        created: tick(),
        status: "active",
        customer: next("cus"),
        metadata: {},
        cancel_at_period_end: false,
        cancel_at: null,
        canceled_at: null,
        ended_at: null,
        latest_invoice: null,
        items: {
          data: [
            {
              price: { lookup_key: lookup ?? "founding_yearly", metadata: priceMeta ?? {} },
              current_period_end: periodEnd ?? Math.floor(Date.now() / 1000) + 365 * 86400,
            },
          ],
        },
        ...rest,
      } as unknown as Stripe.Subscription;
      subs.set(s.id, s);
      return copy(s);
    },
    /** Changes a subscription as Stripe has it now. */
    update(id: string, over: Partial<Stripe.Subscription>) {
      Object.assign(sub(id), over);
    },
    remove(id: string) {
      subs.delete(id);
    },
    status: (id: string) => subs.get(id)?.status ?? "missing",
    /**
     * An invoice on a subscription (its latest), paid now unless `open`, with one payment of `amount`: by card (a
     * PaymentIntent and its charge) unless `method` says a charge alone, or a payment recorded by hand.
     */
    invoice(
      subscription: string,
      opts: { status?: "open" | "paid"; paidAt?: number; amount?: number; method?: "card" | "charge" | "record" } = {},
    ) {
      const s = sub(subscription);
      const id = next("in");
      const created = tick();
      const paid = (opts.status ?? "paid") === "paid";
      const method = opts.method ?? "card";
      const payment: Payment = {
        id: `inpay_${id}`,
        intent: method === "card" ? `pi_${id}` : null,
        charge: method === "record" ? null : `ch_${id}`,
        record: method === "record" ? `pr_${id}` : null,
        status: paid ? "paid" : "open",
        created,
        paidAt: paid ? (opts.paidAt ?? created) : null,
        amount: opts.amount ?? 9000,
      };
      invoices.set(id, { id, subscription, customer: s.customer as string, status: paid ? "paid" : "open", created, currency: "usd", payments: [payment] });
      s.latest_invoice = id;
      return { ...invoiceOut(invoices.get(id)!), intent: payment.intent!, charge: payment.charge };
    },
    invoiceStatus: (id: string) => invoices.get(id)?.status,
    /** An open checkout for a customer, stamped with `instance` (or none). */
    openCheckout(customer: string, instance?: string) {
      const id = next("cs");
      sessions.set(id, { id, customer, status: "open", metadata: instance ? { ductmap_instance: instance } : {} });
      return id;
    },
  };
}
