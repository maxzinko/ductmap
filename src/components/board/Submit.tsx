"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useId, useState, type ReactNode } from "react";
import { nameProblem, publicName } from "@/lib/format";
import { postRequest, similar, type SimilarMatch } from "@/lib/visitor-actions";
import { Button, iconButtonClass } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { flashWhenReady } from "../ui/flash";
import { Icon } from "../ui/Icon";
import { ShapeIcon } from "../ui/Shapes";
import { useSnackbar } from "../ui/Snackbar";
import { StatusGlyph } from "../ui/StatusGlyph";
import { TextArea, TextField } from "../ui/TextField";
import { Vote } from "../ui/Vote";
import { AskFlow, Spinner } from "../visitor/AskFlow";
import { useVisitor } from "../visitor/VisitorProvider";
import styles from "./Submit.module.css";

type Draft = { step: 1 | 2 | 3; type: "feature" | "bug"; title: string; details: string; name: string };

const SubmitContext = createContext<(prefill?: string) => void>(() => {});

/** Opens the "Suggest a feature" dialog from anywhere on the board page. */
export const useSuggest = () => useContext(SubmitContext);

/**
 * Owns the suggest dialog: first pick a feature request or a bug report, then write it. While the title is being
 * typed, similar ideas show under it with their vote buttons, so people vote instead of posting twice (unless the
 * owner turned that off). Posting needs a confirmed email: someone new gets the email ask as the dialog's last step
 * (email, then the code). A request on a board that approves new ones first shows to its author only, as waiting.
 */
