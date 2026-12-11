"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { VisitorAction } from "@/db/schema";
import type { ActionResult } from "@/lib/server/visitors";
import { confirmWithCode, requestCode } from "@/lib/visitor-actions";
import { cooldownText, useCooldown } from "../auth/useCooldown";
import { buttonClass, iconButtonClass } from "../ui/Button";
import { Icon, type IconName } from "../ui/Icon";
import { ShapeIcon } from "../ui/Shapes";
import { useSnackbar } from "../ui/Snackbar";
import { CodeBoxes, EMPTY_CODE } from "./CodeBoxes";
import { emailProblem } from "./model";
import { useVisitor, type AskStep } from "./VisitorProvider";
import styles from "./Visitor.module.css";

export type AskMode = "pop" | "sheet" | "dialog";

type CodeState = { status: "idle" | "checking" | "error" | "expired" | "tries" | "fail"; message?: string };

const RESEND_SECONDS = 30;
const FAILED = { ok: false as const, error: "Couldn’t reach the server. Check your connection and try again." };

/**
 * The email ask's steps: email, then the 6-digit code (or the link in the email), then done. One component for
 * every place that needs a confirmed email: a vote (in the sheet or popover), posting a request (the Submit dialog's
 * last step), subscribing to the changelog, and a fresh link when an emailed one ran out.
 *
 * The server's answers show in place: a bad address under the field, "we just sent one" while throttled, a wrong
 * code (the boxes shake), an expired code or too many tries (with a button for a new one).
 */
