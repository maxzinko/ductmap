import type { Metadata, Viewport } from "next";
import { Google_Sans_Flex } from "next/font/google";
import { THEME_SCRIPT } from "@/lib/theme";
import "./globals.css";

// Self-hosted by next/font: downloaded at build time and served from this app, so visitors never call Google.
// ROND rounds the headings; opsz keeps small text crisp and big numbers tight.
const sans = Google_Sans_Flex({
  subsets: ["latin", "latin-ext"],
  axes: ["ROND", "opsz"],
  variable: "--font-sans",
  display: "swap",
  // next/font has no metrics for this family to size a fallback with; fall back to the system UI font.
  adjustFontFallback: false,
  fallback: ["Google Sans", "Roboto", "ui-sans-serif", "system-ui", "sans-serif"],
});

export const metadata: Metadata = {
  title: "Ductmap",
  description: "A public product map: roadmap, feature requests with voting, and a changelog.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f1ff" },
    { media: "(prefers-color-scheme: dark)", color: "#13121c" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The server always renders light; THEME_SCRIPT corrects it from the visitor's choice before first paint.
    <html lang="en" className={sans.variable} data-theme="light" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
