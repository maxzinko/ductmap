import type { Metadata } from "next";
import { Landing } from "@/components/site/Landing";

const title = "Ductmap · Public roadmap, feature requests and changelog";
const description =
  "Give your product one public page: a roadmap, feature requests with voting, and a changelog. Voters hear when their idea ships. Open source, free to self-host.";

export const metadata: Metadata = {
  title,
  description,
  openGraph: { title, description, type: "website", siteName: "Ductmap" },
  twitter: { card: "summary", title, description },
};

/**
 * The cloud's home page (ductmap.com). Self-hosted, / is the board: the proxy rewrites it before this page is reached
 * (see cloud() in src/proxy.ts), so the page itself stays static.
 */
export default function HomePage() {
  return <Landing />;
}
