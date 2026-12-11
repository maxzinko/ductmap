"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  checkServer,
  createOwner,
  finishSetup,
  lookupWebsite,
  saveEmailSettings,
  saveExtrasSettings,
  saveProduct,
  sendTestEmail,
  skipEmail,
  testGeminiKey,
  unlock,
  uploadLogo,
} from "@/app/setup/actions";
import type { Check } from "@/lib/server/checks";
import type { SmtpFailure } from "@/lib/server/mail";
import { DEFAULT_BRAND } from "@/lib/palette";
import type { Section } from "@/lib/view";
import type { CheckId } from "./Checks";
import { resumeStep, STEPS, type Provider, type Security, type Step, type WizardData } from "./types";

/**
 * The wizard's state and what each step does, wired to the server actions in src/app/setup/actions.ts.
 * The server is the source of truth for anything saved; this keeps the drafts and the in-between states (testing,
 * sending, failed) that only live on screen.
 */

export const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/;
const addrOf = (from: string) => (/<([^>]+)>/.exec(from)?.[1] ?? from).trim();
const hostOfUrl = (v: string) => v.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").split(/[/?#\s]/)[0];
const clip = (v: string | null, n: number) => {
  if (!v) return v;
  if (v.length <= n) return v;
  const cut = v.slice(0, n - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), n - 20)).trimEnd()}…`;
};

export type Errors = Partial<Record<string, string>>;

export type MailDraft = {
  provider: Provider | null;
  host: string;
  port: string;
  security: Security;
  user: string;
  password: string;
  from: string;
  to: string;
};
export type MailPhase = "idle" | "sending" | "ok" | "fail";
export type MailFail = { kind: SmtpFailure | null; reply: string; error: string; host: string; port: string; provider: Provider | null };

export type OAuthDraft = { on: boolean; id: string; secret: string; stored: boolean; env: boolean; err: Errors };
export type AiDraft = { on: boolean; key: string; phase: "idle" | "testing" | "ok"; err: string; stored: boolean; env: boolean };

export function useSetup(data: WizardData) {
  const router = useRouter();
  const [step, setStep] = useState<Step>(() => resumeStep(data));
  const [moved, setMoved] = useState(0);

  // ---- snackbar + screen reader announcements ----
  const [toast, setToast] = useState<{ msg: string; n: number } | null>(null);
  const [said, setSaid] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const say = useCallback((msg: string) => {
    setSaid("");
    setTimeout(() => setSaid(msg), 30);
  }, []);
  const notify = useCallback((msg: string) => {
    clearTimeout(toastTimer.current);
    setToast((t) => ({ msg, n: (t?.n ?? 0) + 1 }));
    toastTimer.current = setTimeout(() => setToast(null), 3600);
  }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const focus = (sel: string) => setTimeout(() => document.querySelector<HTMLElement>(sel)?.focus(), 30);

  const go = useCallback((to: Step) => {
    setStep(to);
    setMoved((n) => n + 1);
    window.scrollTo(0, 0);
    setTimeout(() => document.getElementById("stepTitle")?.focus({ preventScroll: true }), 40);
  }, []);
  const next = () => go(STEPS[Math.min(STEPS.indexOf(step) + 1, STEPS.length - 1)]);
  const back = () => go(STEPS[Math.max(STEPS.indexOf(step) - 1, 0)]);

  /* ---------- 1. server ---------- */
  const [unlocked, setUnlocked] = useState(data.unlocked);
  const [token, setToken] = useState("");
  const [tokenErr, setTokenErr] = useState("");
  const [tokenBusy, setTokenBusy] = useState(false);
  const [checks, setChecks] = useState<Check[] | null>(data.checks);
  const [checking, setChecking] = useState(false);
  const [checkedAt, setCheckedAt] = useState<number | null>(data.checkedAt);
  const [ignored, setIgnored] = useState<CheckId[]>([]);

  const blockers = (checks ?? []).filter((c) => c.state === "err" && !ignored.includes(c.id));
  const serverOk = unlocked && !!checks && !checking && blockers.length === 0;

  const runChecks = useCallback(async () => {
    if (data.dbDown) return router.refresh();
    setChecking(true);
    const r = await checkServer();
    setChecking(false);
    if (!r.ok) return notify(r.error);
    setChecks(r.checks);
    setCheckedAt(Date.now());
    const bad = r.checks.filter((c) => c.state === "err");
    setIgnored((ig) => ig.filter((id) => bad.some((c) => c.id === id)));
    say(bad.length ? `${bad.length === 1 ? "One thing" : `${bad.length} things`} to fix` : "All server checks passed");
  }, [data.dbDown, router, notify, say]);

  async function submitToken() {
    if (tokenBusy) return;
    if (!token.trim()) {
      setTokenErr("Paste the token first. It’s in the server log.");
      return focus("#token");
    }
    setTokenBusy(true);
    setTokenErr("");
    const r = await unlock(token);
    setTokenBusy(false);
    if (!r.ok) {
      setTokenErr(r.error);
      return focus("#token");
    }
    setUnlocked(true);
    say("Setup unlocked. Checking your server.");
    setTimeout(() => document.getElementById("stepTitle")?.focus({ preventScroll: true }), 40);
    void runChecks();
  }

  function ignore(id: CheckId) {
    setIgnored((ig) => [...ig, id]);
    notify("Okay. Instance health keeps a reminder until APP_URL matches.");
    focus("#nextBtn");
  }

  /* ---------- 2. owner ---------- */
  const [owner, setOwner] = useState(data.owner ?? { name: "", email: "" });
  const [ownerSaved, setOwnerSaved] = useState(data.owner);
  const [ownerErr, setOwnerErr] = useState<Errors>({});
  const [busy, setBusy] = useState(false);

  async function submitOwner() {
    const name = owner.name.trim();
    const email = owner.email.trim();
    const e: Errors = {};
    if (!name) e.name = "What should we call you?";
    if (!EMAIL.test(email)) e.email = email ? "That doesn’t look like an email yet." : "Your email, so you can sign in later.";
    setOwnerErr(e);
    if (e.name || e.email) return focus(e.name ? "#ownName" : "#ownEmail");
    setBusy(true);
    const r = await createOwner({ name, email });
    setBusy(false);
    if (!r.ok) {
      if (r.field === "name" || r.field === "email") {
        setOwnerErr({ [r.field]: r.error });
        return focus(r.field === "name" ? "#ownName" : "#ownEmail");
      }
      return notify(r.error);
    }
    if (!ownerSaved) notify("Owner account created. You’re signed in on this browser.");
    setOwnerSaved(r.owner);
    setMail((m) => ({ ...m, to: m.to || r.owner.email }));
    next();
  }

  /* ---------- 3. product ---------- */
  const b = data.board;
  const [prod, setProd] = useState({
    name: b?.name ?? "",
    tagline: b?.tagline ?? "",
    web: b?.websiteUrl ?? "",
    color: b?.brandColor ?? DEFAULT_BRAND,
    logoUrl: b?.logoUrl ?? null,
    sections: b?.sections ?? { roadmap: true, requests: true, changelog: true },
  });
  const [productSaved, setProductSaved] = useState(!!b);
  const [prodErr, setProdErr] = useState<Errors>({});
  const [lookup, setLookup] = useState<{ phase: "run" | "done"; host: string; logo?: boolean; color?: boolean; name?: boolean } | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);

  async function fetchSite() {
    if (lookup?.phase === "run") return;
    const raw = prod.web.trim();
    const host = hostOfUrl(raw);
    if (!host || !/\./.test(host)) {
      setProdErr((e) => ({ ...e, websiteUrl: raw ? "That doesn’t look like a web address. Try harbor.app." : "Type your website first, like harbor.app." }));
      return focus("#web");
    }
    setProdErr((e) => ({ ...e, websiteUrl: undefined }));
    setLookup({ phase: "run", host });
    say(`Reading ${host}`);
    const r = await lookupWebsite(raw);
    if (!r.ok) {
      setLookup(null);
      setProdErr((e) => ({ ...e, websiteUrl: r.error }));
      return focus("#web");
    }
    const i = r.info;
    setProd((p) => ({
      ...p,
      web: i.url,
      name: clip(i.name, 60) ?? (p.name || host.split(".")[0].replace(/^./, (c) => c.toUpperCase())),
      tagline: clip(i.tagline, 140) ?? p.tagline,
      color: i.color ?? p.color,
      logoUrl: i.logoUrl ?? p.logoUrl,
    }));
    setProdErr({});
    setLookup({ phase: "done", host, logo: !!i.logoUrl, color: !!i.color, name: !!i.name });
    notify(i.name ? `Found ${clip(i.name, 60)}. The preview uses ${i.color || i.logoUrl ? "its look" : "its name"} now.` : `Read ${host}. Name and colour are up to you.`);
    focus("#prodName");
  }

  async function upload(file: File) {
    setLogoBusy(true);
    const form = new FormData();
    form.set("file", file);
    const r = await uploadLogo(form);
    setLogoBusy(false);
    if (!r.ok) return notify(r.error);
    setProd((p) => ({ ...p, logoUrl: r.url }));
    notify("Logo updated");
  }

  function toggleSection(id: Section) {
    const on = !prod.sections[id];
    if (!on && Object.values(prod.sections).filter(Boolean).length === 1) {
      return notify("Keep at least one part on. Your page needs something to show.");
    }
    setProd((p) => ({ ...p, sections: { ...p.sections, [id]: on } }));
    say(`${id[0].toUpperCase()}${id.slice(1)} ${on ? "is on your page" : "is off"}`);
  }

  async function submitProduct() {
    if (!prod.name.trim()) {
      setProdErr({ name: "Give your product a name. It’s the title of your page." });
      return focus("#prodName");
    }
    const web = prod.web.trim();
    setBusy(true);
    const r = await saveProduct({
      name: prod.name.trim(),
      tagline: prod.tagline.trim() || null,
      websiteUrl: web ? (/^https?:\/\//i.test(web) ? web : `https://${web}`) : null,
      brandColor: prod.color,
      logoUrl: prod.logoUrl,
      sections: prod.sections,
    });
    setBusy(false);
    if (!r.ok) {
      const f = r.field === "websiteUrl" ? "websiteUrl" : r.field === "tagline" ? "tagline" : "name";
      if (r.field) {
        setProdErr({ [f]: r.error });
        return focus(f === "websiteUrl" ? "#web" : f === "tagline" ? "#tagline" : "#prodName");
      }
      return notify(r.error);
    }
    setProductSaved(true);
    setMail((m) => ({ ...m, from: m.from || `${prod.name.trim()} <roadmap@${(ownerSaved?.email ?? owner.email).split("@")[1] ?? "example.com"}>` }));
    next();
  }

  /* ---------- 4. email ---------- */
  const e0 = data.email;
  const [mail, setMail] = useState<MailDraft>(() => ({
    provider: e0.smtp?.provider ?? null,
    host: e0.smtp?.host ?? "",
    port: String(e0.smtp?.port ?? 587),
    security: e0.smtp?.security ?? "starttls",
    user: e0.smtp?.user ?? "",
    password: "",
    from: e0.smtp?.from ?? (b ? `${b.name} <roadmap@${(data.owner?.email ?? "").split("@")[1] || "example.com"}>` : ""),
    to: data.owner?.email ?? "",
  }));
  const [hasPassword, setHasPassword] = useState(!!e0.smtp?.hasPassword);
  const [mailPhase, setMailPhase] = useState<MailPhase>("idle");
  const [mailFail, setMailFail] = useState<MailFail | null>(null);
  // "db": saved earlier; "untested": saved with "Save anyway"; "tested": saved after a test that worked.
  const [mailSaved, setMailSaved] = useState<"db" | "untested" | "tested" | null>(e0.source === "db" ? "db" : null);
  const [mailDirty, setMailDirty] = useState(false);
  const [mailSkipped, setMailSkipped] = useState(e0.skipped && e0.source !== "env");
  const [mailErr, setMailErr] = useState<Errors>({});
  const mailEnv = e0.source === "env";

  function editMail(patch: Partial<MailDraft>) {
    setMail((m) => ({ ...m, ...patch }));
    const keys = Object.keys(patch);
    setMailErr((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !keys.includes(k))));
    if (keys.some((k) => k !== "to")) {
      if (mailPhase === "ok" || mailPhase === "fail") setMailPhase("idle");
      if (mailPhase === "ok" || mailSaved) setMailDirty(true);
    }
  }

  const PRESET: Record<Provider, [host: string, user: string]> = {
    resend: ["smtp.resend.com", "resend"],
    postmark: ["smtp.postmarkapp.com", ""],
    mailgun: ["smtp.mailgun.org", ""],
    ses: ["email-smtp.eu-west-1.amazonaws.com", ""],
    other: ["", ""],
  };
  function pickProvider(p: Provider) {
    editMail({ provider: p, host: PRESET[p][0], port: "587", security: "starttls", user: PRESET[p][1] });
    setMailErr({});
  }

  const smtpOf = () => ({
    provider: mail.provider ?? ("other" as const),
    host: mail.host.trim(),
    port: Number(mail.port.trim()) as number,
    security: mail.security,
    user: mail.user.trim(),
    password: mail.password,
    from: mail.from.trim(),
  });

  function mailInvalid(withTo: boolean) {
    const e: Errors = {};
    if (!mail.host.trim()) e.host = "Add your SMTP server’s address.";
    if (!/^\d{1,5}$/.test(mail.port.trim())) e.port = "A number, like 587.";
    if (!EMAIL.test(addrOf(mail.from))) e.from = `Add a from address, like ${prod.name.trim() || "Ductmap"} <roadmap@${(ownerSaved?.email ?? "you@example.com").split("@")[1]}>.`;
    if (withTo && !EMAIL.test(mail.to.trim())) e.to = "Where should the test go?";
    setMailErr(e);
    const first = (["host", "port", "from", "to"] as const).find((k) => e[k]);
    if (first) focus(`#m-${first}`);
    return !!first;
  }

  async function sendTest() {
    if (mailPhase === "sending" || mailInvalid(true)) return;
    setMailPhase("sending");
    setMailFail(null);
    setMailDirty(false);
    const r = await sendTestEmail(smtpOf(), mail.to.trim());
    if (r.ok) {
      setMailPhase("ok");
      return say("Test email sent");
    }
    if (r.field && !("kind" in r && r.kind)) {
      setMailPhase("idle");
      const f = r.field === "to" ? "to" : r.field;
      setMailErr({ [f]: r.error });
      return focus(`#m-${f}`);
    }
    setMailPhase("fail");
    setMailFail({
      kind: ("kind" in r && r.kind) || null,
      reply: ("reply" in r && r.reply) || "",
      error: r.error,
      host: mail.host.trim(),
      port: mail.port.trim(),
      provider: mail.provider,
    });
    say(`Test failed. ${r.error}`);
  }

  async function saveMail(how: "tested" | "untested") {
    if (mailInvalid(false)) return false;
    setBusy(true);
    const r = await saveEmailSettings(smtpOf());
    setBusy(false);
    if (!r.ok) {
      if (r.field) setMailErr({ [r.field]: r.error });
      notify(r.error);
      return false;
    }
    setMailSaved(how);
    setMailDirty(false);
    setMailSkipped(false);
    if (mail.password) setHasPassword(true);
    return true;
  }

  async function saveAnyway() {
    if (await saveMail("untested")) {
      setMailPhase("idle");
      notify("Saved. If sending fails, links fall back to the server log.");
      focus("#nextBtn");
    }
  }

  async function skipMail() {
    setBusy(true);
    const r = await skipEmail();
    setBusy(false);
    if (!r.ok) return notify(r.error);
    setMailSkipped(true);
    setMailSaved(null);
    setMailPhase("idle");
    next();
  }

  const mailReady = mailEnv || mailSkipped || mailPhase === "ok" || (!!mailSaved && !mailDirty);
  const mailOn = mailEnv || (!!mailSaved && !mailSkipped) || mailPhase === "ok";

  async function submitEmail() {
    if (mailEnv || mailSkipped) return next();
    if (mailPhase === "ok" && (mailDirty || mailSaved !== "tested")) {
      if (!(await saveMail("tested"))) return;
      return next();
    }
    if (mailSaved && !mailDirty) return next();
    say("Send a test email first, or skip for now");
    focus("#mailTest");
  }

  /* ---------- 5. extras ---------- */
  const x = data.extras;
  const [ai, setAi] = useState<AiDraft>({ on: !!x.gemini, key: "", phase: "idle", err: "", stored: x.gemini?.source === "db", env: x.gemini?.source === "env" });
  const [gh, setGh] = useState<OAuthDraft>({ on: !!x.github, id: x.github?.clientId ?? "", secret: "", stored: x.github?.source === "db", env: x.github?.source === "env", err: {} });
  const [gg, setGg] = useState<OAuthDraft>({ on: !!x.google, id: x.google?.clientId ?? "", secret: "", stored: x.google?.source === "db", env: x.google?.source === "env", err: {} });

  const aiReady = ai.env || ai.phase === "ok" || (ai.stored && !ai.key.trim());
  function oauthErrors(which: "gh" | "gg", d: OAuthDraft): Errors {
    if (d.env) return {};
    const e: Errors = {};
    const id = d.id.trim();
    if (which === "gh") {
      if (!/^[A-Za-z0-9.]{16,}$/.test(id)) e.id = id ? "That doesn’t look like a GitHub client ID." : "Paste the client ID.";
    } else if (!/\.apps\.googleusercontent\.com$/.test(id)) {
      e.id = id ? "Google client IDs end with .apps.googleusercontent.com." : "Paste the client ID.";
    }
    const keep = d.stored && id === (which === "gh" ? x.github?.clientId : x.google?.clientId);
    const sec = d.secret.trim();
    if (!(keep && !sec) && sec.length < 10) e.secret = sec ? "That looks too short for a client secret." : "Paste the client secret.";
    return e;
  }
  const ghOk = gh.on && Object.keys(oauthErrors("gh", gh)).length === 0;
  const ggOk = gg.on && Object.keys(oauthErrors("gg", gg)).length === 0;
  const anyExtra = ai.on || gh.on || gg.on;

  async function testKey() {
    if (ai.phase === "testing") return;
    if (!ai.key.trim()) {
      setAi((a) => ({ ...a, err: "Paste your key first." }));
      return focus("#aiKey");
    }
    setAi((a) => ({ ...a, phase: "testing", err: "" }));
    const r = await testGeminiKey(ai.key);
    if (r.ok) {
      setAi((a) => ({ ...a, phase: "ok" }));
      say("The key works");
    } else {
      setAi((a) => ({ ...a, phase: "idle", err: r.error }));
      focus("#aiKey");
    }
  }

  async function submitExtras() {
    let bad: string | null = null;
    if (ai.on && !aiReady) {
      setAi((a) => ({ ...a, err: a.key.trim() ? "Test the key first, so you know it works." : "Paste your key, or switch AI helpers off." }));
      bad = "#aiKey";
    }
    for (const [which, d, set] of [
      ["gh", gh, setGh],
      ["gg", gg, setGg],
    ] as const) {
      if (!d.on) continue;
      const e = oauthErrors(which, d);
      set((v) => ({ ...v, err: e }));
      if (!bad && (e.id || e.secret)) bad = `#${which}${e.id ? "Id" : "Secret"}`;
    }
    if (bad) return focus(bad);

    const oauth = (d: OAuthDraft, wasOn: boolean) =>
      d.env ? undefined : d.on ? { clientId: d.id.trim(), clientSecret: d.secret.trim() } : wasOn ? null : undefined;
    setBusy(true);
    const saved = await saveExtrasSettings({
      github: oauth(gh, !!x.github),
      google: oauth(gg, !!x.google),
      geminiKey: ai.env ? undefined : ai.on ? (ai.key.trim() ? ai.key.trim() : undefined) : x.gemini ? null : undefined,
    });
    if (!saved.ok) {
      setBusy(false);
      return notify(saved.error);
    }
    const done = await finishSetup();
    setBusy(false);
    if (!done.ok) return notify(done.error);
    go("done");
    say("Setup complete");
  }

  /* ---------- the Continue button ---------- */
  async function submit() {
    if (busy) return;
    switch (step) {
      case "server":
        if (!unlocked) return submitToken();
        if (!serverOk) {
          say("Fix the red item first");
          return focus("[data-recheck]");
        }
        return next();
      case "owner":
        return submitOwner();
      case "product":
        return submitProduct();
      case "email":
        return submitEmail();
      case "extras":
        return submitExtras();
    }
  }

  const nextDisabled = (step === "server" && !serverOk) || (step === "email" && !mailReady);

  return {
    data,
    step,
    moved,
    go,
    back,
    submit,
    busy,
    nextDisabled,
    toast,
    said,
    notify,
    say,
    // server
    unlocked,
    token,
    setToken: (v: string) => {
      setToken(v);
      if (tokenErr) setTokenErr("");
    },
    tokenErr,
    tokenBusy,
    checks,
    checking,
    checkedAt,
    ignored,
    ignore,
    blockers,
    serverOk,
    runChecks,
    // owner
    owner,
    setOwner: (patch: Partial<typeof owner>) => {
      setOwner((o) => ({ ...o, ...patch }));
      setOwnerErr((e) => ({ ...e, ...Object.fromEntries(Object.keys(patch).map((k) => [k, undefined])) }));
    },
    ownerErr,
    ownerSaved,
    // product
    prod,
    setProd: (patch: Partial<typeof prod>) => {
      setProd((p) => ({ ...p, ...patch }));
      if (patch.web !== undefined && lookup?.phase === "done") setLookup(null);
      setProdErr((e) => ({ ...e, ...Object.fromEntries(Object.keys(patch).map((k) => [k === "web" ? "websiteUrl" : k, undefined])) }));
    },
    prodErr,
    productSaved,
    lookup,
    fetchSite,
    logoBusy,
    upload,
    toggleSection,
    // email
    mail,
    editMail,
    pickProvider,
    hasPassword,
    mailPhase,
    mailFail,
    mailSaved,
    mailDirty,
    mailSkipped,
    unskip: () => {
      setMailSkipped(false);
      focus("#m-host");
    },
    mailErr,
    mailEnv,
    mailOn,
    mailReady,
    sendTest,
    saveAnyway,
    skipMail,
    // extras
    ai,
    setAi,
    gh,
    setGh,
    gg,
    setGg,
    aiReady,
    ghOk,
    ggOk,
    anyExtra,
    testKey,
  };
}

export type Setup = ReturnType<typeof useSetup>;
