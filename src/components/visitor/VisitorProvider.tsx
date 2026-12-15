"use client";

import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { VisitorAction } from "@/db/schema";
import type { ActionResult } from "@/lib/server/visitors";
import { forgetMe, visitorStatus, vote as sendVote, type VoteTarget, type WaitingRequest } from "@/lib/visitor-actions";
import type { Tone } from "@/lib/view";
import { useSnackbar } from "../ui/Snackbar";
import { AskSurface } from "./AskSurface";
import { shownCount, toggledCount, voteKey, type VoteKey, type VoteOverride } from "./model";

/**
 * The visitor's side of the public page: who this browser is, what it voted for, its pending votes and requests.
 *
 * The board pages are cached and shared, so nothing per-visitor is rendered on the server. Once the page has loaded,
 * one `visitorStatus()` call says who this is; until then (and for anyone not confirmed) the page looks exactly as
 * served, so nothing shifts when the answer arrives. Votes change the button at once (pressed, count) and roll back
 * if the server says no.
 *
 * Someone new is asked for their email first (AskSurface: a bottom sheet on phones, a popover on desktop): email,
 * then the 6-digit code, then it counts. After that, votes count with one tap.
 */

export type VisitorStatus = {
  /** False until visitorStatus() has answered. */
  loaded: boolean;
  email: string | null;
  /** The name they gave when they first posted, if any. */
  name: string | null;
  voted: ReadonlySet<VoteKey>;
  subscribed: boolean;
  /** Their own requests waiting for the team's approval. */
  waiting: WaitingRequest[];
  /** Their email preferences page (a signed link), once confirmed. */
  preferences: string | null;
};

/** A request this browser posted in this visit, before the cached page shows it. */
export type Posted = WaitingRequest & { pending: boolean };

/** What the email ask is about: the chip at the top of the sheet. */
export type AskSubject = { title: string; tone?: Tone; kind: "vote" | "subscribe" };

export type AskStep = "email" | "code" | "done";

export type AskRequest = {
  id: number;
  action: VisitorAction;
  subject: AskSubject;
  /** The button it came from: the popover points at its row, and focus goes back to it. */
  anchor: HTMLElement | null;
  step: AskStep;
  email: string;
};

type Pending = { email: string; votes: number };

type Ctx = {
  boardName: string;
  status: VisitorStatus;
  overrides: Partial<Record<VoteKey, VoteOverride>>;
  /** Votes waiting for their code ("Confirm" on the button). */
  pending: Partial<Record<VoteKey, Pending>>;
  /** Bumped when a vote should pop (counted) or unpop (taken back). */
  pops: Partial<Record<VoteKey, { n: number; up: boolean }>>;
  posted: Posted[];
  ask: AskRequest | null;
  /** When the last code went out, and to whom, for the resend cooldown. */
  lastSent: { email: string; at: number } | null;
  vote: (target: VoteTarget, votes: number, subject: { title: string; tone?: Tone }, anchor: HTMLElement | null) => void;
  openAsk: (a: Omit<AskRequest, "id">) => void;
  closeAsk: () => void;
  setAskStep: (step: AskStep, email: string) => void;
  noteSent: (email: string) => void;
  /** After a code was confirmed: what it did now counts here. */
  confirmed: (result: ActionResult, email: string) => Promise<void>;
  pop: (key: VoteKey, up?: boolean) => void;
  addPosted: (p: Posted) => void;
  setSubscribed: () => void;
  forget: () => Promise<void>;
  refresh: () => Promise<void>;
  /** The status once visitorStatus() has answered. */
  ready: () => Promise<VisitorStatus>;
};

const VisitorContext = createContext<Ctx | null>(null);

export function useVisitor() {
  const ctx = use(VisitorContext);
  if (!ctx) throw new Error("useVisitor() needs a <VisitorProvider>");
  return ctx;
}

const NOBODY: VisitorStatus = { loaded: true, email: null, name: null, voted: new Set(), subscribed: false, waiting: [], preferences: null };
const LOADING: VisitorStatus = { ...NOBODY, loaded: false };

type StatusResult = Awaited<ReturnType<typeof visitorStatus>>;

function statusFrom(r: StatusResult): VisitorStatus | null {
  if (!r.ok) return null;
  const v = "visitor" in r ? r.visitor : null;
  if (!v) return NOBODY;
  return {
    loaded: true,
    email: v.email,
    name: v.name,
    voted: new Set<VoteKey>([...v.items.map((id) => voteKey({ kind: "item", id })), ...v.requests.map((id) => voteKey({ kind: "request", id }))]),
    subscribed: v.subscribed,
    waiting: v.waiting,
    preferences: v.preferences,
  };
}

