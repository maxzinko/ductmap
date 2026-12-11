"use client";

import { createContext, use, useState, type ReactNode } from "react";
import { PieceLayers, segmentedStyles as sg } from "@/components/ui/Segmented";
import { DEFAULT_BILLING, FOUNDING, PAID, proPrice, savingChip, type Billing } from "@/lib/pricing";
import p from "./Pricing.module.css";

/**
 * The pricing page's Monthly / Yearly choice, shared by the toggle, the Pro card and the comparison table's header.
 * It starts on yearly, so the prerendered page shows yearly prices.
 */
const BillingContext = createContext<{ billing: Billing; setBilling: (b: Billing) => void }>({ billing: DEFAULT_BILLING, setBilling: () => {} });

export function BillingProvider({ children }: { children: ReactNode }) {
  const [billing, setBilling] = useState<Billing>(DEFAULT_BILLING);
  return <BillingContext value={{ billing, setBilling }}>{children}</BillingContext>;
}

const useBilling = () => use(BillingContext);

/** The segmented toggle (Track look, no check mark). Yearly carries a "2 months free" chip. */
export function BillingToggle({ founding }: { founding: boolean }) {
  const { billing, setBilling } = useBilling();
  const options: [Billing, string, string | null][] = [
    ["monthly", "Monthly", null],
    ["yearly", "Yearly", savingChip(founding ? FOUNDING : PAID)],
  ];
  return (
    <div className={`${sg.sg} ${sg.seg} ${p.toggle}`} role="group" aria-label="Billing period">
      {options.map(([value, label, chip]) => (
        <button
          key={value}
          type="button"
          className={`${sg.piece} ${billing === value ? sg.on : ""}`}
          aria-pressed={billing === value}
          onClick={() => setBilling(value)}
          onKeyDown={(e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            const next: Billing = e.key === "ArrowLeft" ? "monthly" : "yearly";
            setBilling(next);
            e.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`[data-billing="${next}"]`)?.focus();
          }}
          data-billing={value}
        >
          <PieceLayers>
            {label}
            {chip && <span className={p.toggleChip}>{chip}</span>}
          </PieceLayers>
        </button>
      ))}
    </div>
  );
}

/** A number that rolls up or down when it changes, like the votes do. */
function Roll({ value, className }: { value: string; className?: string }) {
  const [shown, setShown] = useState(value);
  const [dir, setDir] = useState<"up" | "down" | null>(null);
  if (value !== shown) {
    setShown(value);
    setDir(parseFloat(value.slice(1)) > parseFloat(shown.slice(1)) ? "up" : "down");
  }
  return (
    <span className={`${p.roll} ${className ?? ""}`}>
      <span key={value} className={dir ? p[dir] : undefined}>
        {value}
      </span>
    </span>
  );
}

/**
 * Pro's price on its card: what a new subscriber pays for the chosen period, how it's billed, and one sentence for
 * screen readers. While the founding price is offered the regular one is struck through before it ("~~$120~~ $90"); the
 * banner under the toggle explains why. Screen readers hear both prices in words instead (`proPrice().spoken`).
 */
export function ProPrice({ founding }: { founding: boolean }) {
  const { billing } = useBilling();
  const price = proPrice(billing, founding);
  return (
    <>
      <div className={p.price}>
        {price.was && (
          <s className={p.was} aria-hidden="true">
            {price.was}
          </s>
        )}
        <span aria-hidden="true">
          <Roll value={price.big} className={p.big} />
        </span>
        <span className={p.per} aria-hidden="true">
          /{price.per}
        </span>
        <span className="sr" aria-live="polite">
          {price.spoken}
        </span>
      </div>
      <p className={p.priceSub} aria-hidden="true">
        {price.sub}
      </p>
    </>
  );
}

/** The comparison table's Pro column head: the card's price, short ("$90 /yr"), with nothing struck through. */
export function TableProPrice({ founding }: { founding: boolean }) {
  const { billing } = useBilling();
  const price = proPrice(billing, founding);
  return (
    <>
      <div className={p.pp} aria-hidden="true">
        <Roll value={price.big} />
        <small>/{price.per === "year" ? "yr" : "mo"}</small>
      </div>
      <span className="sr">{price.spoken}</span>
    </>
  );
}
