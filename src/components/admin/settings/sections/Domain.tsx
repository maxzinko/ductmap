"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { addCustomDomain, checkCustomDomain, removeCustomDomain } from "@/app/admin/settings/actions";
import type { DomainStatus } from "@/lib/domains";
import type { DomainView } from "@/lib/server/domains";
import { CopyButton, Field, Spinner } from "../../../setup/bits";
import { Button } from "../../../ui/Button";
import { Icon } from "../../../ui/Icon";
import { Grp, Note, PaidChip, Row, settingsStyles as s, TonalDialog, useSettings, useSnack } from "../parts";
import { useBoardId } from "@/components/admin/BoardPin";

/** While a domain isn't live, Settings asks again this often, for this long; after that, "Check now". */
const POLL_MS = 30_000;
const POLL_FOR_MS = 10 * 60_000;

/**
 * Domain (prototypes/34). Self-hosted: the address comes from APP_URL, so it's shown with how to change it. Cloud: the
 * free link, and a custom domain (Pro) with the DNS records to add and its status. Adding, checking and removing
 * happen at once, not through the Save bar: a domain takes a while to come up.
 */
export function DomainSection() {
  const { data } = useSettings();
  if (data.mode === "self" || !data.domain) {
    return (
      <Grp title="Your public address">
        <Row>
          <div className={s.domHost}>
            <Icon name="language" />
            <span>{data.host}</span>
          </div>
          <Note icon="dns" small className={s.mt}>
            Set by <b>APP_URL</b> in your server’s .env file. Change it there and restart Ductmap. HTTPS comes from your proxy (Caddy, Traefik, nginx…).
          </Note>
        </Row>
      </Grp>
    );
  }
  return <CloudDomain initial={data.domain} />;
}