export function VisitorProvider({ boardName, children }: { boardName: string; children: ReactNode }) {
  const snack = useSnackbar();
  const [status, setStatus] = useState<VisitorStatus>(LOADING);
  const [overrides, setOverrides] = useState<Ctx["overrides"]>({});
  const [pending, setPending] = useState<Ctx["pending"]>({});
  const [pops, setPops] = useState<Ctx["pops"]>({});
  const [posted, setPosted] = useState<Posted[]>([]);
  const [ask, setAsk] = useState<AskRequest | null>(null);
  const [lastSent, setLastSent] = useState<Ctx["lastSent"]>(null);

  // The async handlers below read the latest state from here rather than from their closures.
  const now = useRef({ status, overrides, pending, ask });
  useEffect(() => {
    now.current = { status, overrides, pending, ask };
  });
  const seq = useRef(0);

  // Who this is, once per page load (this provider stays mounted across Roadmap, Requests and Changelog).
  const loading = useRef<Promise<VisitorStatus> | null>(null);
  const load = useCallback(() => {
    const p = visitorStatus().then((r) => {
      const s = statusFrom(r) ?? NOBODY;
      setStatus(s);
      now.current.status = s;
      return s;
    });
    loading.current = p.catch(() => NOBODY);
    return loading.current;
  }, []);
  useEffect(() => {
    if (!loading.current) void load();
  }, [load]);
  const ready = useCallback(() => (now.current.status.loaded ? Promise.resolve(now.current.status) : (loading.current ?? load())), [load]);

  const refresh = useCallback(async () => {
    await load();
  }, [load]);

  const pop = useCallback((key: VoteKey, up = true) => {
    setPops((p) => ({ ...p, [key]: { n: (p[key]?.n ?? 0) + 1, up } }));
  }, []);

  const setVoted = useCallback((key: VoteKey, on: boolean) => {
    setStatus((s) => {
      const voted = new Set(s.voted);
      if (on) voted.add(key);
      else voted.delete(key);
      const next = { ...s, voted };
      now.current.status = next;
      return next;
    });
  }, []);

  const openAsk = useCallback((a: Omit<AskRequest, "id">) => {
    const next = { ...a, id: ++seq.current };
    now.current.ask = next;
    setAsk(next);
  }, []);

  const closeAsk = useCallback(
    () => {
      const a = now.current.ask;
      if (!a) return;
      now.current.ask = null;
      setAsk(null);
      if (a.action.kind === "vote") {
        const key = voteKey({ kind: a.action.target, id: a.action.id });
        // Closed before a code went out: nothing waits. With a code out, the vote waits; tapping it again goes on.
        if (a.step === "email") {
          setPending((p) => {
            const next = { ...p };
            delete next[key];
            return next;
          });
        } else if (a.step === "code") snack.show({ message: "Your vote is waiting. Type the code from the email to count it." });
        else if (a.step === "done") setTimeout(() => pop(key), 140); // the button behind pops as the sheet goes
      } else if (a.action.kind === "subscribe" && a.step === "code") {
        snack.show({ message: "Almost subscribed. Type the code from the email to finish." });
      }
      const back = a.anchor;
      if (back?.isConnected) back.focus({ preventScroll: true });
    },
    [pop, snack],
  );

  const setAskStep = useCallback((step: AskStep, email: string) => {
    const a = now.current.ask;
    if (!a || (a.step === step && a.email === email)) return;
    const next = { ...a, step, email };
    now.current.ask = next;
    setAsk(next);
    // A vote whose code went out remembers the address, for picking it up again.
    if (a.action.kind === "vote" && step === "code") {
      const key = voteKey({ kind: a.action.target, id: a.action.id });
      setPending((p) => (p[key] ? { ...p, [key]: { ...p[key], email } } : p));
    }
  }, []);

  const noteSent = useCallback((email: string) => setLastSent({ email, at: Date.now() }), []);

  /**
   * Counts or takes back a vote in this browser at once, then asks the server; puts it back if the server says no.
   * "needEmail": this browser isn't confirmed any more (cookie gone, or the visitor deleted their data).
   */
  const castVote = useCallback(
    async (target: VoteTarget, votes: number, on: boolean): Promise<"ok" | "failed" | "needEmail"> => {
      const key = voteKey(target);
      const before = now.current.overrides[key];
      const next = toggledCount(votes, before, on);
      setOverrides((o) => ({ ...o, [key]: next }));
      now.current.overrides = { ...now.current.overrides, [key]: next };
      setVoted(key, on);
      pop(key, on);
      const r = await sendVote(target, on).catch(() => ({ ok: false as const, error: "Couldn’t reach the server. Check your connection and try again." }));
      if (r.ok) return "ok";
      setOverrides((o) => ({ ...o, [key]: before }));
      now.current.overrides = { ...now.current.overrides, [key]: before };
      setVoted(key, !on);
      if ("needEmail" in r && r.needEmail) {
        setStatus(NOBODY);
        now.current.status = NOBODY;
        return "needEmail";
      }
      snack.show({ message: r.error });
      return "failed";
    },
    [pop, setVoted, snack],
  );

  /** One tap: vote (or take it back), with Undo in the snackbar. */
  const tap = useCallback(
    async (target: VoteTarget, votes: number, title: string, on: boolean) => {
      const r = await castVote(target, votes, on);
      if (r === "ok") {
        snack.show({
          message: on ? `Voted! “${title}” just got a nudge.` : "Vote taken back. No hard feelings.",
          action: {
            label: "Undo",
            onClick: () => {
              void castVote(target, votes, !on);
            },
          },
        });
      }
      return r;
    },
    [castVote, snack],
  );

  const vote = useCallback<Ctx["vote"]>(
    async (target, votes, subject, anchor) => {
      const key = voteKey(target);
      const open = now.current.ask;
      if (open?.action.kind === "vote" && voteKey({ kind: open.action.target, id: open.action.id }) === key) return;
      if (open) closeAsk();
      const s = await ready();
      const action: VisitorAction = { kind: "vote", target: target.kind, id: target.id };
      const waiting = now.current.pending[key];
      // the chip in the sheet takes the colour of the block the button sits in
      const tone = subject.tone ?? ((anchor?.closest("[data-tone]")?.getAttribute("data-tone") ?? undefined) as Tone | undefined);
      const askSubject: AskSubject = { title: subject.title, tone, kind: "vote" };
      if (s.voted.has(key)) {
        // taking it back; if this browser was forgotten meanwhile, there's nothing to take back here
        await tap(target, votes, subject.title, false);
        return;
      }
      if (waiting?.email) {
        openAsk({ action, subject: askSubject, anchor, step: "code", email: waiting.email });
        return;
      }
      if (s.email && (await tap(target, votes, subject.title, true)) !== "needEmail") return;
      setPending((p) => ({ ...p, [key]: { email: "", votes } }));
      openAsk({ action, subject: askSubject, anchor, step: "email", email: "" });
    },
    [tap, closeAsk, openAsk, ready],
  );

  const confirmed = useCallback<Ctx["confirmed"]>(
    async (result, email) => {
      const others = Object.entries(now.current.pending) as [VoteKey, Pending][];
      setStatus((s) => ({ ...s, email }));
      if (result.kind === "vote") {
        const key = voteKey({ kind: result.target, id: result.id });
        const p = now.current.pending[key];
        if (p) {
          const next = toggledCount(p.votes, now.current.overrides[key], true);
          setOverrides((o) => ({ ...o, [key]: next }));
          now.current.overrides = { ...now.current.overrides, [key]: next };
        }
        setVoted(key, true);
        pop(key);
      }
      if (result.kind === "subscribe") setStatus((s) => ({ ...s, subscribed: true }));
      setPending({});
      now.current.pending = {};
      await refresh();
      // Other votes that were waiting for a code count now too: the email is confirmed.
      for (const [key, p] of others) {
        if (result.kind === "vote" && key === voteKey({ kind: result.target, id: result.id })) continue;
        const [kind, id] = key.split(":") as ["item" | "request", string];
        if (!now.current.status.voted.has(key)) await castVote({ kind, id }, p.votes, true);
      }
    },
    [castVote, pop, refresh, setVoted],
  );

  const addPosted = useCallback((p: Posted) => setPosted((list) => [p, ...list.filter((x) => x.id !== p.id)]), []);
  const setSubscribed = useCallback(() => setStatus((s) => ({ ...s, subscribed: true })), []);

  const forget = useCallback(async () => {
    await forgetMe();
    setStatus(NOBODY);
    now.current.status = NOBODY;
    setPending({});
    setPosted([]);
    snack.show({ message: "Done. This browser forgot your email; your votes still count." });
  }, [snack]);

  const ctx = useMemo<Ctx>(
    () => ({
      boardName,
      status,
      overrides,
      pending,
      pops,
      posted,
      ask,
      lastSent,
      vote,
      openAsk,
      closeAsk,
      setAskStep,
      noteSent,
      confirmed,
      pop,
      addPosted,
      setSubscribed,
      forget,
      refresh,
      ready,
    }),
    [boardName, status, overrides, pending, pops, posted, ask, lastSent, vote, openAsk, closeAsk, setAskStep, noteSent, confirmed, pop, addPosted, setSubscribed, forget, refresh, ready],
  );

  return (
    <VisitorContext value={ctx}>
      {children}
      <AskSurface />
    </VisitorContext>
  );
}

/** One vote button's state: pressed, waiting for its code, and the count to show. */
export function useVoteState(target: VoteTarget, votes: number) {
  const v = useVisitor();
  const key = voteKey(target);
  const voted = v.status.voted.has(key);
  return { key, voted, pending: !voted && !!v.pending[key], count: shownCount(votes, v.overrides[key]), pop: v.pops[key] };
}
