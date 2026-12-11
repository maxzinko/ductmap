"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { Check } from "@/lib/server/checks";
import { Button } from "../ui/Button";
import { Icon, type IconName } from "../ui/Icon";
import { CopyButton, Snippet, StateIcon, type State } from "./bits";
import { checkTitle, Checks, hostOf, type CheckId } from "./Checks";
import s from "./Health.module.css";

/**
 * Instance health (prototypes/39-selfhost-setup.html): the server checks plus email, sign-in, extras and upkeep.
 * The setup wizard shows it in a dialog; the admin has it at /admin/health.
 */

export type HealthInfo = {
  appUrl: string;
  openedOrigin: string;
  version: string;
  email: { host: string; port: number; source: "env" | "db" } | null;
  github: boolean;
  google: boolean;
  ai: boolean;
  linkMinutes: number;
  setupOpen: boolean;
};

// The same commands as docs/upgrade-and-backup.md. Run from the folder with compose.yaml.
export const BACKUP_DB = "docker compose exec -T db pg_dump -U ductmap --clean --if-exists ductmap | gzip > ductmap-$(date +%F).sql.gz";
export const BACKUP_UPLOADS = 'docker compose run --rm --no-deps --user root -v "$PWD":/backup --entrypoint tar app czf /backup/uploads-$(date +%F).tgz -C /app/uploads .';
export const UPDATE = "git pull && docker compose up -d --build";

function ago(at: number, now: number) {
  const m = Math.floor((now - at) / 60_000);
  return m < 1 ? "just now" : m === 1 ? "a minute ago" : m < 60 ? `${m} minutes ago` : "over an hour ago";
}

function Svc({ state, icon, title, children, extra }: { state: State; icon?: IconName; title: string; children: ReactNode; extra?: ReactNode }) {
  return (
    <li className={s.svc}>
      <StateIcon state={state} icon={icon} />
      <div className={s.t}>
        <b>{title}</b>
        <small>{children}</small>
        {extra}
      </div>
    </li>
  );
}

export function HealthPanel({
  info,
  checks,
  checking,
  checkedAt,
  onRecheck,
  ignored,
  titleId,
  headingLevel = 2,
  end,
}: {
  info: HealthInfo;
  checks: Check[] | null;
  checking: boolean;
  checkedAt: number | null;
  onRecheck: () => void;
  ignored?: CheckId[];
  titleId: string;
  headingLevel?: 1 | 2;
  /** The close button (dialog) or a way back (page). */
  end?: ReactNode;
}) {
  const [now, setNow] = useState(() => checkedAt ?? 0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const t = setInterval(tick, 30_000);
    return () => clearInterval(t);
  }, [checkedAt]);

  const bad = !!checks?.some((c) => c.state === "err" && !ignored?.includes(c.id));
  const H = headingLevel === 1 ? "h1" : "h2";
  const host = hostOf(info.appUrl);
  const mail = info.email;

  const diagnostics = () =>
    [
      `Ductmap v${info.version}`,
      ...(checks ?? []).map((c) => `${checkTitle(c.id)}: ${c.state} (${c.value})`),
      `Email: ${mail ? `${mail.host}:${mail.port} (${mail.source === "env" ? "SMTP_URL" : "set in setup"})` : "not set up"}`,
      `GitHub sign-in: ${info.github ? "on" : "off"}`,
      `Google sign-in: ${info.google ? "on" : "off"}`,
      `Gemini: ${info.ai ? "on" : "off"}`,
      `Setup page: ${info.setupOpen ? "open" : "closed"}`,
      "Secrets are never included.",
    ].join("\n");

  return (
    <div className={s.panel}>
      <div className={s.h}>
        <StateIcon state={bad ? "err" : "ok"} icon="monitor_heart" size={48} />
        <div className={s.t}>
          <H id={titleId} tabIndex={-1}>
            Instance health
          </H>
          <p>
            {host}/admin/health · {checking ? "checking now" : checkedAt ? `checked ${ago(checkedAt, Math.max(now, checkedAt))}` : "not checked yet"}
          </p>
        </div>
        {end}
      </div>
      <div className={s.tools}>
        <Button onClick={onRecheck} disabled={checking}>
          <Icon name="refresh" />
          Check again
        </Button>
        <CopyButton text={diagnostics} label="Copy diagnostics" variant="text" size="md" />
      </div>
      <div className={s.b}>
        <h3>Server</h3>
        <div aria-live="polite">
          <Checks
            checks={checks}
            checking={checking}
            appUrl={info.appUrl}
            openedOrigin={info.openedOrigin}
            onRecheck={onRecheck}
            ignored={ignored}
            hide={["email"]}
          />
        </div>

        <h3>Sign-in and email</h3>
        <ul className={s.list}>
          <Svc state={mail ? "ok" : "warn"} title="Email">
            {mail ? (
              <>
                Sending through {mail.host}:{mail.port}
                {mail.source === "env" ? " (SMTP_URL in the environment)." : "."}
              </>
            ) : (
              "Not set up. Sign-in links print to the server log."
            )}
          </Svc>
          <Svc state="ok" title="Sign-in links">
            Always on. Links work for {info.linkMinutes} minutes.
          </Svc>
          <Svc state={info.github ? "ok" : "off"} title="GitHub sign-in">
            {info.github ? `Callback: ${info.appUrl}/api/auth/callback/github` : "Off"}
          </Svc>
          <Svc state={info.google ? "ok" : "off"} title="Google sign-in">
            {info.google ? `Callback: ${info.appUrl}/api/auth/callback/google` : "Off"}
          </Svc>
        </ul>

        <h3>Extras</h3>
        <ul className={s.list}>
          <Svc state={info.ai ? "ok" : "off"} title="AI helpers (Gemini)">
            {info.ai
              ? "On. The changelog composer can draft posts from what shipped."
              : "Off. Add a key to get changelog drafts written from what shipped."}
          </Svc>
        </ul>

        <h3>Keeping it healthy</h3>
        <ul className={s.list}>
          <Svc state="warn" icon="backup" title="Backups" extra={<Snippet cmd={BACKUP_DB} className={s.snippet} />}>
            Ductmap can’t see your backups, so here’s the reminder: dump the database and copy the uploads volume, ideally every
            night.
          </Svc>
          <Svc state="ok" title="Updates" extra={<Snippet cmd={UPDATE} className={s.snippet} />}>
            {`You’re on v${info.version}. To update:`}
          </Svc>
          <Svc state={info.setupOpen ? "warn" : "ok"} title="Setup page">
            {info.setupOpen
              ? "Still open until setup is finished. Only someone with the token can use it."
              : "Closed. The setup token is used up."}
          </Svc>
        </ul>
      </div>
    </div>
  );
}
