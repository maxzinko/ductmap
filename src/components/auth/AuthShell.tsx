import Link from "next/link";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { ThemeToggle } from "@/components/board/ThemeToggle";
import { Logo } from "@/components/board/Logo";
import { DuctLockup } from "@/components/brand/DuctMark";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Deco } from "@/components/ui/Shapes";
import { StatusGlyph } from "@/components/ui/StatusGlyph";
import type { ShapeName } from "@/lib/shapes";
import { mode } from "@/lib/server/instance";
import type { StatusKind, Tone } from "@/lib/view";
import pkg from "../../../package.json";
import s from "./Auth.module.css";

/**
 * The frame of the sign-in screens: the form column (Ductmap's lockup and the theme switch on top, the card in the
 * middle, a short footer) and the tonal art panel beside it. Static, so it is in the prerendered shell; the card's
 * content and the footer's "Self-hosted Ductmap" or "Ductmap Cloud" stream in.
 */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className={s.auth} data-tone="violet">
      <div className={s.main}>
        <header className={s.top}>
          <Link className={s.home} href="/" aria-label="Ductmap home">
            <DuctLockup size={28} />
          </Link>
          <ThemeToggle />
        </header>
        <div className={s.mid}>
          <div className={s.card}>{children}</div>
        </div>
        <footer className={s.foot}>
          <Suspense>
            <Edition />
          </Suspense>
          <a href="https://github.com/maxzinko/ductmap#readme">Docs</a>
          <a href="/api/health">Status</a>
        </footer>
      </div>
      <ArtPanel />
    </div>
  );
}

/** Which Ductmap this is, in the footer. The mode is read when the page is served, not when it was built. */
async function Edition() {
  await connection();
  return <span>{mode() === "cloud" ? "Ductmap Cloud" : `Self-hosted Ductmap ${pkg.version}`}</span>;
}

const COLS: { tone: Tone; kind: StatusKind; label: string; n: number; shape: [ShapeName, ShapeName]; cards: string[] }[] = [
  { tone: "violet", kind: "planned", label: "Planned", n: 6, shape: ["cookie9", "flower"], cards: ["Multi-currency invoices", "Bank transfers (SEPA, ACH)"] },
  { tone: "amber", kind: "progress", label: "In progress", n: 4, shape: ["sunny", "softburst"], cards: ["Recurring invoices", "Automatic payment reminders"] },
  { tone: "green", kind: "done", label: "Shipped", n: 6, shape: ["cookie12", "burst12"], cards: ["Card payments with Stripe", "Custom branding"] },
];
const HARBOR: Tone[] = ["gray", "violet", "amber", "green"];

/** What Ductmap does, drawn: a sample board, a vote going in and a "shipped" email going out, then three steps. */
function ArtPanel() {
  return (
    <aside className={s.panel} aria-hidden="true" data-morph="">
      <Deco shape={["cookie12", "sunny"]} className={s.artA} />
      <Deco shape={["flower", "cookie9"]} className={s.artB} />
      <div className={s.artIn}>
        <div className={s.artQ}>
          <h2>
            Ideas in.
            <br />
            Updates out.
          </h2>
          <p>One public page for your roadmap, requests and changelog. Everyone who votes hears when it ships.</p>
        </div>
        <div className={s.stage}>
          <div className={s.aw}>
            <div className={s.awWin}>
              <div className={s.awBar}>
                <Logo tones={HARBOR} className={s.awLogo} />
                <b>Harbor</b>
                <span>Product map</span>
              </div>
              <div className={s.awCols}>
                {COLS.map((c) => (
                  <div key={c.kind} className={s.ap} data-tone={c.tone}>
                    <Deco shape={c.shape} className={s.apDeco} />
                    <div className={s.apN}>{c.n}</div>
                    <div className={s.apH}>
                      <StatusGlyph kind={c.kind} className={s.glyph} />
                      {c.label}
                    </div>
                    <div className={s.apC}>
                      {c.cards.map((t, i) => (
                        <i key={t}>
                          {t}
                          {c.kind === "progress" && i === 0 && (
                            <small>
                              <Icon name="shift" />
                              129 votes
                            </small>
                          )}
                        </i>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className={s.awReq} data-tone="amber">
              <span className={s.awVote}>
                <Icon name="shift" fill />
                <b>129</b>
              </span>
              <span>
                <p>Recurring invoices</p>
                <small>
                  <span className={s.chip}>
                    <StatusGlyph kind="progress" className={s.glyph} />
                    In progress
                  </span>
                  <span className={s.you}>YOU VOTED</span>
                </small>
              </span>
            </div>
            <div className={s.awNote} data-tone="green">
              <span className={s.ic}>
                <Icon name="mark_email_read" fill />
              </span>
              <span>
                <b>Card payments with Stripe shipped</b>
                <small>We emailed the 212 people who voted.</small>
              </span>
            </div>
          </div>
        </div>
        <ol className={s.steps}>
          <Step icon="lightbulb">Visitors suggest and vote</Step>
          <li className={s.to}>
            <Icon name="arrow_forward" />
          </li>
          <Step icon="view_kanban">You plan and build</Step>
          <li className={s.to}>
            <Icon name="arrow_forward" />
          </li>
          <Step icon="mark_email_read">Voters hear it shipped</Step>
        </ol>
      </div>
    </aside>
  );
}

function Step({ icon, children }: { icon: IconName; children: ReactNode }) {
  return (
    <li>
      <Icon name={icon} fill />
      {children}
    </li>
  );
}
