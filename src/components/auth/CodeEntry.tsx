"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ClipboardEvent, type KeyboardEvent, type ReactNode } from "react";
import { resend, verifyCode } from "@/app/sign-in/actions";
import { buttonClass } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { nextQuery } from "@/lib/safe-next";
import { ShapeBadge } from "./ShapeBadge";
import { useSnackbar } from "./Snackbar";
import { Spinner } from "./Spinner";
import { cooldownText, useCooldown } from "./useCooldown";
import s from "./Auth.module.css";

type Status = "idle" | "checking" | "error" | "expired" | "too-many" | "ok";

const EMPTY = ["", "", "", "", "", ""];

/**
 * The 6-digit code from the sign-in email. Paste it anywhere on the page or type it: each box moves on as it fills,
 * Backspace and the arrow keys move back and forth, and the last digit sends it.
 *
 * `inline` keeps it on the page that asked (the account step of /start): its own heading, Back calls back, and a
 * right code hands `next` to `onSignedIn` instead of navigating there.
 */
export function CodeEntry({
  email,
  minutes,
  wait,
  next,
  inline,
}: {
  email: string;
  minutes: number;
  wait: number;
  next: string;
  inline?: { head: ReactNode; onBack: () => void; onRestart: () => void; onSignedIn: (next: string) => void };
}) {
  const router = useRouter();
  const [digits, setDigits] = useState(EMPTY);
  const [status, setStatus] = useState<Status>("idle");
  const [shake, setShake] = useState(0);
  const [, startCheck] = useTransition();
  const [sending, startSend] = useTransition();
  const { left, start } = useCooldown(wait);
  const snack = useSnackbar();
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const newCode = useRef<HTMLButtonElement>(null);
  const q = nextQuery(next);
  const locked = status === "checking" || status === "expired" || status === "too-many" || status === "ok";

  const focus = (i: number) => boxes.current[Math.max(0, Math.min(5, i))]?.focus();

  useEffect(() => {
    focus(0);
  }, []);

  function submit(code: string) {
    setStatus("checking");
    startCheck(async () => {
      const r = await verifyCode(code, next);
      if (r.ok) {
        setStatus("ok");
        if (inline) return inline.onSignedIn(r.next);
        router.replace(r.next);
        router.refresh();
        return;
      }
      if (r.reason === "restart") return inline ? inline.onRestart() : router.push(`/sign-in${q}`);
      setStatus(r.reason === "invalid" ? "error" : r.reason);
      if (r.reason === "invalid") {
        setShake((n) => n + 1);
        requestAnimationFrame(() => focus(0));
      } else requestAnimationFrame(() => newCode.current?.focus());
    });
  }

  /**
   * Put digits in from box `from` on and move the cursor after them. Filling the last box sends the code (so typing
   * over a wrong code from the start doesn't resend it after one digit).
   */
  function fill(from: number, typed: string) {
    const next = [...digits];
    let i = from;
    for (const d of typed) {
      if (i > 5) break;
      next[i++] = d;
    }
    setDigits(next);
    if (status === "error") setStatus("idle");
    focus(i);
    const code = next.join("");
    if (i === 6 && /^\d{6}$/.test(code)) submit(code);
  }

  function onChange(i: number, raw: string) {
    let d = raw.replace(/\D/g, "");
    const old = digits[i];
    if (!d) {
      const nextDigits = [...digits];
      nextDigits[i] = "";
      setDigits(nextDigits);
      return;
    }
    // typed over a filled box (keyboards that send no key events): keep the new digit
    if (old && d.length === 2) d = d.startsWith(old) ? d.slice(1) : d[0];
    fill(d.length >= 6 ? 0 : i, d.length >= 6 ? d.slice(0, 6) : d);
  }

  function onKeyDown(i: number, e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Backspace" && !digits[i] && i > 0) {
      e.preventDefault();
      const nextDigits = [...digits];
      nextDigits[i - 1] = "";
      setDigits(nextDigits);
      focus(i - 1);
    } else if (e.key === "ArrowLeft" && i > 0) {
      e.preventDefault();
      focus(i - 1);
    } else if (e.key === "ArrowRight" && i < 5) {
      e.preventDefault();
      focus(i + 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const code = digits.join("");
      if (/^\d{6}$/.test(code)) submit(code);
    } else if (/^\d$/.test(e.key) && digits[i] && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      fill(i, e.key);
    }
  }

  function onPaste(i: number, e: ClipboardEvent<HTMLInputElement>) {
    e.preventDefault();
    const d = e.clipboardData.getData("text").replace(/\D/g, "");
    if (!d) return;
    if (d.length >= 6) fill(0, d.slice(0, 6));
    else fill(i, d);
  }

  // Paste anywhere on the page, not only into a box.
  useEffect(() => {
    function onDocPaste(e: globalThis.ClipboardEvent) {
      const t = e.target as HTMLElement | null;
      if (locked || (t && (t.closest("input, textarea, [contenteditable]") || t.isContentEditable))) return;
      const d = (e.clipboardData?.getData("text") ?? "").replace(/\D/g, "");
      if (d.length < 6) return;
      e.preventDefault();
      fill(0, d.slice(0, 6));
    }
    document.addEventListener("paste", onDocPaste);
    return () => document.removeEventListener("paste", onDocPaste);
  });

  function again(fresh: boolean) {
    startSend(async () => {
      const r = await resend(next);
      if (r.ok) {
        start(30);
        snack.show(`Sent a new code to ${email}.`);
        if (fresh) {
          setDigits(EMPTY);
          setStatus("idle");
          requestAnimationFrame(() => focus(0));
        }
      } else if ("wait" in r) {
        start(r.wait);
        snack.show(r.wait >= 120 ? `That’s a lot of codes. You can ask for another in ${Math.round(r.wait / 60)} minutes.` : `You can ask for another code in ${r.wait} seconds.`);
      } else if (inline) inline.onRestart();
      else router.push(`/sign-in${q}`);
    });
  }

  if (status === "ok") {
    return (
      <>
        <div className={s.art}>
          <ShapeBadge shape={["cookie12", "burst12"]} icon="check" tone="green" />
        </div>
        <h1 className={s.h1} tabIndex={-1}>
          You’re in
        </h1>
        <p className={s.lede} role="status">
          Signed in as <b>{email}</b>.
        </p>
        <div className={s.body}>
          <Link className={buttonClass("filled", "lg", s.block)} href={next}>
            Continue
            <Icon name="arrow_forward" />
          </Link>
        </div>
      </>
    );
  }

  const groupClass = [s.code, status === "error" && s.err, status === "checking" && s.busy].filter(Boolean).join(" ");

  return (
    <>
      {inline?.head ?? (
        <>
          <h1 className={s.h1} tabIndex={-1}>
            Enter your code
          </h1>
          <p className={s.lede}>
            It’s the 6 digits in the email we sent to <b>{email}</b>, under the button.
          </p>
        </>
      )}
      <div className={s.body}>
        <div key={shake} className={groupClass} role="group" aria-label="6-digit code">
          {digits.map((d, i) => (
            <input
              key={i}
              ref={(el) => {
                boxes.current[i] = el;
              }}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              placeholder=" "
              aria-label={`Digit ${i + 1} of 6`}
              autoComplete={i === 0 ? "one-time-code" : "off"}
              value={d}
              disabled={locked}
              onChange={(e) => onChange(i, e.target.value)}
              onKeyDown={(e) => onKeyDown(i, e)}
              onPaste={(e) => onPaste(i, e)}
              onFocus={(e) => {
                const el = e.currentTarget;
                setTimeout(() => el.select(), 0);
              }}
            />
          ))}
        </div>
        {status === "checking" ? (
          <p className={s.codeSup} aria-live="polite">
            <Spinner />
            Checking…
          </p>
        ) : status === "error" ? (
          <p className={`${s.codeSup} ${s.supErr}`} role="alert">
            <Icon name="error" />
            That code doesn’t match. Check the newest email and try again.
          </p>
        ) : status === "expired" ? (
          <p className={`${s.codeSup} ${s.supErr}`} role="alert">
            <Icon name="timer_off" />
            This code has expired. Codes work for {minutes} minutes.
          </p>
        ) : status === "too-many" ? (
          <p className={`${s.codeSup} ${s.supErr}`} role="alert">
            <Icon name="error" />
            Too many tries with that code. Get a new one.
          </p>
        ) : (
          <p className={s.codeSup}>Paste it, or type it. It fills in as you go.</p>
        )}
        {status === "expired" || status === "too-many" ? (
          <div className={s.row}>
            <button ref={newCode} type="button" className={buttonClass("filled", "lg", s.block)} disabled={sending} onClick={() => again(true)}>
              {sending ? <Spinner /> : <Icon name="mail" />}
              Email me a new code
            </button>
          </div>
        ) : (
          <div className={s.resend}>
            {inline ? (
              <button type="button" className={buttonClass("text")} onClick={inline.onBack}>
                <Icon name="arrow_back" />
                Back
              </button>
            ) : (
              <Link className={buttonClass("text")} href={`/sign-in/check-email${q}`}>
                <Icon name="arrow_back" />
                Back
              </Link>
            )}
            <button type="button" className={buttonClass("text")} disabled={left > 0 || sending} onClick={() => again(false)}>
              <Icon name="refresh" />
              <span>{cooldownText(left)}</span>
            </button>
          </div>
        )}
      </div>
      {snack.node}
    </>
  );
}
