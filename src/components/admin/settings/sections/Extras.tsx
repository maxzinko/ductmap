"use client";

import { useState } from "react";
import { sendTestEmail, testGeminiKey } from "@/app/admin/settings/actions";
import type { SmtpFailure } from "@/lib/server/mail";
import { Code, Field, SecretField, Spinner } from "../../../setup/bits";
import { Button } from "../../../ui/Button";
import { Icon } from "../../../ui/Icon";
import { Segmented } from "../../../ui/Segmented";
import { Switch } from "../../../ui/Switch";
import type { ShapeName } from "@/lib/shapes";
import type { Tone } from "@/lib/view";
import type { IconName } from "../../../ui/Icon";
import { cx, Grp, Line, Note, Row, settingsStyles as s, Shp, Toggle, useSettings } from "../parts";
import { useBoardId } from "@/components/admin/BoardPin";

/* ---------- Integrations: shown as the prototype has them, coming in v0.3 ---------- */

const TOOLS: { name: string; icon: IconName; tone: Tone; shape: [ShapeName, ShapeName]; say: string }[] = [
  { name: "GitHub", icon: "code", tone: "gray", shape: ["cookie9", "flower"], say: "Link issues to roadmap items. When a linked pull request merges, the item moves to Shipped and voters hear about it." },
  { name: "Linear", icon: "linear_scale", tone: "violet", shape: ["clover4", "cookie4"], say: "Keep statuses in sync both ways: move an issue in Linear and the roadmap follows." },
  { name: "Slack", icon: "tag", tone: "green", shape: ["sunny", "verysunny"], say: "Post new requests and shipped items to a channel, with a link to decide." },
  { name: "Discord", icon: "forum", tone: "blue", shape: ["cookie12", "burst12"], say: "Announce changelog posts in your community server." },
];

function Soon() {
  return (
    <span className={s.chip} data-tone="gray">
      Coming in v0.3
    </span>
  );
}

export function IntegrationsSection() {
  return (
    <Grp title="Your tools" hint="Integrations, webhooks and the embed widget come in Ductmap v0.3. Nothing to connect yet." raw>
      <div className={s.ig}>
        {TOOLS.map((t) => (
          <div key={t.name} className={s.icard}>
            <div className={s.icardH}>
              <Shp shape={t.shape} icon={t.icon} tone={t.tone} />
              <b>{t.name}</b>
            </div>
            <p>{t.say}</p>
            <div className={s.icardF}>
              <Soon />
            </div>
          </div>
        ))}
        <div className={cx(s.icard, s.wide)}>
          <div className={s.icardH}>
            <Shp shape={["cookie7", "cookie9"]} icon="webhook" tone="cyan" />
            <b>
              Webhooks <Soon />
            </b>
          </div>
          <p>We’ll send a JSON POST to your URL when something happens, signed so you can check it came from us.</p>
          <div className={s.ev} aria-label="Events">
            {["request.created", "request.decided", "item.status_changed", "item.shipped", "post.published"].map((e) => (
              <span key={e}>{e}</span>
            ))}
          </div>
        </div>
        <div className={cx(s.icard, s.wide)}>
          <div className={s.icardH}>
            <Shp shape={["softburst", "sunny"]} icon="widgets" tone="amber" />
            <b>
              Embed widget <Soon />
            </b>
          </div>
          <p>A “What’s new” button for your own app. It opens your latest changelog posts in a small popover, and shows a dot when something new ships.</p>
        </div>
      </div>
    </Grp>
  );
}

/* ---------- AI ---------- */

const AIF = [
  ["dup", "Spot duplicate requests", "Suggests similar ideas while visitors type, by meaning, not just words."],
  ["draft", "Draft changelog posts", "Writes a first draft from the items you shipped. You edit and publish."],
  ["summary", "Summarise long threads", "A three-line summary at the top of requests with lots of comments."],
] as const;

