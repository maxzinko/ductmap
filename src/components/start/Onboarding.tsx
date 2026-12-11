"use client";

import Link from "next/link";
import { signOut } from "@/app/sign-in/actions";
import { useDeferredValue, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { DuctLockup } from "../brand/DuctMark";
import { ThemeToggle } from "../board/ThemeToggle";
import { Button, buttonClass } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { Ripples } from "../ui/Ripples";
import { Segmented } from "../ui/Segmented";
import { bitsStyles as bs, Spinner } from "../setup/bits";
import { brandScopeCss } from "../setup/brand";
import { PreviewStage, type Dev } from "../setup/PublicPreview";
import { Head } from "../setup/steps";
import { AccountStep, ItemsStep, LinkStep, LiveStep, SectionsStep, StatusesStep, WebsiteStep } from "./steps";
import type { StartData } from "./types";
import { STEP_LABEL, useOnboarding, type Onboarding as Flow } from "./useOnboarding";
import st from "../setup/Setup.module.css";
import s from "./Start.module.css";

/**
 * Cloud sign-up (prototypes/31-onboarding.html): build the public page first, one thing per screen, with the page
 * itself filling in on the right; then "Save your page" makes the account and puts it live. Split layout: on narrow
 * screens the preview is a tab of its own (Set up / Preview).
 */

function head(w: Flow): [string, ReactNode] | null {
  switch (w.step) {
    case "website":
      if (w.siteSt === "found")
        return [
          "Is this you?",
          <>
            Found on <b>{w.found?.host ?? w.web}</b>. Change anything; the preview follows along.
          </>,
        ];
      if (w.siteSt === "manual") return ["Add the basics", "Name your product and pick a colour. The logo can come later."];
      return ["Paste your website", "We’ll grab your product’s name, logo and brand colour. You can change anything after."];
    case "link":
      return ["Pick your link", "Your public page lives here."];
    case "statuses":
      return ["Name your stages", "Every item sits in one of four stages. Call them what you like; what they mean stays the same."];
    case "sections":
      return ["What’s on your page", "Three parts, one link. Turn off what you don’t need; you can turn it back on any time in Settings."];
    case "items":
      return ["Add your first items", "Type a few, or start with samples. Nothing here is final."];
    case "account":
      if (w.account.phase !== "pick") return null; // the email and code views bring their own
      return [
        "Save your page",
        <>
          It’s built. {w.data.user ? "Put it live" : "Make an account to keep it and put it live"} at <b>{w.host}</b>.
        </>,
      ];
    default:
      return null;
  }
}

/** "about 2 min to go" from the steps left. */
function eta(left: number) {
  if (left <= 0) return "all set";
  const secs = left * 25;
  return secs <= 60 ? "under a minute to go" : `about ${Math.round(secs / 60)} min to go`;
}

export function Onboarding({ data }: { data: StartData }) {
  const w = useOnboarding(data);
  const top = useRef<HTMLElement>(null);
  // On a narrow screen the preview is a tab of its own; it goes back to the form on the next step.
  const [paneFor, setPaneFor] = useState<string | null>(null);
  const pane = paneFor === w.step ? "pane" : "form";
  const [dev, setDev] = useState<Dev>("desk");

  // The brand colour, for everything inside [data-bs]. Deferred, so dragging the colour picker stays smooth.
  const color = useDeferredValue(w.draft.site.color);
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

  const n = w.order.length;
  const i = Math.max(w.idx, 0);
  const h = head(w);
  const https = !data.live ? true : data.live.url.startsWith("https:");
  const formStep = w.step !== "live" && w.step !== "account";
  const Wrap = formStep ? "form" : "div";
  const nextLabel = w.step === "items" ? (w.items.length ? "Continue" : "Skip for now") : "Continue";
  const nextDisabled =
    w.busy ||
    (w.step === "website" && (w.siteSt === "idle" || w.siteSt === "fetching" || !w.named)) ||
    (w.step === "link" && w.slugSt !== "ok");

  return (
    <div className={`${bs.scope} ${s.root} ${pane === "pane" ? st.showPane : ""}`}>
      <style>{brandCss}</style>
      <header ref={top} className={st.top}>
        <div className={st.topIn}>
          <span className={st.brand}>
            <DuctLockup size={28} />
          </span>
          <div className={st.mid}>
            <div
              className={st.prog}
              role="progressbar"
              aria-label="Sign-up progress"
              aria-valuemin={1}
              aria-valuemax={n}
              aria-valuenow={i + 1}
              aria-valuetext={`Step ${i + 1} of ${n}, ${STEP_LABEL[w.step]}`}
            >
              <div className={st.progBar} aria-hidden="true">
                {w.order.map((x, k) => (
                  <i key={x} className={k < i || w.step === "live" ? st.done : k === i ? st.cur : undefined} />
                ))}
              </div>
              <span className={st.progL} aria-hidden="true">
                Step {i + 1} of {n} · <b>{STEP_LABEL[w.step]}</b> · {eta(n - 1 - i)}
              </span>
            </div>
          </div>
          <div className={st.act}>
            {data.user ? (
              <>
                {data.user.boards > 0 && (
                  <Link className={buttonClass("text", "md", s.topLink)} href="/admin">
                    Your boards
                  </Link>
                )}
                <form action={signOut}>
                  <button type="submit" className={buttonClass("text", "md", s.topLink)}>
                    Sign out
                  </button>
                </form>
              </>
            ) : (
              <>
                <span className={s.have}>Have an account?</span>
                <Link className={buttonClass("text", "md", s.topLink)} href="/sign-in">
                  Sign in
                </Link>
              </>
            )}
            <ThemeToggle />
          </div>
        </div>
      </header>

      <div className={st.toggle}>
        <Segmented
          label="Show"
          options={[
            { value: "form", label: "Set up" },
            { value: "pane", label: "Preview" },
          ]}
          value={pane}
          onChange={(v) => {
            setPaneFor(v === "pane" ? w.step : null);
            if (v === "pane" && window.matchMedia("(max-width: 680px)").matches) setDev("phone");
            window.scrollTo(0, 0);
          }}
        />
      </div>

      <main className={st.sp}>
        <section className={st.form} aria-labelledby="stepTitle">
          {/* The account step holds the sign-in forms, so it (and the live step) isn't a form itself. */}
          <Wrap
            key={w.moved}
            className={`${st.step} ${w.moved ? st.enter : ""}`}
            {...(formStep && {
              noValidate: true,
              onSubmit: (e: FormEvent) => {
                e.preventDefault();
                w.submit();
              },
            })}
          >
            {w.notice && w.step !== "live" && (
              <p className={s.notice} role="alert">
                <Icon name="error" fill />
                <span>{w.notice.text}</span>
              </p>
            )}
            {h && <Head title={h[0]} lead={h[1]} />}
            {w.step === "website" && <WebsiteStep w={w} />}
            {w.step === "link" && <LinkStep w={w} />}
            {w.step === "statuses" && <StatusesStep w={w} />}
            {w.step === "sections" && <SectionsStep w={w} />}
            {w.step === "items" && <ItemsStep w={w} />}
            {w.step === "account" && <AccountStep w={w} />}
            {w.step === "live" && <LiveStep w={w} />}
            {formStep && (
              <div className={st.actions}>
                {w.idx > 0 && (
                  <Button variant="text" onClick={w.back}>
                    <Icon name="arrow_back" />
                    Back
                  </Button>
                )}
                <span className={st.spacer} />
                {w.step === "website" && w.siteSt === "idle" && (
                  <Button variant="text" onClick={w.manual}>
                    Skip, I’ll type it
                  </Button>
                )}
                <Button id="nextBtn" type="submit" variant="filled" size="lg" className={st.grow} disabled={nextDisabled} aria-busy={w.busy || undefined}>
                  {nextLabel}
                  {w.busy ? <Spinner className={st.trail} /> : <Icon name="arrow_forward" className={st.trail} />}
                </Button>
              </div>
            )}
          </Wrap>
        </section>
        <aside className={st.pane} aria-label="Live preview of your public page">
          <PreviewStage brand={w.preview} host={w.host} https={https} dev={dev} onDev={setDev} tab={w.shownTab} />
        </aside>
      </main>

      <div className={`${st.toast} ${w.toast ? st.show : ""}`} role="status" aria-live="polite">
        {w.toast && <span key={w.toast.n}>{w.toast.msg}</span>}
      </div>
      <div className="sr" aria-live="polite">
        {w.said}
      </div>
      <Ripples />
    </div>
  );
}

/** The bar alone, while the flow's data loads. */
export function OnboardingFallback() {
  return (
    <div className={bs.scope}>
      <header className={st.top}>
        <div className={st.topIn}>
          <span className={st.brand}>
            <DuctLockup size={28} />
          </span>
        </div>
      </header>
    </div>
  );
}
