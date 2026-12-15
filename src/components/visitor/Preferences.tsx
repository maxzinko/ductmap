"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { ShapeName } from "@/lib/shapes";
import type { Tone } from "@/lib/view";
import { publicName } from "@/lib/format";
import { deleteMyData, unsubscribeFromAll, updateName, updatePreferences } from "@/lib/visitor-actions";
import { Button, buttonClass } from "../ui/Button";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { Icon, type IconName } from "../ui/Icon";
import { Segmented } from "../ui/Segmented";
import { Deco, ShapeIcon } from "../ui/Shapes";
import { useSnackbar } from "../ui/Snackbar";
import { Switch } from "../ui/Switch";
import { TextField } from "../ui/TextField";
import styles from "./Pages.module.css";

type Changelog = "every" | "weekly" | "never";
export type Prefs = { updates: boolean; changelog: Changelog };

const FAILED = { ok: false as const, error: "Couldn’t reach the server. Check your connection and try again." };

/**
 * Email preferences, from the link in any email (prototype 38 #preferences): no sign-in, the link's token says who.
 * Updates on their requests and votes, the changelog (every post, weekly, never), unsubscribe from everything, and
 * delete my data. Changes save as you go, each with Undo.
 */
export function Preferences({
  token,
  email,
  name,
  boardName,
  host,
  initial,
  data,
}: {
  token: string;
  email: string;
  name: string | null;
  boardName: string;
  host: string;
  initial: Prefs;
  data: { votes: string[]; posted: string[] };
}) {
  const snack = useSnackbar();
  const [prefs, setPrefs] = useState(initial);
  const [deleting, setDeleting] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  async function save(next: Prefs, said: string, before: Prefs) {
    setPrefs(next);
    const r = await updatePreferences(token, next).catch(() => FAILED);
    if (!r.ok) {
      setPrefs(before);
      snack.show({ message: r.error });
      return;
    }
    snack.show({ message: `Saved. ${said}`, action: { label: "Undo", onClick: () => void save(before, "Back as it was.", next) } });
  }

  if (deleted) {
    return (
      <Card tone="violet" deco={["cookie9", "flower"]} shape={["cookie7", "circle"]} icon="delete" shapeTone="gray" title="Your data is deleted">
        <p className={styles.lede}>
          We removed <b>{email}</b>
          {data.votes.length ? `, your ${count(data.votes.length, "vote")}` : ""}
          {data.posted.length ? ` and your name on ${data.posted.length === 1 ? "the request" : "the requests"} you posted. ${data.posted.length === 1 ? "It stays" : "They stay"} on the board, posted by “Someone”` : ""}. You won’t get any more emails from us.
        </p>
        <div className={styles.acts}>
          <Link className={buttonClass("filled")} href="/">
            Back to {boardName}’s roadmap
          </Link>
        </div>
      </Card>
    );
  }

  const HINT: Record<Changelog, string> = {
    every: `One email each time ${boardName} posts an update.`,
    weekly: "One email a week with that week’s posts. Nothing if there were none.",
    never: `No changelog emails. You can still read it at ${host}.`,
  };
  const SAID: Record<Changelog, string> = {
    every: "You’ll get every changelog post.",
    weekly: "You’ll get the weekly digest.",
    never: "No more changelog emails.",
  };

  return (
    <div className={styles.narrow}>
      <section className={styles.hero} data-tone="violet" data-morph="">
        <Deco shape={["cookie9", "flower"]} className={styles.deco} />
        <h1 ref={heading} tabIndex={-1}>
          Your emails from {boardName}
        </h1>
        <p>
          For <b>{email}</b>. You came from a link in one of our emails, so there’s nothing to sign in to. Changes save as you go.
        </p>
      </section>

      <section className={styles.grp} aria-labelledby="g1">
        <div className={styles.grpH}>
          <h2 id="g1">What you get</h2>
        </div>
        <div className={styles.rows}>
          <div className={styles.r}>
            <div className={styles.line}>
              <div>
                <b id="l-upd">Updates on your requests and votes</b>
                <small>When an idea you posted or voted for is planned, being built or shipped.</small>
              </div>
              <Switch
                checked={prefs.updates}
                aria-labelledby="l-upd"
                onChange={() =>
                  void save(
                    { ...prefs, updates: !prefs.updates },
                    !prefs.updates ? "You’ll hear when your ideas move." : "No more updates on your requests and votes.",
                    prefs,
                  )
                }
              />
            </div>
          </div>
          <div className={styles.r}>
            <div className={styles.line}>
              <div>
                <b id="l-cl">Changelog posts</b>
                <small>What’s new at {boardName}, in your inbox.</small>
              </div>
            </div>
            <Segmented
              label="Changelog posts"
              className={styles.seg}
              options={[
                { value: "every", label: "Every post" },
                { value: "weekly", label: "Weekly digest" },
                { value: "never", label: "Never" },
              ]}
              value={prefs.changelog}
              onChange={(c) => c !== prefs.changelog && void save({ ...prefs, changelog: c }, SAID[c], prefs)}
            />
            <p className={styles.hint} aria-live="polite">
              {HINT[prefs.changelog]}
            </p>
          </div>
        </div>
      </section>

      <section className={styles.grp} aria-labelledby="g2">
        <div className={styles.grpH}>
          <h2 id="g2">What we have</h2>
        </div>
        <div className={styles.rows}>
          <NameRow token={token} initial={name} />
          <Have tone="violet" icon="shift" title="Your votes" list={data.votes} none="No votes yet." />
          <Have
            tone="amber"
            icon="lightbulb"
            title={data.posted.length === 1 ? "A request you posted" : "Requests you posted"}
            list={data.posted}
            none="Nothing posted yet."
          />
        </div>
      </section>

      <section className={styles.grp} aria-labelledby="g3">
        <div className={styles.grpH}>
          <h2 id="g3">Leave</h2>
        </div>
        <div className={styles.rows}>
          <div className={styles.r}>
            <div className={styles.line}>
              <div>
                <b>Unsubscribe from all</b>
                <small>No more emails of any kind. Your votes still count.</small>
              </div>
              <Link className={buttonClass("outlined")} href={`/v/unsubscribed?t=${encodeURIComponent(token)}`}>
                Unsubscribe
              </Link>
            </div>
          </div>
          <div className={styles.r}>
            <div className={styles.line}>
              <div>
                <b>Delete my data</b>
                <small>Your email, your votes and your name on requests. For good.</small>
              </div>
              <button type="button" className={`${styles.dangerText} sl`} onClick={() => setDeleting(true)}>
                <Icon name="delete" />
                Delete my data
              </button>
            </div>
          </div>
        </div>
      </section>

      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        destructive
        title="Delete your data?"
        body="This can’t be undone. Here’s what goes:"
        details={
          <ul className={styles.list}>
            <li>
              <Icon name="mail" />
              Your email, {email}
            </li>
            <li>
              <Icon name="shift" />
              {data.votes.length ? `Your ${count(data.votes.length, "vote")}` : "Your votes (none yet)"}
            </li>
            {data.posted.length > 0 && (
              <li>
                <Icon name="lightbulb" />
                Your name on {count(data.posted.length, "request")}. {data.posted.length === 1 ? "The request stays" : "They stay"}, posted by “Someone”.
              </li>
            )}
          </ul>
        }
        confirmLabel="Delete my data"
        confirmIcon="delete"
        onConfirm={async () => {
          const r = await deleteMyData(token).catch(() => FAILED);
          if (!r.ok) return snack.show({ message: r.error });
          setDeleting(false);
          setDeleted(true);
        }}
      />
    </div>
  );
}