export function SubmitProvider({
  boardName,
  suggestDuplicates,
  showVotes,
  children,
}: {
  boardName: string;
  suggestDuplicates: boolean;
  showVotes: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const suggest = useCallback((prefill?: string) => {
    setDraft({ step: prefill ? 2 : 1, type: "feature", title: prefill ?? "", details: "", name: "" });
    setOpen(true);
  }, []);
  const close = useCallback(() => setOpen(false), []);
  const closed = useCallback(() => setDraft(null), []);
  const titleId = useId();

  return (
    <SubmitContext.Provider value={suggest}>
      {children}
      <Dialog open={open} onClose={close} onClosed={closed} labelledBy={titleId}>
        {draft && (
          <SubmitBody
            key={draft.step}
            draft={draft}
            setDraft={setDraft}
            close={close}
            titleId={titleId}
            boardName={boardName}
            suggestDuplicates={suggestDuplicates}
            showVotes={showVotes}
          />
        )}
      </Dialog>
    </SubmitContext.Provider>
  );
}

function SubmitBody({
  draft,
  setDraft,
  close,
  titleId,
  boardName,
  suggestDuplicates,
  showVotes,
}: {
  draft: Draft;
  setDraft: (d: Draft) => void;
  close: () => void;
  titleId: string;
  boardName: string;
  suggestDuplicates: boolean;
  showVotes: boolean;
}) {
  const v = useVisitor();
  const snack = useSnackbar();
  const router = useRouter();
  const pathname = usePathname();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [posted, setPosted] = useState<{ id: string; pending: boolean } | null>(null);
  const bug = draft.type === "bug";

  const closeBtn = (
    <button type="button" className={iconButtonClass(styles.close)} aria-label="Close" onClick={close}>
      <Icon name="close" />
    </button>
  );

  /** It's posted: show it in the list (the cached page catches up later), take the visitor there and say so. */
  function landed(id: string, pending: boolean, quiet = false) {
    v.addPosted({ id, type: draft.type, title: draft.title.trim(), description: draft.details.trim(), created: new Date().toISOString(), pending });
    close();
    if (pathname !== "/requests") router.push("/requests");
    flashWhenReady(`req-${id}`, { scroll: true, timeout: 5000 });
    if (quiet) return;
    snack.show({
      message: pending
        ? "Thanks! The team looks at new ideas first. It shows here for you until they approve it."
        : bug
          ? "Thanks! Bug report sent, and upvoted."
          : "Posted! Your idea is live, with your vote.",
    });
  }

  if (draft.step === 1) {
    return (
      <>
        {closeBtn}
        <div className={styles.head}>
          <h2 id={titleId}>What’s on your mind?</h2>
          <p className={styles.sub}>Pick one. It takes about a minute.</p>
        </div>
        <div className={styles.body}>
          <div className={styles.choices}>
            {(["feature", "bug"] as const).map((type) => (
              <button
                key={type}
                type="button"
                className={`${styles.choice} sl`}
                data-tone={type === "bug" ? "pink" : "violet"}
                data-morph=""
                onClick={() => setDraft({ ...draft, type, step: 2 })}
              >
                <span className={styles.ic}>
                  <ShapeIcon shape={type === "bug" ? ["clover4", "cookie4"] : ["cookie9", "flower"]} />
                  <Icon name={type === "bug" ? "bug_report" : "lightbulb"} fill />
                </span>
                <span className={styles.go} aria-hidden="true">
                  <Icon name="arrow_forward" />
                </span>
                <span className={styles.txt}>
                  <b>{type === "bug" ? "Bug report" : "Feature request"}</b>
                  <small>{type === "bug" ? "Something isn’t working right" : `An idea that would make ${boardName} better`}</small>
                </span>
              </button>
            ))}
          </div>
        </div>
      </>
    );
  }

  if (draft.step === 3) {
    // Someone new: their email, then the code. The request goes up once it's confirmed.
    return (
      <>
        {closeBtn}
        <AskFlow
          action={{ kind: "post", type: draft.type, title: draft.title.trim(), details: draft.details.trim(), name: draft.name.trim() || undefined }}
          mode="dialog"
          start={{ step: "email", email: "" }}
          headingId={titleId}
          onBack={() => setDraft({ ...draft, step: 2 })}
          onDone={(r) => {
            if (r.kind !== "post") return;
            setPosted({ id: r.requestId, pending: r.pending });
            v.addPosted({ id: r.requestId, type: draft.type, title: draft.title.trim(), description: draft.details.trim(), created: new Date().toISOString(), pending: r.pending });
          }}
          onClose={() => (posted ? landed(posted.id, posted.pending, true) : close())}
        />
      </>
    );
  }

  const ready = draft.title.trim().length >= 4;
  const shownAs = publicName(draft.name);
  async function post() {
    if (!ready || busy) return;
    setError("");
    // Before the email step, which would otherwise be where a bad name is turned down.
    // Only when the field shows: a visitor whose name loaded meanwhile keeps theirs.
    const name = v.status.name ? undefined : draft.name.trim() || undefined;
    const problem = name ? nameProblem(name) : null;
    if (problem) return setError(problem);
    const s = v.status;
    if (s.loaded && !s.email) return setDraft({ ...draft, name: name ?? "", step: 3 });
    setBusy(true);
    const r = await postRequest({ type: draft.type, title: draft.title.trim(), details: draft.details.trim(), name }).catch(() => ({
      ok: false as const,
      error: "Couldn’t reach the server. Check your connection and try again.",
    }));
    setBusy(false);
    if (r.ok && "requestId" in r) {
      void v.refresh();
      return landed(r.requestId, r.pending);
    }
    if (!r.ok && "needEmail" in r && r.needEmail) return setDraft({ ...draft, name: name ?? "", step: 3 });
    if (!r.ok) setError(r.error);
  }

  return (
    <>
      {closeBtn}
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void post();
        }}
      >
        <div className={styles.head}>
          <span className={styles.badge} data-tone={bug ? "pink" : "violet"}>
            <Icon name={bug ? "bug_report" : "lightbulb"} fill />
            {bug ? "Bug report" : "Feature request"}
          </span>
          <h2 id={titleId} className={styles.formTitle}>
            {bug ? "What went wrong?" : "What should we build?"}
          </h2>
          <p className={styles.sub}>{bug ? "Tell us what happened and what you expected." : "Short and specific wins. Others can vote on it."}</p>
        </div>
        <div className={styles.body}>
          <TextField
            label="Title"
            maxLength={90}
            autoComplete="off"
            autoFocus
            placeholder={bug ? "e.g. Invoice PDF shows the wrong logo" : "e.g. Let clients pay with Apple Pay"}
            value={draft.title}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
          />
          <div className={styles.sup}>
            <span>{bug ? "One line about the problem" : "One line about the idea"}</span>
            <span className="num">{draft.title.length}/90</span>
          </div>
          {suggestDuplicates && <SimilarIdeas title={draft.title} showVotes={showVotes} />}
          <TextArea
            label="Details (optional)"
            rows={3}
            placeholder={bug ? "Steps to reproduce, browser, anything that helps." : "What are you trying to do? How do you handle it today?"}
            value={draft.details}
            onChange={(e) => setDraft({ ...draft, details: e.target.value })}
          />
          {!v.status.name && (
            <>
              <TextField
                label="Your name (optional)"
                maxLength={60}
                autoComplete="name"
                placeholder="e.g. Maksym Zinko"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
              <div className={styles.sup}>
                <span>{shownAs ? `Shows as “${shownAs}”: first name and initial.` : "Shows as your first name and initial. Leave it empty to post as “Someone”."}</span>
              </div>
            </>
          )}
          {v.status.email && (
            <p className={styles.as}>
              <Icon name="mail" />
              <span>
                Posting as <b>{publicName(v.status.name) ?? v.status.email}</b>
                {publicName(v.status.name) ? ` (${v.status.email})` : ""}.{" "}
                <button type="button" className={styles.notYou} onClick={() => void v.forget()}>
                  Not you?
                </button>
              </span>
            </p>
          )}
          {error && (
            <p className={styles.err} role="alert">
              <Icon name="error" />
              {error}
            </p>
          )}
        </div>
        <div className={styles.foot}>
          <Button variant="text" onClick={() => setDraft({ ...draft, step: 1 })}>
            <Icon name="arrow_back" />
            Back
          </Button>
          <Button type="submit" variant="filled" disabled={!ready || busy}>
            {busy && <Spinner />}
            {bug ? "Send report" : "Post it"}
          </Button>
        </div>
      </form>
    </>
  );
}