export function AskFlow({
  action,
  title,
  mode,
  start,
  headingId,
  expired,
  focusFirst = "field",
  onStep,
  onDone,
  onClose,
  onBack,
}: {
  action: VisitorAction;
  /** The idea being voted for, for the copy. */
  title?: string;
  mode: AskMode;
  start: { step: "email" | "code"; email: string };
  headingId: string;
  /** The emailed link ran out: say so, and offer a fresh one (prototype 38 #expired-link/vote). */
  expired?: boolean;
  /** What gets focus first: the heading (the sheet, so the keyboard doesn't jump up while it slides in) or a field. */
  focusFirst?: "heading" | "field";
  onStep?: (step: AskStep, email: string) => void;
  onDone?: (result: ActionResult, email: string) => void;
  /** "Not now" and "Done". */
  onClose: () => void;
  /** Shows "Back" instead of "Not now" on the email step (the Submit dialog goes back to the form). */
  onBack?: () => void;
}) {
  const v = useVisitor();
  const snack = useSnackbar();
  const [step, setStep] = useState<AskStep>(start.step);
  const [email, setEmail] = useState(start.email || v.status.email || v.lastSent?.email || "");
  const [emailErr, setEmailErr] = useState("");
  const [sending, setSending] = useState(false);
  const [digits, setDigits] = useState(EMPTY_CODE);
  const [code, setCode] = useState<CodeState>({ status: "idle" });
  const [shake, setShake] = useState(0);
  const [result, setResult] = useState<ActionResult | null>(null);
  // Picking a waiting code up again: the resend cooldown goes on from when that code went out.
  const [waited] = useState(() =>
    v.lastSent && v.lastSent.email === start.email ? Math.max(0, RESEND_SECONDS - Math.round((Date.now() - v.lastSent.at) / 1000)) : 0,
  );
  const { left, start: startCooldown } = useCooldown(waited);
  const [moved, setMoved] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const sheet = mode === "sheet";
  const k = action.kind;

  // Focus follows the step: the field on the email step, the first box on the code step, the heading when done.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const heading = el.querySelector<HTMLElement>("h2");
    const target =
      !moved && focusFirst === "heading"
        ? heading
        : step === "email"
          ? el.querySelector<HTMLInputElement>("input[type=email]")
          : step === "code"
            ? el.querySelector<HTMLInputElement>("input")
            : heading;
    // after the surface's own open (a <dialog> focuses its first button)
    const t = requestAnimationFrame(() => {
      target?.focus({ preventScroll: true });
      if (target instanceof HTMLInputElement && target.type === "email") target.select();
    });
    return () => cancelAnimationFrame(t);
  }, [step, moved, focusFirst]);

  function go(next: AskStep, address = email) {
    setStep(next);
    setMoved(true);
    onStep?.(next, address.trim());
  }

  async function send(again = false) {
    const problem = emailProblem(email);
    if (problem) {
      setEmailErr(problem);
      root.current?.querySelector<HTMLInputElement>("input[type=email]")?.focus();
      return;
    }
    const address = email.trim();
    setSending(true);
    const r = await requestCode(address, action).catch(() => FAILED);
    setSending(false);
    if (r.ok) {
      v.noteSent(address);
      startCooldown(RESEND_SECONDS);
      setDigits(EMPTY_CODE);
      setCode({ status: "idle" });
      if (again) snack.show({ message: `Sent a new code to ${address}.` });
      go("code", address);
      return;
    }
    if (step === "code") setCode({ status: "fail", message: r.error });
    else if ("code" in r && r.code === "throttled" && v.lastSent?.email === address) {
      // a code went to this address moments ago: type that one
      setCode({ status: "fail", message: r.error });
      go("code", address);
    } else setEmailErr(r.error);
  }

  async function check(value: string) {
    setCode({ status: "checking" });
    const address = email.trim();
    const r = await confirmWithCode(address, value).catch(() => FAILED);
    if (r.ok) {
      setResult(r.result);
      void v.confirmed(r.result, address);
      onDone?.(r.result, address);
      go("done", address);
      return;
    }
    const c = "code" in r ? r.code : undefined;
    const status = c === "invalid" ? "error" : c === "expired" ? "expired" : c === "tries" ? "tries" : "fail";
    setCode({ status, message: r.error });
    if (status === "error") {
      setShake((n) => n + 1);
      requestAnimationFrame(() => root.current?.querySelector<HTMLInputElement>("input")?.focus());
    }
  }

  const copy = COPY[k === "signin" ? "vote" : k];
  const about = (sheetText: string) => (sheet || !title ? sheetText : <b>{title}</b>);
  const acts = (secondary: ReactNode, primary: ReactNode) =>
    sheet ? (
      <div className={styles.shActs}>
        {primary}
        {secondary}
      </div>
    ) : (
      <div className={styles.acts}>
        {secondary}
        {primary}
      </div>
    );

  let body: ReactNode;
  if (step === "done") {
    const pendingPost = result?.kind === "post" && result.pending;
    const weekly = result?.kind === "subscribe" && result.changelog === "weekly";
    body = (
      <>
        <div className={styles.done}>
          <Shape shape={["cookie12", "burst12"]} icon="check" tone="green" />
          <h2 id={headingId} tabIndex={-1}>
            {pendingPost ? "Sent to the team" : copy.doneTitle(action)}
          </h2>
        </div>
        <p className={styles.sub}>
          {k === "vote" && (
            <>
              Thanks! We’ll email <b>{email.trim()}</b> when {about("it")} is planned, being built or shipped. Your next votes count straight away.
            </>
          )}
          {k === "post" &&
            (pendingPost ? (
              <>
                Thanks! The team looks at new ideas before they go up. We’ll email <b>{email.trim()}</b> when yours is on the board.
              </>
            ) : (
              <>
                Your idea is up, with your vote. We’ll email <b>{email.trim()}</b> when it’s planned, being built or shipped.
              </>
            ))}
          {k === "subscribe" && (
            <>
              We’ll email <b>{email.trim()}</b> {weekly ? "a weekly digest of what shipped" : "when something ships"}. Every email has a one-click unsubscribe.
            </>
          )}
        </p>
        {acts(
          v.status.preferences ? (
            <Link className={buttonClass("text")} href={v.status.preferences}>
              Email settings
            </Link>
          ) : null,
          <button type="button" className={buttonClass("filled", sheet ? "lg" : "md", sheet ? styles.block : undefined)} onClick={onClose}>
            Done
          </button>,
        )}
      </>
    );
  } else if (step === "code") {
    const locked = code.status === "checking" || code.status === "expired" || code.status === "tries";
    const bad = code.status === "error" || code.status === "expired" || code.status === "tries" || code.status === "fail";
    body = (
      <>
        <h2 id={headingId} tabIndex={-1}>
          Check your email
        </h2>
        <p className={styles.sub}>
          We sent a code to <b>{email.trim()}</b>. Type it here{sheet ? ", paste it," : ""} or tap the link in the email. Then {copy.then}.
        </p>
        <CodeBoxes
          key={shake}
          digits={digits}
          onDigits={(d) => {
            setDigits(d);
            if (code.status === "error" || code.status === "fail") setCode({ status: "idle" });
          }}
          onComplete={(c) => void check(c)}
          disabled={locked}
          error={code.status === "error"}
          busy={code.status === "checking"}
        />
        {code.status === "checking" ? (
          <p className={styles.codeSup} aria-live="polite">
            <Spinner />
            Checking…
          </p>
        ) : bad ? (
          <p className={`${styles.codeSup} ${styles.supErr}`} role="alert">
            <Icon name={code.status === "expired" ? "timer_off" : "error"} />
            {code.message}
          </p>
        ) : (
          <p className={styles.codeSup}>Paste it, or type it. It fills in as you go.</p>
        )}
        <div className={styles.row}>
          <button
            type="button"
            className={buttonClass("text")}
            onClick={() => {
              setEmailErr("");
              go("email");
            }}
          >
            Change email
          </button>
          {code.status === "expired" || code.status === "tries" ? (
            <button type="button" className={buttonClass("tonal")} disabled={left > 0 || sending} onClick={() => void send(true)}>
              {sending ? <Spinner /> : <Icon name="mail" />}
              {left > 0 ? cooldownText(left) : "Email me a new code"}
            </button>
          ) : (
            <button type="button" className={buttonClass("text")} disabled={left > 0 || sending} onClick={() => void send(true)}>
              <span>{cooldownText(left)}</span>
            </button>
          )}
        </div>
      </>
    );
  } else {
    body = (
      <>
        {expired && mode === "dialog" && <Shape shape={["cookie7", "cookie9"]} icon="timer_off" tone="amber" big />}
        <h2 id={headingId} tabIndex={-1}>
          {expired ? "This link has expired" : copy.ask}
        </h2>
        <p className={styles.sub}>
          {expired ? (
            k === "vote" ? (
              <>
                Your vote{title ? (
                  <>
                    {" "}
                    for <b>{title}</b>
                  </>
                ) : null}{" "}
                is waiting. Links work for 15 minutes; get a fresh one and it counts.
              </>
            ) : (
              "You’re not subscribed yet. Links work for 15 minutes; get a fresh one and you’re in."
            )
          ) : k === "vote" ? (
            <>So we can tell you when {about("it")} ships. You only do this once.</>
          ) : (
            copy.why
          )}
        </p>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <label className={styles.tf}>
            <Icon name="mail" />
            <input
              type="email"
              name="email"
              placeholder="you@example.com"
              autoComplete="email"
              spellCheck={false}
              autoCapitalize="off"
              value={email}
              disabled={sending}
              aria-invalid={emailErr ? true : undefined}
              aria-describedby={`${headingId}-sup`}
              onChange={(e) => {
                setEmail(e.target.value);
                if (emailErr && !emailProblem(e.target.value)) setEmailErr("");
              }}
            />
            <span className={styles.tfL}>Your email</span>
          </label>
          <div className={`${styles.sup} ${emailErr ? styles.supErr : ""}`} id={`${headingId}-sup`} role={emailErr ? "alert" : undefined}>
            {emailErr || (expired ? "" : copy.help)}
          </div>
          {acts(
            <button type="button" className={buttonClass("text")} onClick={onBack ?? onClose}>
              {onBack ? (
                <>
                  <Icon name="arrow_back" />
                  Back
                </>
              ) : (
                "Not now"
              )}
            </button>,
            <button type="submit" className={buttonClass("filled", sheet ? "lg" : "md", sheet ? styles.block : undefined)} disabled={sending}>
              {sending ? <Spinner /> : <Icon name={expired ? "mail" : copy.icon} />}
              {expired ? "Send a new link" : copy.submit(action)}
            </button>,
          )}
        </form>
        {!expired && (
          <p className={styles.fine}>
            <Icon name="verified_user" />
            <span>{copy.fine}</span>
          </p>
        )}
      </>
    );
  }

  return (
    <div ref={root} className={`${styles.ask} ${sheet ? styles.sheetMode : ""} ${mode === "dialog" ? styles.dialogMode : ""}`}>
      <div key={step} className={moved ? styles.swap : undefined}>
        {body}
      </div>
    </div>
  );
}

