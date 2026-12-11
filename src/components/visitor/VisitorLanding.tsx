"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import type { VisitorAction } from "@/db/schema";
import { useSuggest } from "../board/Submit";
import { useDetail } from "../detail/DetailProvider";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { flashWhenReady } from "../ui/flash";
import { Icon } from "../ui/Icon";
import { ShapeIcon } from "../ui/Shapes";
import { useSnackbar } from "../ui/Snackbar";
import { AskClose, AskFlow } from "./AskFlow";
import { landingNote, withoutLanding, type LandingNote } from "./model";
import { useVisitor } from "./VisitorProvider";
import styles from "./Visitor.module.css";

type Expired = Extract<LandingNote, { kind: "expired" }>;

/**
 * Where the link in a confirmation email lands (src/app/v/confirm/route.ts): `?confirmed=vote|post|subscribe` says
 * what just counted (a snackbar, and the idea flashes), `?link=expired` opens prototype 38's #expired-link/vote with a
 * fresh code and link for the same thing. The URL is cleaned straight away. Mounted inside each board page.
 */
export function VisitorLanding() {
  const { data } = useDetail();
  const v = useVisitor();
  const snack = useSnackbar();
  const router = useRouter();
  const suggest = useSuggest();
  const [expired, setExpired] = useState<Expired | null>(null);
  const [open, setOpen] = useState(false);
  const titleId = useId();

  useEffect(() => {
    const note = landingNote(window.location.search);
    if (!note) return;
    window.history.replaceState(null, "", withoutLanding(window.location.href));
    let refresh: ReturnType<typeof setTimeout> | undefined;
    if (note.kind === "expired") {
      requestAnimationFrame(() => {
        setExpired(note);
        setOpen(true);
      });
      return;
    }
    // The page was served from the cache as the vote went in; fetch it again once the fresh one is ready.
    if (note.what === "vote" || note.what === "post") refresh = setTimeout(() => router.refresh(), 1500);
    if (note.what === "vote") {
      snack.show({ message: "Vote counted. We’ll let you know when it moves." });
      if (note.target) flashWhenReady(`${note.target.kind === "item" ? "item" : "req"}-${note.target.id}`);
    } else if (note.what === "post") {
      void v.ready().then((s) => {
        const waiting = !!note.request && s.waiting.some((w) => w.id === note.request);
        snack.show({
          message: waiting ? "Thanks! The team looks at new ideas first. It shows here for you until they approve it." : "Posted! Your idea is live, with your vote.",
        });
        if (note.request) flashWhenReady(`req-${note.request}`, { timeout: 5000 });
      });
    } else if (note.what === "subscribe") {
      snack.show({ message: note.weekly ? "You’re subscribed. The weekly digest is on its way." : "You’re subscribed. One short email when something ships." });
    } else snack.show({ message: "Thanks, your email is confirmed." });
    return () => clearTimeout(refresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on landing
  }, []);

  if (!expired) return null;
  const close = () => setOpen(false);
  const action: VisitorAction | null =
    expired.for === "vote" ? { kind: "vote", target: expired.target.kind, id: expired.target.id } : expired.for === "subscribe" ? { kind: "subscribe" } : null;
  const title = expired.for === "vote" ? (expired.target.kind === "item" ? data.items[expired.target.id]?.title : data.requests[expired.target.id]?.title) : undefined;

  return (
    <Dialog open={open} onClose={close} onClosed={() => setExpired(null)} labelledBy={titleId} className={styles.expired}>
      <AskClose onClose={close} />
      {action ? (
        <AskFlow action={action} title={title} mode="dialog" start={{ step: "email", email: v.status.email ?? "" }} headingId={titleId} expired onClose={close} />
      ) : (
        <div className={`${styles.ask} ${styles.dialogMode}`}>
          <span className={`${styles.shp} ${styles.shpBig}`} data-tone="amber" data-morph="" aria-hidden="true">
            <ShapeIcon shape={["cookie7", "cookie9"]} />
            <Icon name="timer_off" fill />
          </span>
          <h2 id={titleId} tabIndex={-1}>
            This link has expired
          </h2>
          <p className={styles.sub}>
            {expired.for === "post"
              ? "Links work once, for 15 minutes, so your idea isn’t up yet. Post it again; this time you can type the code from the email, too."
              : "Links work once, for 15 minutes. This one’s past it. Do it again and we’ll send a fresh one."}
          </p>
          <div className={styles.acts} style={{ marginTop: 20 }}>
            <Button variant="text" onClick={close}>
              Not now
            </Button>
            {expired.for === "post" && data.sections.requests && (
              <Button
                variant="filled"
                onClick={() => {
                  close();
                  suggest();
                }}
              >
                <Icon name="add" />
                Suggest it again
              </Button>
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}
