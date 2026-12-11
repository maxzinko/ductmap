import type { Metadata } from "next";
import { Pricing } from "@/components/site/Pricing";
import { FOUNDING, PAID, money } from "@/lib/pricing";
import { foundingOpen } from "@/lib/server/billing";

const title = "Pricing · Ductmap";
/** Read when the page is built, like the page itself (a FOUNDING_PRICE change needs a redeploy). */
const description = `Free to self-host, and free in the cloud. Pro is ${money((foundingOpen() ? FOUNDING : PAID).monthly)} a month, with 14 days free to try and no per-seat pricing, ever.`;

export const metadata: Metadata = {
  title,
  description,
  openGraph: { title, description, type: "website", siteName: "Ductmap" },
  twitter: { card: "summary", title, description },
};

/**
 * The cloud's pricing page (ductmap.com/pricing). Self-hosted instances answer /pricing with the 404, in the proxy
 * (src/proxy.ts), so this page itself stays static.
 */
export default function PricingPage() {
  return <Pricing />;
}
