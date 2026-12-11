"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { DuctLockup, DuctMark } from "../brand/DuctMark";
import { ThemeToggle } from "../board/ThemeToggle";
import { Button, iconButtonClass } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { Ripples } from "../ui/Ripples";
import { Segmented } from "../ui/Segmented";
import { bitsStyles as bs, Spinner } from "./bits";
import { brandScopeCss } from "./brand";
import { checkTitle, hostOf } from "./Checks";
import { HealthPanel } from "./HealthPanel";
import { PreviewStage, type Dev } from "./PublicPreview";
import { StatusPane, statusStyles, type PaneRow } from "./StatusPane";
import { DoneStep, EmailStep, ExtrasStep, Head, LogoTile, OwnerStep, ProductStep, ServerStep } from "./steps";
import { STEP_LABEL, STEPS, type Step, type WizardData } from "./types";
import { useSetup, type Setup } from "./useSetup";
import s from "./Setup.module.css";

/**
 * The first-run setup wizard (prototypes/39-selfhost-setup.html): six steps, one thing per screen, with the
 * instance filling in on the right (or the live public page on the product step and Done).
 */

const HEAD: Record<Exclude<Step, "done">, (w: Setup) => [string, string]> = {
  server: (w) =>
    w.unlocked
      ? ["Server check", "Here’s what your server told us. Fix anything red, then make your account."]
      : w.data.dbDown
        ? ["Your server needs a hand", "Ductmap is up, but it can’t reach its database yet. Fix that, then check again."]
        : ["Welcome to your Ductmap", "Your server is up. Unlock setup with the token from the server log, and we’ll check that everything is wired up. About five minutes."],
  owner: () => ["Create the owner account", "That’s you. Invite the rest of your team from the admin later."],
  product: () => ["Your product", "Name it and pick a colour. Until you do, the page wears Ductmap’s."],
  email: () => ["Email", "Ductmap sends sign-in links, “your idea shipped” notes and changelog emails. Any SMTP server works."],
  extras: () => ["Optional extras", "All optional, all skippable. They’re in Settings later, too."],
};

function paneRows(w: Setup): PaneRow[] {
  const d = w.data;
  const cur = w.step;
  const named = w.prod.name.trim();
  const sections = (["roadmap", "requests", "changelog"] as const).filter((k) => w.prod.sections[k]).map((k) => k[0].toUpperCase() + k.slice(1));
  const server: Pick<PaneRow, "state" | "detail"> = d.dbDown
    ? { state: "err", detail: "Database needs a fix" }
    : !w.unlocked
      ? { state: "lock", detail: "Paste the setup token to start" }
      : w.checking || !w.checks
        ? { state: "run", detail: "Checking…" }
        : w.blockers.length
          ? { state: "err", detail: `${w.blockers.map((c) => checkTitle(c.id)).join(", ")} ${w.blockers.length === 1 ? "needs" : "need"} a fix` }
          : { state: "ok", detail: "All checks passed" };
  const mail: Pick<PaneRow, "state" | "detail"> = w.mailEnv
    ? { state: "ok", detail: `Set in the environment: ${d.email.smtp?.host}` }
    : w.mailPhase === "ok"
      ? { state: "ok", detail: `Tested with ${w.mail.host.trim()}` }
      : w.mailSaved === "untested"
        ? { state: "warn", detail: "Saved, not tested" }
        : w.mailSaved && !w.mailSkipped
          ? { state: "ok", detail: `Sending through ${w.mail.host.trim()}` }
          : w.mailSkipped
            ? { state: "skip", detail: "Skipped: links go to the server log" }
            : { state: "todo", detail: "Links go to the server log for now" };
  const ways = ["Email link", w.ghOk && "GitHub", w.ggOk && "Google"].filter(Boolean).join(" · ");
  const aiOn = w.ai.on && w.aiReady;
  return [
    { key: "server", current: cur === "server", icon: "dns", title: "Server", ...server },
    {
      key: "owner",
      current: cur === "owner",
      icon: "person",
      title: "Owner",
      state: w.ownerSaved ? "ok" : "todo",
      detail: w.ownerSaved ? `${w.ownerSaved.name} · ${w.ownerSaved.email}` : "Not created yet",
    },
    {
      key: "page",
      current: cur === "product",
      icon: "public",
      title: "Public page",
      state: w.productSaved ? "ok" : "todo",
      detail: named ? (
        <>
          <span className={statusStyles.dot} />
          {named} · {sections.join(", ")}
        </>
      ) : (
        "Says “Ductmap” until you name it"
      ),
    },
    { key: "email", current: cur === "email", icon: "mail", title: "Email", ...mail },
    { key: "signin", current: cur === "extras", icon: "login", title: "Sign-in", state: "ok", word: "On", detail: ways },
    {
      key: "ai",
      current: cur === "extras",
      icon: "auto_awesome",
      title: "AI helpers",
      state: aiOn ? "ok" : "off",
      word: aiOn ? "On" : "Off",
      detail: w.ai.on ? (aiOn ? "Gemini, key tested" : "Waiting for a tested key") : "Add a Gemini key any time",
    },
  ];
}