const COPY: Record<
  "vote" | "post" | "subscribe",
  {
    ask: string;
    why: string;
    help: string;
    icon: IconName;
    submit: (a: VisitorAction) => string;
    then: string;
    doneTitle: (a: VisitorAction) => string;
    fine: string;
  }
> = {
  vote: {
    ask: "Add your email to vote",
    why: "",
    help: "Only for news about what you vote for.",
    icon: "shift",
    submit: () => "Count my vote",
    then: "your vote counts",
    doneTitle: () => "Vote counted",
    fine: "We send a code to check it’s you. No newsletter, and every email has a one-click unsubscribe.",
  },
  post: {
    ask: "Add your email to post",
    why: "So we can tell you when it’s planned, being built or shipped. You only do this once.",
    help: "Only for news about your idea.",
    icon: "send",
    submit: (a) => (a.kind === "post" && a.type === "bug" ? "Send report" : "Post it"),
    then: "it goes up",
    doneTitle: (a) => (a.kind === "post" && a.type === "bug" ? "Report sent" : "Posted!"),
    fine: "We send a code to check it’s you. No newsletter, and every email has a one-click unsubscribe.",
  },
  subscribe: {
    ask: "Get the changelog by email",
    why: "One short email when something ships. You confirm your address once.",
    help: "",
    icon: "mail",
    submit: () => "Subscribe",
    then: "you’re subscribed",
    doneTitle: () => "You’re subscribed",
    fine: "We send a code to check it’s you. Every email has a one-click unsubscribe.",
  },
};

function Shape({ shape, icon, tone, big }: { shape: Parameters<typeof ShapeIcon>[0]["shape"]; icon: IconName; tone: "green" | "amber"; big?: boolean }) {
  return (
    <span className={`${styles.shp} ${big ? styles.shpBig : ""}`} data-tone={tone} data-morph="" aria-hidden="true">
      <ShapeIcon shape={shape} />
      <Icon name={icon} fill />
    </span>
  );
}

export function Spinner() {
  return (
    <svg className={styles.spin} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
    </svg>
  );
}

/** The ask's close button, for the popover and dialogs. */
export function AskClose({ onClose }: { onClose: () => void }) {
  return (
    <button type="button" className={iconButtonClass(styles.close)} aria-label="Close" onClick={onClose}>
      <Icon name="close" />
    </button>
  );
}