function CloudDomain({ initial }: { initial: DomainView }) {
  const boardId = useBoardId();
  const { data, upsell } = useSettings();
  const snack = useSnack();
  const [d, setD] = useState(initial);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<null | "add" | "check" | "remove">(null);
  const [confirm, setConfirm] = useState(false);
  const canManage = data.role !== "editor";
  const c = d.custom;
  const live = c?.status === "live";
  // Live now, or was (broken): disconnecting asks first.
  const connected = live || c?.status === "broken";

  // Only the answer to the latest request is shown: a background check that comes back after a Remove (or another
  // check) is dropped. And no background check starts while a request is out.
  const seq = useRef(0);
  const inFlight = useRef(0);
  const run = useCallback(
    async (what: "add" | "check" | "remove", quiet = false) => {
      if (quiet && inFlight.current) return;
      const mine = ++seq.current;
      inFlight.current++;
      if (!quiet) setBusy(what);
      let r;
      try {
        r = what === "add" ? await addCustomDomain(boardId, typed) : what === "check" ? await checkCustomDomain(boardId) : await removeCustomDomain(boardId);
      } finally {
        inFlight.current--;
        if (!quiet) setBusy(null);
      }
      if (mine !== seq.current) return;
      if (!r.ok) {
        if (what === "add") setError(r.error);
        else if (!quiet) snack.show({ message: r.error });
        return;
      }
      setD(r.domain);
      if (what === "add") setTyped("");
      if (what === "remove") snack.show({ message: `Disconnected. Your page is on ${r.domain.free} again.` });
      if (what === "check" && !quiet && r.domain.custom?.status === "live") snack.show({ message: `${r.domain.custom.host} is live.` });
    },
    [boardId, typed, snack],
  );

  // While it isn't live, look again every 30 seconds for 10 minutes (the background jobs keep going after that).
  const started = useRef(0);
  const waiting = !!c && !live;
  useEffect(() => {
    if (!waiting || !canManage) return;
    started.current = Date.now();
    const t = setInterval(() => {
      if (Date.now() - started.current > POLL_FOR_MS) return clearInterval(t);
      if (document.visibilityState === "visible") void run("check", true);
    }, POLL_MS);
    return () => clearInterval(t);
  }, [waiting, canManage, c?.host, run]);

  const free = (
    <Grp title="Your free link" hint="Always works. Once your own domain is live, it sends visitors there.">
      <Row>
        <div className={s.domHost}>
          <Icon name="link" />
          <span>{d.free}</span>
        </div>
      </Row>
    </Grp>
  );

  if (!d.on) {
    return (
      <>
        {free}
        <Grp title="Custom domain">
          <Row>
            <Note icon="info" small>
              Custom domains aren’t set up on this server.
            </Note>
          </Row>
        </Grp>
      </>
    );
  }

  const locked = !d.allowed;
  return (
    <>
      {free}
      <Grp title="Custom domain" chip={locked && <PaidChip what="A custom domain" />}>
        <Row>
          {!c ? (
            <>
              <Note icon="info" small>
                Point a subdomain like <b>roadmap.yourapp.com</b> at Ductmap. We handle HTTPS.
              </Note>
              <form
                className={`${s.keyRow} ${s.mt}`}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (locked) return upsell("A custom domain");
                  if (canManage && typed.trim() && !busy) void run("add");
                }}
              >
                <Field
                  id="dom-in"
                  label="Your domain"
                  icon="language"
                  placeholder="roadmap.yourapp.com"
                  spellCheck={false}
                  autoCapitalize="off"
                  autoComplete="off"
                  inputMode="url"
                  value={typed}
                  readOnly={locked || !canManage}
                  onChange={(e) => {
                    setTyped(e.target.value);
                    setError("");
                  }}
                  error={error || null}
                  sup={locked ? "Comes with Pro." : !canManage ? "Admins and the owner can add a domain." : "A subdomain works best."}
                />
                <Button variant="filled" type="submit" disabled={!canManage || (!locked && !typed.trim()) || !!busy} aria-busy={busy === "add" || undefined}>
                  {busy === "add" ? <Spinner /> : <Icon name={locked ? "lock" : "add"} />}
                  Add domain
                </Button>
              </form>
            </>
          ) : (
            <>
              <div className={s.domHost}>
                <Icon name="language" />
                <span>{c.host}</span>
              </div>
              {!live && (
                <>
                  <Note icon="dns" small className={s.mt}>
                    <span>
                      Add {c.records.length > 1 ? "these records" : "this record"} where you manage DNS for <b>{c.zone}</b> (Cloudflare, Namecheap, your registrar…):
                    </span>
                  </Note>
                  <div className={s.dns} role="table" aria-label="DNS records to add">
                    <div className={s.dnsHead} role="row">
                      <span role="columnheader">Type</span>
                      <span role="columnheader">Name</span>
                      <span role="columnheader">Value</span>
                    </div>
                    {c.records.map((r) => (
                      <div className={s.dnsRow} role="row" key={`${r.type}-${r.name}-${r.value}`}>
                        <span role="cell">{r.type}</span>
                        <span role="cell" className={s.dnsVal}>
                          {r.name}
                          <CopyButton text={r.name} variant="text" label="Copy" />
                        </span>
                        <span role="cell" className={s.dnsVal}>
                          {r.value}
                          <CopyButton text={r.value} variant="text" label="Copy" />
                        </span>
                      </div>
                    ))}
                  </div>
                  {c.zone === c.host && (
                    <Note icon="info" small className={s.mt}>
                      That’s a root domain, which some DNS providers can’t point with a CNAME, so it takes an A record. A subdomain like roadmap.{c.host} is easier to set up.
                    </Note>
                  )}
                </>
              )}
              <div className={s.keySt} aria-live="polite">
                <StatusChip status={c.status} />
                {c.reason && (
                  <Note icon={c.status === "broken" ? "error" : "schedule"} small>
                    {c.reason}
                  </Note>
                )}
                {live && !c.reason && (
                  <Note icon="check_circle" small>
                    <span>
                      <b>{c.host}</b> shows your page. {d.free} redirects to it.
                    </span>
                  </Note>
                )}
              </div>
              {canManage && (
                <div className={s.mt}>
                  {!live && (
                    <Button variant="text" size="sm" onClick={() => void run("check")} disabled={!!busy} aria-busy={busy === "check" || undefined}>
                      {busy === "check" ? <Spinner /> : <Icon name="sync" />}
                      Check now
                    </Button>
                  )}
                  <Button variant="text" size="sm" onClick={() => (connected ? setConfirm(true) : void run("remove"))} disabled={!!busy}>
                    {busy === "remove" ? <Spinner /> : <Icon name="close" />}
                    {connected ? "Disconnect domain" : "Use a different domain"}
                  </Button>
                </div>
              )}
            </>
          )}
        </Row>
      </Grp>
      <TonalDialog
        open={confirm}
        onClose={() => busy !== "remove" && setConfirm(false)}
        destructive
        title={`Disconnect ${c?.host ?? "the domain"}?`}
        body={`Your page moves back to ${d.free} straight away, and links to ${c?.host ?? "the domain"} stop working. You can add it again later.`}
        foot={
          <>
            <Button variant="text" onClick={() => setConfirm(false)} disabled={busy === "remove"}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                await run("remove");
                setConfirm(false);
              }}
              disabled={busy === "remove"}
              aria-busy={busy === "remove" || undefined}
            >
              {busy === "remove" ? <Spinner /> : <Icon name="close" />}
              Disconnect
            </Button>
          </>
        }
      />
    </>
  );
}

function StatusChip({ status }: { status: DomainStatus }) {
  if (status === "live")
    return (
      <span className={s.stChip} data-tone="green">
        <Icon name="verified" />
        Live · HTTPS on
      </span>
    );
  if (status === "broken")
    return (
      <span className={s.stChip} data-tone="pink">
        <Icon name="error" />
        Not working
      </span>
    );
  const say = { pending: "Waiting for DNS", verifying: "Record found. Verifying", issuing: "Verified. Issuing HTTPS certificate" }[status];
  return (
    <span className={s.stChip} data-tone={status === "pending" ? "amber" : "blue"}>
      <Spinner />
      {say}
    </span>
  );
}
