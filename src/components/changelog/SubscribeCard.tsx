"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { requestCode, subscribe } from "@/lib/visitor-actions";
import { Button, buttonClass } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { Deco } from "../ui/Shapes";
import { useSnackbar } from "../ui/Snackbar";
import { TextField } from "../ui/TextField";
import { Spinner } from "../visitor/AskFlow";
import { emailProblem } from "../visitor/model";
import { useVisitor } from "../visitor/VisitorProvider";
import styles from "./Changelog.module.css";

/**
 * "Never miss a release": email signup and the RSS feed.
 *
 * Someone confirmed in this browser subscribes with one tap. Anyone else types their address, gets a code, and types
 * it in the email ask (bottom sheet on phones, popover on desktop) that opens under the card. Once subscribed, the
 * card keeps its shape (nothing moves when the visitor's state arrives): the field shows the address, with
 * "Not you?" in it, and the button leads to their email settings.
 */
export function SubscribeCard() {
  const v = useVisitor();
  const snack = useSnackbar();
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLDivElement>(null); // the ask points at the field (the button turns into a link)
  const known = v.status.email;
  const email = typed ?? known ?? "";
  const subscribed = v.status.subscribed && !!known;

  async function go(form: HTMLFormElement) {
    const problem = emailProblem(email);
    if (problem) {
      setError(problem);
      (form.elements.namedItem("email") as HTMLInputElement | null)?.focus();
      return;
    }
    const address = email.trim();
    setBusy(true);
    try {
      // Confirmed here already, with this address: one tap.
      if (known && known.toLowerCase() === address.toLowerCase()) {
        const r = await subscribe();
        if (r.ok && "changelog" in r) {
          v.setSubscribed();
          setTyped(null);
          snack.show({ message: r.changelog === "weekly" ? "You’re subscribed. The weekly digest is on its way." : "You’re subscribed. One short email when something ships." });
          return;
        }
        if (!r.ok && !("needEmail" in r && r.needEmail)) return setError(r.error);
      }
      const r = await requestCode(address, { kind: "subscribe" });
      if (!r.ok) return setError(r.error);
      v.noteSent(address);
      v.openAsk({ action: { kind: "subscribe" }, subject: { title: "", kind: "subscribe", tone: "amber" }, anchor: field.current, step: "code", email: address });
    } catch {
      setError("Couldn’t reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.subscribe} data-tone="amber" data-morph="" data-ask-row="">
      <Deco shape={["clover4", "cookie4"]} className={styles.subDeco} />
      <h2>Never miss a release</h2>
      <p>One short email when something ships. No spam, promise.</p>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!subscribed) void go(e.currentTarget);
        }}
      >
        <div className={styles.subField} ref={field}>
          <TextField
            onFill
            name="email"
            type="email"
            label={subscribed ? "Subscribed as" : "Email address"}
            placeholder="you@agency.com"
            autoComplete="email"
            value={email}
            readOnly={subscribed}
            aria-invalid={error ? true : undefined}
            aria-describedby="sub-msg"
            onChange={(e) => {
              setTyped(e.target.value);
              setError("");
            }}
          />
          {subscribed && (
            <button type="button" className={styles.notYou} onClick={() => void v.forget()}>
              Not you?
            </button>
          )}
        </div>
        <span className={styles.subMsg} id="sub-msg" aria-live="polite">
          {error}
        </span>
        {subscribed && v.status.preferences ? (
          <Link className={buttonClass("strong")} href={v.status.preferences}>
            <Icon name="settings" />
            Email settings
          </Link>
        ) : (
          <Button type="submit" variant="strong" disabled={busy}>
            {busy ? <Spinner /> : <Icon name="mail" />}
            Subscribe
          </Button>
        )}
      </form>
      <a className={styles.rss} href="/changelog.rss" type="application/rss+xml">
        <Icon name="rss_feed" />
        Or grab the RSS feed
      </a>
    </div>
  );
}