/** "Wait, is it one of these? Vote instead!": the board's closest requests and roadmap items as the title is typed. */
function SimilarIdeas({ title, showVotes }: { title: string; showVotes: boolean }) {
  const [matches, setMatches] = useState<SimilarMatch[]>([]);
  const q = title.trim();

  useEffect(() => {
    let live = true;
    const t = setTimeout(
      async () => {
        if (q.length < 4) return setMatches([]);
        const r = await similar(q).catch(() => null);
        if (live && r?.ok && "matches" in r) setMatches(r.matches);
      },
      q.length < 4 ? 0 : 300,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);

  return (
    <div aria-live="polite">
      {matches.length > 0 && (
        <div className={styles.similar}>
          <div className={styles.similarH}>
            <Icon name="front_hand" fill />
            Wait, is it one of these? Vote instead!
          </div>
          <ul>
            {matches.map((m) => (
              <li key={`${m.kind}:${m.id}`} className={styles.sim} data-tone={m.tone} data-ask-row="">
                <span className={styles.simIc}>{m.glyph ? <StatusGlyph kind={m.glyph} className={styles.glyph} /> : <Icon name="chat_bubble" />}</span>
                <div>
                  <div className={styles.simT}>{m.title}</div>
                  <div className={styles.simS}>{m.label}</div>
                </div>
                <Vote target={{ kind: m.kind, id: m.id }} title={m.title} votes={m.votes} showVotes={showVotes} size="sm" />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
