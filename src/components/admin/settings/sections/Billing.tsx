"use client";

import { useEffect, useState } from "react";
import { loadInvoices, openBillingPortal, startCheckout } from "@/app/admin/settings/actions";
import type { InvoiceRow } from "@/lib/server/billing";
import { useBoardId } from "@/components/admin/BoardPin";
import type { Period } from "@/lib/billing";
import { FOUNDING, FREE_TEAMMATES, PAID, money, monthsFree, perMonth, type Prices } from "@/lib/pricing";
import { Button } from "../../../ui/Button";
import { Icon, type IconName } from "../../../ui/Icon";
import { Segmented } from "../../../ui/Segmented";
import { Deco } from "../../../ui/Shapes";
import { Spinner } from "../../../setup/bits";
import { plural } from "../model";
import { cx, Grp, Note, Row, settingsStyles as s, useSettings, useSnack } from "../parts";
import b from "./Billing.module.css";

/** "14 November 2027". In UTC, so the server and the browser agree. */
const longDay = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function amount(cents: number, currency: string) {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency.toUpperCase()}`;
  }
}

/** What Pro adds. Features still being built say so. */
const INCLUDED: { icon: IconName; label: string; soon?: boolean }[] = [
  { icon: "group_add", label: "Unlimited teammates" },
  { icon: "verified", label: "No “Made with Ductmap” badge" },
  { icon: "language", label: "Your own domain" },
  { icon: "extension", label: "GitHub, Linear, Slack, Discord", soon: true },
  { icon: "widgets", label: "The embed widget", soon: true },
  { icon: "favorite", label: "Everything on Free" },
];

/**
 * Plan & billing (Settings, cloud with billing set up; prototypes/34 R.billing). The current plan, upgrading with
 * Stripe Checkout, and Stripe's portal for the card, invoices and cancelling. Only the owner pays or changes it;
 * everyone else sees the plan.
 */
export function BillingSection() {
  const boardId = useBoardId();
  const { data, isOwner } = useSettings();
  const snack = useSnack();
  const bill = data.billing!;
  const [period, setPeriod] = useState<Period>("yearly");
  const [busy, setBusy] = useState<"checkout" | "portal" | null>(null);

  const sub = bill.subscription;
  // The same answer the Settings header uses (BillingView.state).
  const paying = bill.state === "paying";
  const onTrial = bill.state === "trial";
  const paid = bill.state !== "free";

  // Invoices come from Stripe after the page renders, so a slow or failing Stripe never holds up Settings.
  const [invoices, setInvoices] = useState<InvoiceRow[] | "loading" | "failed">(bill.hasCustomer ? "loading" : []);
  useEffect(() => {
    if (!isOwner || !bill.hasCustomer) return;
    let live = true;
    loadInvoices(boardId).then((r) => {
      if (live) setInvoices(r.ok ? r.invoices : "failed");
    });
    return () => {
      live = false;
    };
  }, [boardId, isOwner, bill.hasCustomer]);

  const go = async (what: "checkout" | "portal") => {
    setBusy(what);
    const r = what === "checkout" ? await startCheckout(boardId, period, bill.firstPaymentOn) : await openBillingPortal(boardId);
    if (!r.ok) {
      setBusy(null);
      snack.show({ message: r.error });
      return;
    }
    location.assign(r.url);
  };

  const kicker = bill.comped
    ? "Current plan · on the house"
    : paying && sub
      ? `Current plan${sub.period ? ` · ${sub.period}` : ""}${sub.founding ? " · founding price" : ""}${
          sub.periodEnd ? ` · ${sub.cancelAtPeriodEnd ? "ends" : sub.status === "trialing" ? "first payment" : "renews"} ${longDay(sub.periodEnd)}` : ""
        }`
      : onTrial
        ? `Current plan · trial ends ${longDay(bill.trial!.endsAt)}`
        : "Current plan";

  const items: { icon: IconName; label: string }[] = paid
    ? [
        { icon: "language", label: "Your own domain" },
        { icon: "group", label: "Unlimited teammates" },
        { icon: "verified", label: "No badge" },
        { icon: "favorite", label: "Everything on Free" },
      ]
    : [
        { icon: "link", label: data.host },
        { icon: "group", label: `Up to ${FREE_TEAMMATES} teammates` },
        { icon: "verified", label: "A small “Made with Ductmap” badge" },
      ];

  const card = (
    <div className={b.plan} data-tone={paid ? "green" : "violet"} data-morph="">
      <Deco shape={paid ? ["cookie12", "burst12"] : ["flower", "clover8"]} className={b.deco} />
      <p className={b.planK}>{kicker}</p>
      <p className={b.planN}>{onTrial ? "Pro trial" : paid ? "Pro" : "Free"}</p>
      <ul className={b.list}>
        {items.map((x) => (
          <li key={x.label}>
            <Icon name={x.icon} />
            <span>{x.label}</span>
          </li>
        ))}
      </ul>
      {isOwner && bill.hasCustomer && sub && (
        <div className={b.acts}>
          <Button variant="strong" onClick={() => go("portal")} disabled={!!busy}>
            {busy === "portal" ? <Spinner /> : <Icon name="credit_card" />}
            Payment and invoices
          </Button>
          {paying && !sub.cancelAtPeriodEnd && (
            <Button variant="text" onClick={() => go("portal")} disabled={!!busy}>
              Cancel plan
            </Button>
          )}
        </div>
      )}
    </div>
  );

  const notes = (
    <>
      {sub?.status === "past_due" && (
        <Note icon="error" kind="warn" className={b.planNote}>
          <span>
            <b>Your last payment didn’t go through.</b> Stripe tries again over the next few days. Update your card in Payment and invoices to keep Pro.
          </span>
        </Note>
      )}
      {paying && sub?.cancelAtPeriodEnd && sub.periodEnd && (
        <Note icon="info" kind="info" className={b.planNote}>
          <span>
            Pro ends on <b>{longDay(sub.periodEnd)}</b>. After that the board moves to Free and keeps all its items, requests, votes and posts; a custom domain is disconnected. Changed your
            mind? Renew it in Payment and invoices.
          </span>
        </Note>
      )}
      {onTrial && (
        <Note icon="schedule" kind="info" className={b.planNote}>
          <span>
            <b>{plural(bill.trial!.daysLeft, "day")} of Pro left.</b> Nothing is charged: if you don’t upgrade, the board moves to Free on{" "}
            {longDay(bill.trial!.endsAt)} and keeps its content. A custom domain is disconnected, and the page goes back to its free link.
          </span>
        </Note>
      )}
      {!isOwner && (
        <Note icon="lock" kind="info" className={b.planNote}>
          <span>Only the board’s owner can change the plan.</span>
        </Note>
      )}
    </>
  );

  const showUpgrade = !bill.comped && !paying;
  const prices: Prices = bill.foundingOpen ? FOUNDING : PAID;
  const yearly = period === "yearly";
  const free = monthsFree(prices);
  const upgrade = (
    <div className={b.up}>
      <div className={b.upTop}>
        <div>
          <h4>Pro</h4>
          <p>Your own domain, unlimited teammates and no badge. The tools you already use are on the way.</p>
        </div>
        <Segmented<Period>
          label="Billing period"
          options={[
            { value: "monthly", label: "Monthly" },
            { value: "yearly", label: "Yearly" },
          ]}
          value={period}
          onChange={setPeriod}
        />
      </div>
      <div className={b.price}>
        <b>{money(yearly ? prices.yearly : prices.monthly)}</b>
        <span>{yearly ? "per year" : "per month"}</span>
        {yearly && free > 0 && (
          <span className={b.save}>
            {money(perMonth(prices, "yearly"))} a month, {plural(free, "month")} free
          </span>
        )}
      </div>
      {bill.foundingOpen && (
        <div className={b.founding}>
          <Icon name="star" fill />
          <span>
            <b>Founding price, locked in for as long as you stay subscribed.</b> For the first teams who join while Ductmap is new. Later, Pro is {money(PAID.monthly)} a month or{" "}
            {money(PAID.yearly)} a year.
          </span>
        </div>
      )}
      <ul className={b.incl}>
        {INCLUDED.map((x) => (
          <li key={x.label}>
            <Icon name={x.icon} />
            <span>
              {x.label}
              {x.soon && <span className={b.soon}>Soon</span>}
            </span>
          </li>
        ))}
      </ul>
      <div className={b.cta}>
        {isOwner ? (
          <Button variant="filled" size="lg" onClick={() => go("checkout")} disabled={!!busy}>
            {busy === "checkout" ? <Spinner /> : <Icon name="workspace_premium" />}
            Upgrade to Pro
          </Button>
        ) : null}
        <small>
          {bill.firstPaymentOn
            ? `You keep your trial: the first payment is on ${longDay(bill.firstPaymentOn)}. Cancel any time.`
            : "Cancel any time. One flat price, never per seat."}
        </small>
      </div>
    </div>
  );

  const invoiceRows = Array.isArray(invoices) && invoices.length ? (
    invoices.map((i) => (
      <Row key={i.id} className={b.inv}>
        <span className={b.ic}>
          <Icon name="receipt_long" />
        </span>
        <span>
          <b>{longDay(i.date)}</b>
          <small>
            {i.label} · {i.status === "paid" ? "paid" : "due"}
          </small>
        </span>
        <span className={b.amt}>{amount(i.amount, i.currency)}</span>
        {i.pdf || i.url ? (
          <a className={cx(s.linkish)} href={i.pdf ?? i.url ?? undefined} target="_blank" rel="noreferrer">
            {i.pdf ? "PDF" : "View"}
          </a>
        ) : (
          <span />
        )}
      </Row>
    ))
  ) : (
    <Row>
      <Note icon="receipt_long">
        <span>
          {invoices === "loading"
            ? "Loading invoices…"
            : invoices === "failed"
              ? "Invoices couldn’t load. Payment and invoices has them all."
              : bill.hasCustomer
                ? "No invoices yet."
                : "No invoices yet. They show up here after your first payment."}
        </span>
      </Note>
    </Row>
  );

  return (
    <>
      <Grp title="Your plan" raw>
        {card}
        {notes}
      </Grp>
      {showUpgrade && (
        <Grp title="Upgrade" raw>
          {upgrade}
        </Grp>
      )}
      {isOwner && <Grp title="Invoices">{invoiceRows}</Grp>}
      <Note icon="info" small className={b.foot}>
        <span>
          {bill.managed
            ? "Payments go through Stripe, which sells Pro to you through Link as the merchant of record. It adds VAT or sales tax where it applies, and sends the receipts."
            : "Payments go through Stripe. Receipts and invoices come from Stripe."}
        </span>
      </Note>
    </>
  );
}