export function AiSection() {
  const boardId = useBoardId();
  const { work, edit, data } = useSettings();
  const a = work.ai;
  const self = data.mode === "self";
  const env = data.gemini.source === "env";
  const stored = data.gemini.source === "db" && !a.removeKey;
  const [test, setTest] = useState<{ phase: "idle" | "run" | "ok" | "bad"; error?: string }>({ phase: "idle" });
  const off = !a.on;

  const runTest = async () => {
    setTest({ phase: "run" });
    const r = await testGeminiKey(boardId, a.key);
    setTest(r.ok ? { phase: "ok" } : { phase: "bad", error: r.error });
  };

  return (
    <>
      <Grp title="Gemini">
        <Row>
          <Line
            id="ai-on"
            title="Use Gemini for smart features"
            sub={self ? "Uses your own Gemini API key. Google bills you directly, and Gemini has a free tier." : "Included with Ductmap Cloud."}
          >
            <Switch checked={a.on} onChange={() => edit((w) => void (w.ai.on = !w.ai.on))} aria-labelledby="ai-on" aria-describedby="ai-on-d" />
          </Line>
        </Row>
        {self && (
          <Row>
            {env ? (
              <Note icon="key">
                The key comes from <Code>GEMINI_API_KEY</Code> in your <Code>.env</Code>. Change it there and restart.
              </Note>
            ) : (
              <>
                <div className={s.keyRow}>
                  <SecretField
                    id="ai-key"
                    label={stored ? "New Gemini API key" : "Gemini API key"}
                    placeholder="AIza…"
                    value={a.key}
                    onChange={(e) => {
                      setTest({ phase: "idle" });
                      edit((w) => void (w.ai.key = e.target.value));
                    }}
                    sup={stored && !a.key ? "A key is saved. Type a new one to replace it." : "Get one free in Google AI Studio. It stays on your server."}
                  />
                  <Button variant="tonal" onClick={() => void runTest()} disabled={(!a.key.trim() && !stored) || test.phase === "run"}>
                    {test.phase === "run" ? <Spinner /> : <Icon name="key" />}
                    Test key
                  </Button>
                </div>
                <div className={s.keySt} aria-live="polite">
                  {test.phase === "run" && (
                    <span className={s.stChip} data-tone="blue">
                      <Spinner />
                      Checking with Google…
                    </span>
                  )}
                  {test.phase === "ok" && (
                    <span className={s.stChip} data-tone="green">
                      <Icon name="check_circle" />
                      Key works
                    </span>
                  )}
                  {test.phase === "bad" && (
                    <span className={s.stChip} data-tone="pink">
                      <Icon name="error" />
                      {test.error}
                    </span>
                  )}
                  {test.phase === "idle" && !a.key && !stored && (
                    <Note icon="info" small>
                      {data.gemini.source === "db" ? "The saved key goes when you save. AI features stay off without one." : "No key yet, so AI features stay off. Everything else works without it."}
                    </Note>
                  )}
                  {data.gemini.source === "db" && (
                    <Button variant="text" size="sm" onClick={() => edit((w) => void ((w.ai.removeKey = !w.ai.removeKey), (w.ai.key = "")))}>
                      <Icon name={a.removeKey ? "undo" : "delete"} />
                      {a.removeKey ? "Keep the saved key" : "Remove the saved key"}
                    </Button>
                  )}
                </div>
              </>
            )}
          </Row>
        )}
      </Grp>

      <Grp title="What it does" hint={off ? "Turn Gemini on to use these. Ductmap works the same without them, just less clever." : "These arrive with the AI features; your choices are kept for them."} raw>
        <div className={s.tlist}>
          {AIF.map(([k, title, sub]) => (
            <Toggle key={k} id={`ai-${k}`} title={title} sub={sub} on={a[k] && !off} disabled={off} onChange={() => edit((w) => void (w.ai[k] = !w.ai[k]))} />
          ))}
        </div>
      </Grp>

      <Grp title="Privacy">
        <Row>
          <Note icon="shield">Only the text of requests and posts goes to the Gemini API. Voters’ names and emails never do.</Note>
        </Row>
      </Grp>
    </>
  );
}

/* ---------- Email (self-hosted SMTP) ---------- */

const FAIL: Record<SmtpFailure, string> = {
  refused: "Nothing answered on that port. Check the port number, and that the mail server is running and lets this server in.",
  "not-found": "Couldn’t find that server. Check the spelling of the address.",
  timeout: "The server didn’t answer in time. A firewall may be blocking it. Most providers use 587 with STARTTLS, or 465 with TLS.",
  auth: "The server said no to that username and password. Many providers want an API key or an app password here.",
  tls: "The secure connection didn’t work. Match Security to the port: STARTTLS for 587, TLS for 465.",
  sender: "The server wouldn’t send from that address. Use a domain your provider lets you send from.",
  other: "The server’s answer is above. Your provider’s docs or support can tell you what it means.",
};

