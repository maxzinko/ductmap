"use client";

import type { CSSProperties, ReactNode } from "react";
import type { Check } from "@/lib/server/checks";
import { Button } from "../ui/Button";
import { Icon, type IconName } from "../ui/Icon";
import { bitsStyles as b, Code, Snippet, StateIcon, type State } from "./bits";
import s from "./Checks.module.css";

/**
 * The server checks, shared by the setup's first step and Instance health (prototypes/39-selfhost-setup.html).
 * The server says what it found; the fix steps for a failed check live here, keyed by the check's id.
 */

export type CheckId = Check["id"];

const META: Record<CheckId, { title: string; icon: IconName }> = {
  url: { title: "App address", icon: "language" },
  db: { title: "Database", icon: "database" },
  secret: { title: "Session secret", icon: "key" },
  email: { title: "Email", icon: "mail" },
  storage: { title: "Uploads", icon: "folder" },
  version: { title: "Version", icon: "deployed_code" },
};
export const checkTitle = (id: CheckId) => META[id].title;

export const hostOf = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/.*$/, "");

type Fix = { why: string; steps: [ReactNode, string?][]; canIgnore?: boolean };

function fixFor(c: Check, ctx: { appUrl: string; openedOrigin: string }): Fix | null {
  switch (c.id) {
    case "url": {
      return {
        why: "Sign-in links, emails, and the GitHub and Google callbacks are built from APP_URL, so people would land on the wrong address.",
        steps: [
          [
            <>
              Open <Code>.env</Code> next to <Code>compose.yaml</Code> and set the address people actually use:
            </>,
            `APP_URL=${ctx.openedOrigin}`,
          ],
          ["Restart the app so it picks up the change:", "docker compose up -d"],
          ["Come back here and check again."],
        ],
        canIgnore: true,
      };
    }
    case "db":
      return {
        why: "Ductmap keeps everything in Postgres, so setup can’t go on until it can connect.",
        steps: [
          [
            <>
              See if the database container is up. It should say <b>running (healthy)</b>:
            </>,
            "docker compose ps",
          ],
          ["If it keeps restarting, its log says why:", "docker compose logs db --tail 50"],
          [
            <>
              Using your own Postgres? Set <Code>DATABASE_URL</Code> for the app in a <Code>compose.override.yaml</Code> next to{" "}
              <Code>compose.yaml</Code> (a line in <Code>.env</Code> is overridden), then run <Code>docker compose up -d</Code>:
            </>,
            "services:\n  app:\n    environment:\n      DATABASE_URL: postgres://ductmap:PASSWORD@your-host:5432/ductmap",
          ],
        ],
      };
    case "secret":
      return {
        why: "Without it, sign-in sessions can’t be signed safely, so nobody could stay signed in.",
        steps: [
          ["Make a long random secret:", "openssl rand -base64 32"],
          [
            <>
              Add it to <Code>.env</Code>:
            </>,
            "AUTH_SECRET=paste-the-secret-here",
          ],
          ["Restart the app, then check again:", "docker compose up -d"],
        ],
      };
    case "storage":
      return {
        why: "Uploaded logos, and the ones fetched from your website, are saved here. Until the app can write to it, you can still pick a colour and go on.",
        steps: [
          [
            <>
              In <Code>compose.yaml</Code>, the app keeps the <Code>uploads:/app/uploads</Code> volume. Make sure it’s there, then restart:
            </>,
            "docker compose up -d",
          ],
          ["Come back here and check again."],
        ],
      };
    default:
      return null;
  }
}

const IDS: CheckId[] = ["url", "db", "secret", "email", "storage", "version"];

export function Checks({
  checks,
  checking,
  appUrl,
  openedOrigin,
  onRecheck,
  ignored,
  onIgnore,
  hide = [],
  label = "Server checks",
}: {
  /** null while the first run is still going. */
  checks: Check[] | null;
  checking: boolean;
  appUrl: string;
  /** The address this page was opened at, e.g. "http://192.168.1.20:3000": what APP_URL should probably say. */
  openedOrigin: string;
  onRecheck: () => void;
  /** Checks the owner chose to go on without (only APP_URL can be). */
  ignored?: CheckId[];
  onIgnore?: (id: CheckId) => void;
  hide?: CheckId[];
  label?: string;
}) {
  const rows: { id: CheckId; c: Check | null }[] = checks
    ? checks.filter((c) => !hide.includes(c.id)).map((c) => ({ id: c.id, c }))
    : IDS.filter((id) => !hide.includes(id)).map((id) => ({ id, c: null }));

  return (
    <ul className={s.list} aria-label={label} aria-busy={checking || undefined}>
      {rows.map(({ id, c }, i) => {
        const isIgnored = !!c && c.state === "err" && !!ignored?.includes(id);
        const state: State = checking || !c ? "run" : isIgnored ? "warn" : c.state;
        const fix = c && !checking && !isIgnored && c.state !== "ok" ? fixFor(c, { appUrl, openedOrigin }) : null;
        const msg =
          state === "run"
            ? "Checking…"
            : isIgnored
              ? `Ignored for now. Links in emails will still point to ${hostOf(appUrl)}.`
              : c!.message;
        return (
          <li
            key={id}
            className={[s.chk, state === "err" && s.bad, !checking && c && s.in].filter(Boolean).join(" ")}
            style={{ "--i": i } as CSSProperties}
          >
            <div className={s.row}>
              <StateIcon state={state} />
              <div className={s.t}>
                <b>{META[id].title}</b>
                <small>{msg}</small>
              </div>
              {c && (
                <code className={s.v} title={c.value}>
                  {c.value}
                </code>
              )}
            </div>
            {fix && (
              <div className={[s.fix, c!.state === "warn" && s.soft].filter(Boolean).join(" ")} role="group" aria-label={`How to fix: ${META[id].title}`}>
                <p className={s.why}>{fix.why}</p>
                {c!.detail && <code className={s.detail}>{c!.detail}</code>}
                <ol className={`${b.nums} ${s.nums}`}>
                  {fix.steps.map(([text, cmd], k) => (
                    <li key={k}>
                      <div>
                        {text}
                        {cmd && <Snippet cmd={cmd} className={s.snippet} />}
                      </div>
                    </li>
                  ))}
                </ol>
                <div className={s.acts}>
                  <Button variant="filled" size="sm" className={s.onFix} onClick={onRecheck} data-recheck={id}>
                    <Icon name="refresh" />
                    Check again
                  </Button>
                  {fix.canIgnore && onIgnore && (
                    <Button variant="text" size="sm" className={s.onFixText} onClick={() => onIgnore(id)}>
                      Continue anyway
                    </Button>
                  )}
                </div>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