/** Their name, as their requests show it ("Maksym Z."): set, changed or cleared here. */
function NameRow({ token, initial }: { token: string; initial: string | null }) {
  const snack = useSnackbar();
  const [saved, setSaved] = useState(initial ?? "");
  const [value, setValue] = useState(initial ?? "");
  const [busy, setBusy] = useState(false);
  const hintId = useId();
  const shown = publicName(value);
  const dirty = value.trim() !== saved;

  async function save() {
    if (!dirty || busy) return;
    setBusy(true);
    const r = await updateName(token, value).catch(() => FAILED);
    setBusy(false);
    if (!r.ok) return snack.show({ message: r.error });
    const next = "name" in r ? (r.name ?? "") : "";
    setSaved(next);
    setValue(next);
    snack.show({ message: `Saved. Your requests show “${publicName(next) ?? "Someone"}”.` });
  }

  return (
    <div className={styles.r}>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {/* The button sits beside the field, centred on it; the hint runs underneath both. */}
        <div className={styles.nameRow}>
          <TextField
            className={styles.nameField}
            label="Your name"
            maxLength={60}
            autoComplete="name"
            aria-describedby={hintId}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <Button type="submit" disabled={!dirty || busy}>
            Save
          </Button>
        </div>
        <small id={hintId} className={styles.hint}>
          {shown ? `Your requests show “${shown}”: first name and initial.` : "Your requests show “Someone”."}
        </small>
      </form>
    </div>
  );
}

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