export function SmtpSection() {
  const boardId = useBoardId();
  const { work, edit, data } = useSettings();
  const m = work.smtp;
  const [test, setTest] = useState<{ phase: "idle" | "run" | "ok" | "bad"; to?: string; kind?: SmtpFailure; reply?: string; error?: string }>({ phase: "idle" });

  const runTest = async () => {
    setTest({ phase: "run" });
    const r = await sendTestEmail(boardId, m);
    if (!r.ok) return setTest({ phase: "bad", error: r.error });
    setTest(r.sent ? { phase: "ok", to: r.to } : { phase: "bad", kind: r.kind, reply: r.reply, error: "The test email didn’t go out." });
  };

  const result = (
    <div aria-live="polite" className={s.res}>
      {test.phase === "ok" && (
        <Note icon="mark_email_read" kind="info">
          <b>Sent.</b> Look in {test.to} for “Email works”. Peek in spam too.
        </Note>
      )}
      {test.phase === "bad" && (
        <Note icon="error" kind="warn">
          <b>{test.error}</b>
          {test.reply && <code className={s.reply}>{test.reply}</code>}
          {test.kind && <span className={s.reply} style={{ fontFamily: "inherit" }}>{FAIL[test.kind]}</span>}
        </Note>
      )}
    </div>
  );

  if (data.smtp?.env) {
    return (
      <Grp title="SMTP server">
        <Row>
          <Note icon="mark_email_read">
            <span>
              <b>Set in the environment.</b> Email goes out through <Code>SMTP_URL</Code> from your <Code>.env</Code>, which wins over this page.
            </span>
          </Note>
          <dl className={s.dl}>
            <dt>Server</dt>
            <dd>
              {data.smtp.env.host}:{data.smtp.env.port}
            </dd>
            <dt>From</dt>
            <dd>{data.smtp.env.from}</dd>
          </dl>
        </Row>
        <Row>
          <Line id="smtp-test" title="Send a test email" sub={`To ${data.me.email}.`}>
            <Button variant="tonal" onClick={() => void runTest()} disabled={test.phase === "run"}>
              {test.phase === "run" ? <Spinner /> : <Icon name="send" />}
              Send test
            </Button>
          </Line>
          {result}
        </Row>
      </Grp>
    );
  }
  if (!m) return null;
  const set = (patch: Partial<NonNullable<typeof m>>) => {
    setTest({ phase: "idle" });
    edit((w) => void (w.smtp = { ...w.smtp!, ...patch }));
  };

  return (
    <Grp title="SMTP server" hint="Any SMTP server works: your own, Resend, Postmark, Amazon SES… SMTP_URL in your .env file wins over these.">
      {!data.smtp?.source && (
        <Row>
          <Note icon="info">No email server yet, so sign-in links and invites print to the server log. Fill this in to send real email.</Note>
        </Row>
      )}
      <Row>
        <div className={s.fields2}>
          <Field id="smtp-host" label="Host" mono placeholder="smtp.example.com" autoCapitalize="off" spellCheck={false} value={m.host} onChange={(e) => set({ host: e.target.value })} sup={false} />
          <Field id="smtp-port" label="Port" inputMode="numeric" maxLength={5} value={m.port} onChange={(e) => set({ port: e.target.value.replace(/\D/g, "") })} sup={false} />
        </div>
        <div className={cx(s.secrow, s.mt)}>
          <span id="smtp-sec">Security</span>
          <Segmented
            label="Security"
            options={[
              { value: "starttls", label: "STARTTLS" },
              { value: "tls", label: "TLS" },
              { value: "none", label: "None" },
            ]}
            value={m.security}
            onChange={(v) => set({ security: v })}
          />
        </div>
      </Row>
      <Row>
        <div className={s.fields2}>
          <Field id="smtp-user" label="Username" mono placeholder="apikey" autoComplete="off" autoCapitalize="off" spellCheck={false} value={m.user} onChange={(e) => set({ user: e.target.value })} sup={false} />
          <SecretField
            id="smtp-pass"
            label="Password"
            value={m.password}
            onChange={(e) => set({ password: e.target.value })}
            sup={data.smtp?.hasPassword && !m.password ? "Saved. Leave it blank to keep it." : ""}
          />
        </div>
      </Row>
      <Row>
        <Field
          id="smtp-from"
          label="From address"
          placeholder={`${work.general.name || "Harbor"} <updates@harbor.app>`}
          value={m.from}
          onChange={(e) => set({ from: e.target.value })}
          sup="What subscribers and voters see as the sender."
        />
      </Row>
      <Row>
        <Line id="smtp-test" title="Send a test email" sub={`To ${data.me.email}, with the settings above (saved or not).`}>
          <Button variant="tonal" onClick={() => void runTest()} disabled={test.phase === "run" || !m.host.trim()}>
            {test.phase === "run" ? <Spinner /> : <Icon name="send" />}
            Send test
          </Button>
        </Line>
        {result}
      </Row>
    </Grp>
  );
}