export function Wizard({ data }: { data: WizardData }) {
  const w = useSetup(data);
  const d = w.data;
  const step = w.step;
  const idx = STEPS.indexOf(step);
  const top = useRef<HTMLElement>(null);
  // On a narrow screen the pane is a tab of its own; it goes back to the form on the next step.
  const [paneFor, setPaneFor] = useState<Step | null>(null);
  const pane = paneFor === step ? "pane" : "form";
  const [dev, setDev] = useState<Dev>("desk");
  const [health, setHealth] = useState(false);
  const [healthMounted, setHealthMounted] = useState(false);

  // The owner's colour, for everything inside [data-bs]. Deferred, so dragging the colour picker stays smooth.
  const color = useDeferredValue(w.prod.color);
  const brandCss = useMemo(() => brandScopeCss(color), [color]);

  // The bar's height, for the sticky phone toggle under it; and its colour once the page scrolls under it.
  useEffect(() => {
    const el = top.current;
    if (!el) return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty("--top-h", `${el.offsetHeight}px`));
    ro.observe(el);
    const sync = () => el.toggleAttribute("data-scrolled", window.scrollY > 4);
    sync();
    window.addEventListener("scroll", sync, { passive: true });
    return () => {
      ro.disconnect();
      window.removeEventListener("scroll", sync);
    };
  }, []);


  const showPage = step === "product" || step === "done";
  const host = hostOf(d.appUrl);
  const https = d.appUrl.startsWith("https://");
  const named = w.prod.name.trim();
  const pgVersion = d.checks?.find((c) => c.id === "db")?.message.match(/Postgres ([\d.]+)/)?.[1];
  const chips = [
    { icon: "deployed_code" as const, label: `v${d.version}` },
    ...(d.docker ? [{ icon: "inventory_2" as const, label: "Docker" }] : []),
    ...(pgVersion ? [{ icon: "database" as const, label: `Postgres ${pgVersion.split(".")[0]}` }] : []),
  ];

  const healthInfo = {
    appUrl: d.appUrl,
    openedOrigin: d.openedOrigin,
    version: d.version,
    email: w.mailEnv
      ? { host: d.email.smtp!.host, port: d.email.smtp!.port, source: "env" as const }
      : w.mailOn && w.mail.host.trim()
        ? { host: w.mail.host.trim(), port: Number(w.mail.port) || 587, source: "db" as const }
        : null,
    github: w.ghOk && (w.gh.env || w.gh.stored || step === "done"),
    google: w.ggOk && (w.gg.env || w.gg.stored || step === "done"),
    ai: w.ai.on && w.aiReady && (w.ai.env || w.ai.stored || step === "done"),
    linkMinutes: d.linkMinutes,
    setupOpen: step !== "done",
  };

  const bad = w.blockers.length > 0 || d.dbDown;
  const continueLabel = step === "extras" ? (w.anyExtra ? "Finish setup" : "Skip and finish") : "Continue";
  const note =
    step === "server" && w.unlocked && w.checks && !w.checking && w.blockers.length ? (
      <span className={s.blk}>
        <Icon name="error" fill />
        Fix the red item to go on
      </span>
    ) : step === "email" && !w.mailReady ? (
      <span className={`${s.blk} ${s.info}`}>
        <Icon name="info" fill />
        Send a test first, or skip for now
      </span>
    ) : null;
  const head = step === "done" ? null : HEAD[step](w);

  return (
    <div className={`${bs.scope} ${pane === "pane" ? s.showPane : ""}`}>
      <style>{brandCss}</style>
      <header ref={top} className={s.top}>
        <div className={s.topIn}>
          <span className={s.brand}>
            <DuctLockup size={28} />
            <span className={s.tag}>Setup</span>
          </span>
          <div className={s.mid}>
            <div
              className={s.prog}
              role="progressbar"
              aria-label="Setup progress"
              aria-valuemin={1}
              aria-valuemax={STEPS.length}
              aria-valuenow={idx + 1}
              aria-valuetext={`Step ${idx + 1} of ${STEPS.length}, ${STEP_LABEL[step]}`}
            >
              <div className={s.progBar} aria-hidden="true">
                {STEPS.map((x, k) => (
                  <i key={x} className={k < idx || step === "done" ? s.done : k === idx ? s.cur : undefined} />
                ))}
              </div>
              <span className={s.progL} aria-hidden="true">
                Step {idx + 1} of {STEPS.length} · <b>{STEP_LABEL[step]}</b>
              </span>
            </div>
          </div>
          <div className={s.act}>
            <span className={s.inst}>
              <Icon name="dns" />
              <span>
                {host} · v{d.version}
              </span>
            </span>
            {(w.unlocked || step === "done") && (
              <button
                type="button"
                className={iconButtonClass(bad ? s.dot : undefined)}
                aria-label={bad ? "Instance health, something needs a fix" : "Instance health"}
                title="Instance health"
                onClick={() => {
                  setHealthMounted(true);
                  setHealth(true);
                }}
              >
                <Icon name="monitor_heart" />
              </button>
            )}
            <ThemeToggle />
          </div>
        </div>
      </header>

      <div className={s.toggle}>
        <Segmented
          label="Show"
          options={[
            { value: "form", label: "Set up" },
            { value: "pane", label: showPage ? "Preview" : "Status" },
          ]}
          value={pane}
          onChange={(v) => {
            setPaneFor(v === "pane" ? step : null);
            // A phone shows the preview at phone size.
            if (v === "pane" && window.matchMedia("(max-width: 680px)").matches) setDev("phone");
            window.scrollTo(0, 0);
          }}
        />
      </div>

      <main className={s.sp}>
        <section className={s.form} aria-labelledby="stepTitle">
          {step === "done" ? (
            <div key={w.moved} className={`${s.step} ${w.moved ? s.enter : ""}`}>
              <DoneStep w={w} />
            </div>
          ) : (
            <form
              key={w.moved}
              className={`${s.step} ${w.moved ? s.enter : ""}`}
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                void w.submit();
              }}
            >
              <Head title={head![0]} lead={head![1]} />
              {step === "server" && <ServerStep w={w} />}
              {step === "owner" && <OwnerStep w={w} />}
              {step === "product" && <ProductStep w={w} />}
              {step === "email" && <EmailStep w={w} />}
              {step === "extras" && <ExtrasStep w={w} />}
              {(step !== "server" || w.unlocked || d.dbDown) && (
                <div className={s.actions}>
                  {idx > 0 && (
                    <Button variant="text" onClick={w.back}>
                      <Icon name="arrow_back" />
                      Back
                    </Button>
                  )}
                  <span className={s.spacer} />
                  {note}
                  {step === "server" && d.dbDown ? (
                    <Button variant="filled" size="lg" onClick={() => void w.runChecks()}>
                      <Icon name="refresh" />
                      Check again
                    </Button>
                  ) : (
                    <Button id="nextBtn" type="submit" variant="filled" size="lg" className={s.grow} disabled={w.nextDisabled} aria-busy={w.busy || undefined}>
                      {continueLabel}
                      {w.busy ? <Spinner className={s.trail} /> : <Icon name="arrow_forward" className={s.trail} />}
                    </Button>
                  )}
                </div>
              )}
            </form>
          )}
        </section>
        <aside className={s.pane} aria-label={showPage ? "Live preview of your public page" : "Your instance so far"}>
          {showPage ? (
            <PreviewStage brand={{ name: w.prod.name, tagline: w.prod.tagline, logoUrl: w.prod.logoUrl, sections: w.prod.sections }} host={host} https={https} dev={dev} onDev={setDev} />
          ) : (
            <StatusPane
              host={host}
              https={https}
              title={named || "Your Ductmap"}
              mark={named ? <LogoTile name={named} logoUrl={w.prod.logoUrl} color={w.prod.color} size={40} /> : <DuctMark size={34} />}
              chips={chips}
              rows={paneRows(w)}
            />
          )}
        </aside>
      </main>

      {healthMounted && (
        <Dialog open={health} onClose={() => setHealth(false)} onClosed={() => setHealthMounted(false)} labelledBy="hlH" className={s.dlg}>
          <HealthPanel
            info={healthInfo}
            checks={w.checks}
            checking={w.checking}
            checkedAt={w.checkedAt}
            onRecheck={() => void w.runChecks()}
            ignored={w.ignored}
            titleId="hlH"
            end={
              <button type="button" className={iconButtonClass()} aria-label="Close" onClick={() => setHealth(false)}>
                <Icon name="close" />
              </button>
            }
          />
        </Dialog>
      )}

      <div className={`${s.toast} ${w.toast ? s.show : ""}`} role="status" aria-live="polite">
        {w.toast && <span key={w.toast.n}>{w.toast.msg}</span>}
      </div>
      <div className="sr" aria-live="polite">
        {w.said}
      </div>
      <Ripples />
    </div>
  );
}

/** The bar alone, while the wizard's data loads. */
export function WizardFallback() {
  return (
    <div className={bs.scope}>
      <header className={s.top}>
        <div className={s.topIn}>
          <span className={s.brand}>
            <DuctLockup size={28} />
            <span className={s.tag}>Setup</span>
          </span>
        </div>
      </header>
    </div>
  );
}