function Have({ tone, icon, title, list, none }: { tone: Tone; icon: IconName; title: string; list: string[]; none: string }) {
  return (
    <div className={styles.r}>
      <div className={styles.have} data-tone={tone}>
        <span className={styles.ic}>
          <Icon name={icon} fill />
        </span>
        <span>
          <b>{title}</b>
          <small>{list.length ? (list.length > 6 ? `${list.slice(0, 5).join(", ")} and ${list.length - 5} more` : list.join(", ")) : none}</small>
        </span>
      </div>
    </div>
  );
}

/** One card in the middle of the page, for the after-states. */
export function Card({
  tone,
  deco,
  shape,
  icon,
  shapeTone,
  title,
  children,
}: {
  tone: Tone;
  deco: [ShapeName, ShapeName];
  shape: [ShapeName, ShapeName];
  icon: IconName;
  shapeTone: Tone;
  title: string;
  children: ReactNode;
}) {
  const h = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    h.current?.focus({ preventScroll: true });
  }, [title]);
  return (
    <section className={styles.card} data-tone={tone} data-morph="">
      <Deco shape={deco} className={styles.deco} />
      <span className={styles.shp} data-tone={shapeTone} data-morph="" aria-hidden="true">
        <ShapeIcon shape={shape} />
        <Icon name={icon} fill />
      </span>
      <h1 ref={h} tabIndex={-1}>
        {title}
      </h1>
      {children}
    </section>
  );
}

/**
 * One-click unsubscribe from a link in an email (prototype 38 #unsubscribed). It unsubscribes once the page has
 * loaded in a browser (mail scanners that open links don't run it), and Undo puts back what they had.
 */
export function Unsubscribed({ token, email, boardName, fallback }: { token: string; email: string; boardName: string; fallback: Prefs }) {
  const snack = useSnackbar();
  const [state, setState] = useState<"working" | "done" | "undone" | "failed">("working");
  const [before, setBefore] = useState<Prefs | null>(null);
  const [busy, setBusy] = useState(false);
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    void unsubscribeFromAll(token)
      .catch(() => FAILED)
      .then((r) => {
        if (!r.ok || !("before" in r)) return setState("failed");
        const b = r.before;
        // Nothing to put back (they had everything off already): Undo turns on the usual.
        setBefore(b.unsubscribed || (!b.updates && b.changelog === "never") ? fallback : { updates: b.updates, changelog: b.changelog });
        setState("done");
      });
  }, [token, fallback]);

  async function undo() {
    if (!before) return;
    setBusy(true);
    const r = await updatePreferences(token, before).catch(() => FAILED);
    setBusy(false);
    if (!r.ok) return snack.show({ message: r.error });
    setState("undone");
  }

  const prefs = `/v/preferences?t=${encodeURIComponent(token)}`;
  if (state === "undone" && before) {
    const what = `${before.updates ? "updates on your requests and votes" : "no request updates"} and ${{ every: "every changelog post", weekly: "the weekly digest", never: "no changelog emails" }[before.changelog]}`;
    return (
      <Card tone="green" deco={["cookie12", "burst12"]} shape={["cookie12", "burst12"]} icon="mark_email_read" shapeTone="green" title="You’re back on the list">
        <p className={styles.lede}>
          Nothing changed. <b>{email}</b> gets {what}, same as before.
        </p>
        <div className={styles.acts}>
          <Link className={buttonClass("filled")} href="/">
            Back to {boardName}’s roadmap
          </Link>
          <Link className={buttonClass("text")} href={prefs}>
            Choose what you get
          </Link>
        </div>
      </Card>
    );
  }
  if (state === "failed") {
    return (
      <Card tone="amber" deco={["cookie7", "cookie9"]} shape={["cookie7", "cookie9"]} icon="error" shapeTone="amber" title="That didn’t go through">
        <p className={styles.lede}>We couldn’t unsubscribe {email} just now. Try the link again in a moment, or choose what you get instead.</p>
        <div className={styles.acts}>
          <Link className={buttonClass("filled")} href={prefs}>
            Choose what you get
          </Link>
        </div>
      </Card>
    );
  }
  return (
    <Card tone="violet" deco={["cookie9", "flower"]} shape={["cookie9", "flower"]} icon="unsubscribe" shapeTone="violet" title="You’re unsubscribed">
      <p className={styles.lede}>
        <b>{email}</b> won’t get any more emails from {boardName}’s product map. One click, no questions.
      </p>
      <div className={styles.acts}>
        <Button variant="filled" disabled={state !== "done" || busy} onClick={() => void undo()}>
          <Icon name="undo" />
          Undo
        </Button>
        <Link className={buttonClass("text")} href={prefs}>
          Choose what you get instead
        </Link>
      </div>
      <p className={styles.kept}>
        <Icon name="info" />
        <span>Your votes still count. You just won’t hear when those ideas ship.</span>
      </p>
    </Card>
  );
}
