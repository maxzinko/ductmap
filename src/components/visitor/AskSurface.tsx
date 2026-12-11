"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../ui/Icon";
import { AskClose, AskFlow } from "./AskFlow";
import { useVisitor, type AskRequest } from "./VisitorProvider";
import styles from "./Visitor.module.css";

const PHONE = "(max-width: 680px)";

function usePhone() {
  return useSyncExternalStore(
    (on) => {
      const m = window.matchMedia(PHONE);
      m.addEventListener("change", on);
      return () => m.removeEventListener("change", on);
    },
    () => window.matchMedia(PHONE).matches,
    () => false,
  );
}

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Where the email ask shows (prototype 38, locked in round 17): an M3 modal bottom sheet on phones, a popover under
 * the vote button's row on desktop. It stays on screen while it animates out, and the page behind updates at once.
 */
export function AskSurface() {
  const { ask, closeAsk, setAskStep, boardName } = useVisitor();
  const phone = usePhone();
  const headingId = useId();
  // The ask on screen: the open one, or the one animating out.
  const [shown, setShown] = useState<AskRequest | null>(null);
  const [closing, setClosing] = useState<null | "closed" | "flung">(null);
  const [flung, setFlung] = useState(false);

  if (ask && ask !== shown) {
    setShown(ask);
    setClosing(null);
  } else if (!ask && shown && !closing) {
    setClosing(flung ? "flung" : "closed");
    setFlung(false);
  }
  useEffect(() => {
    if (!closing) return;
    const t = setTimeout(() => {
      setShown(null);
      setClosing(null);
    }, 320);
    return () => clearTimeout(t);
  }, [closing]);

  const close = useCallback(
    (fling = false) => {
      setFlung(fling);
      closeAsk();
    },
    [closeAsk],
  );
  const closeNow = useCallback(() => close(), [close]);

  if (!shown) return null;
  const a = shown;
  const flow = (mode: "pop" | "sheet") => (
    <AskFlow
      key={`${a.id}:${mode}`}
      action={a.action}
      title={a.subject.title}
      mode={mode}
      start={{ step: a.step === "done" ? "code" : a.step, email: a.email }}
      headingId={headingId}
      focusFirst={mode === "sheet" ? "heading" : "field"}
      onStep={setAskStep}
      onClose={closeNow}
    />
  );

  if (phone) {
    return (
      <Sheet open={!closing} closing={closing} onClose={close} headingId={headingId} chip={<Chip ask={a} boardName={boardName} />}>
        {flow("sheet")}
      </Sheet>
    );
  }
  return (
    <Popover ask={a} open={!closing} onClose={closeNow} headingId={headingId}>
      {flow("pop")}
    </Popover>
  );
}

/** What it's about, on a tonal chip at the top of the sheet: "You’re voting for · Recurring invoices". */
function Chip({ ask, boardName }: { ask: AskRequest; boardName: string }) {
  const done = ask.step === "done";
  const vote = ask.subject.kind === "vote";
  return (
    <p className={styles.ctx} data-tone={ask.subject.tone ?? "violet"} data-on={done ? "" : undefined}>
      <span className={styles.ic}>
        <Icon name={done ? "check" : vote ? "shift" : "mail"} />
      </span>
      <span>
        <small>{vote ? (done ? "You voted for" : "You’re voting for") : done ? "You’re subscribed to" : "You’re subscribing to"}</small>
        <b>{vote ? ask.subject.title : `${boardName}’s changelog`}</b>
      </span>
    </p>
  );
}

/* ---------- desktop: a popover under the vote button's row ---------- */

function Popover({ ask, open, onClose, headingId, children }: { ask: AskRequest; open: boolean; onClose: () => void; headingId: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  // Inside a dialog (an item's details, the Submit dialog) it has to live in that dialog: the rest of the page is
  // inert. (Only ever rendered after a tap, so `document` is there.)
  const host = typeof document === "undefined" ? null : (ask.anchor?.closest("dialog") ?? document.body);

  const place = useCallback(() => {
    const p = ref.current;
    const b = ask.anchor;
    if (!p || !b) return;
    if (!b.isConnected) return onClose();
    const r = b.getBoundingClientRect();
    const row = (b.closest("[data-ask-row]") ?? b).getBoundingClientRect(); // under (or over) the whole row
    const w = p.offsetWidth;
    const h = p.offsetHeight;
    const x = Math.max(16, Math.min(r.left - 6, window.innerWidth - w - 16));
    const above = row.bottom + 10 + h > window.innerHeight - 16 && row.top - 10 - h > 12;
    const y = above ? row.top - 10 - h : row.bottom + 10;
    const cx = Math.round(Math.max(24, Math.min(w - 24, r.left + r.width / 2 - x)));
    p.dataset.side = above ? "above" : "below";
    p.style.left = `${x}px`;
    p.style.top = `${y}px`;
    p.style.setProperty("--cx", `${cx}px`);
    p.style.setProperty("--ox", `${cx}px`);
    p.style.setProperty("--oy", above ? "100%" : "0px");
  }, [ask.anchor, onClose]);

  useLayoutEffect(() => {
    if (!host) return;
    place();
    const t = requestAnimationFrame(() => setOn(true));
    return () => cancelAnimationFrame(t);
  }, [host, place]);

  useEffect(() => {
    if (!host) return;
    const p = ref.current;
    // scrolls inside a dialog too (capture), and the popover's own height changing between steps
    window.addEventListener("scroll", place, { passive: true, capture: true });
    window.addEventListener("resize", place);
    const ro = new ResizeObserver(place);
    if (p) ro.observe(p);
    return () => {
      window.removeEventListener("scroll", place, { capture: true });
      window.removeEventListener("resize", place);
      ro.disconnect();
    };
  }, [host, place]);

  // Escape and a click outside close it. Escape stops here, so a dialog underneath stays open.
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
    function onDown(e: PointerEvent) {
      const t = e.target as Element | null;
      if (!t || ref.current?.contains(t) || t.closest("[data-vote]") || t.closest("[role=status]")) return;
      onClose();
    }
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [open, onClose]);

  if (!host) return null;
  return createPortal(
    <div ref={ref} className={styles.pop} role="dialog" aria-modal="false" aria-labelledby={headingId} data-open={on && open ? "" : undefined}>
      <AskClose onClose={onClose} />
      {children}
    </div>,
    host,
  );
}

/* ---------- phone: an M3 modal bottom sheet ---------- */

function Sheet({
  open,
  closing,
  onClose,
  headingId,
  chip,
  children,
}: {
  open: boolean;
  closing: null | "closed" | "flung";
  onClose: (flung?: boolean) => void;
  headingId: string;
  chip: ReactNode;
  children: ReactNode;
}) {
  const dlg = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLDivElement>(null);

  // Open: a modal <dialog> (the page behind goes inert and holds still), then slide up on the next frame.
  useLayoutEffect(() => {
    const d = dlg.current;
    if (!d) return;
    const opener = document.activeElement;
    if (!d.open) d.showModal();
    void d.offsetWidth;
    const t = requestAnimationFrame(() => (d.dataset.open = ""));
    return () => {
      cancelAnimationFrame(t);
      d.close();
      if (opener instanceof HTMLElement && opener.isConnected && !document.activeElement?.closest("dialog")) opener.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    if (open) {
      // (a new ask arriving while the last one was on its way out)
      if (d.dataset.closing !== undefined) {
        delete d.dataset.closing;
        panel.current?.style.setProperty("--drag", "0px");
        d.dataset.open = "";
      }
      return;
    }
    delete d.dataset.open;
    delete d.dataset.dragging;
    d.dataset.closing = closing === "flung" ? "flung" : "";
    if (scrim.current) scrim.current.style.opacity = "";
    if (d.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  }, [open, closing]);

  // The on-screen keyboard: sit on top of it, never taller than what's visible.
  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    const vv = window.visualViewport;
    function sync() {
      if (!d) return;
      const h = vv ? vv.height : window.innerHeight;
      const kb = vv ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0;
      d.style.setProperty("--kb", `${kb}px`);
      d.style.setProperty("--vvh", `${Math.round(h)}px`);
      if (kb > 60) d.dataset.kb = "";
      else delete d.dataset.kb;
      requestAnimationFrame(() => {
        scrolls();
        const f = document.activeElement;
        if (f instanceof HTMLInputElement && body.current?.contains(f)) f.scrollIntoView({ block: "nearest" });
      });
    }
    sync();
    vv?.addEventListener("resize", sync);
    vv?.addEventListener("scroll", sync);
    window.addEventListener("resize", sync);
    const onFocus = (e: FocusEvent) => {
      if (e.target instanceof HTMLInputElement) setTimeout(sync, 300);
    };
    d.addEventListener("focusin", onFocus);
    return () => {
      vv?.removeEventListener("resize", sync);
      vv?.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
      d.removeEventListener("focusin", onFocus);
    };
  }, []);

  function scrolls() {
    const b = body.current;
    const d = dlg.current;
    if (!b || !d) return;
    if (b.scrollHeight > b.clientHeight + 1) d.dataset.scrolls = "";
    else delete d.dataset.scrolls;
  }

  // Height changes between steps animate from the old size to the new one.
  useEffect(() => {
    const b = body.current;
    const i = inner.current;
    if (!b || !i) return;
    let last = i.offsetHeight;
    let t: ReturnType<typeof setTimeout>;
    const ro = new ResizeObserver(() => {
      const to = i.offsetHeight;
      const from = last;
      last = to;
      if (Math.abs(to - from) < 2 || reduced()) return scrolls();
      clearTimeout(t);
      b.style.height = `${Math.min(from, b.clientHeight || from)}px`;
      void b.offsetHeight;
      b.dataset.sizing = "";
      b.style.height = `${to}px`;
      t = setTimeout(() => {
        delete b.dataset.sizing;
        b.style.height = "";
        scrolls();
      }, 540);
    });
    ro.observe(i);
    return () => {
      ro.disconnect();
      clearTimeout(t);
    };
  }, []);

  // Drag down to dismiss: pointer events, so touch and mouse both work. It starts anywhere on the sheet except in a
  // text field (or in the body when that's scrolled down), after 6px of mostly vertical movement.
  const drag = useRef<{ id: number; x0: number; y0: number; dy: number; on: boolean; pts: [number, number][] } | null>(null);
  const dragged = useRef(false);

  function onPointerDown(e: React.PointerEvent) {
    const d = dlg.current;
    if (e.button > 0 || !d || d.dataset.open === undefined) return;
    const t = e.target as Element;
    if (t.closest("input, textarea")) return;
    if (body.current?.contains(t) && body.current.scrollTop > 0) return;
    drag.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dy: 0, on: false, pts: [[e.timeStamp, e.clientY]] };
  }
  function onPointerMove(e: React.PointerEvent) {
    const g = drag.current;
    const p = panel.current;
    const d = dlg.current;
    if (!g || e.pointerId !== g.id || !p || !d) return;
    let dy = e.clientY - g.y0;
    const dx = e.clientX - g.x0;
    if (!g.on) {
      if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
      if (Math.abs(dx) > Math.abs(dy)) {
        drag.current = null;
        return;
      }
      g.on = true;
      g.y0 = e.clientY - (dy > 0 ? 6 : -6);
      dy = e.clientY - g.y0;
      try {
        p.setPointerCapture(e.pointerId);
      } catch {}
      d.dataset.dragging = "";
    }
    e.preventDefault();
    g.dy = dy;
    g.pts.push([e.timeStamp, e.clientY]);
    if (g.pts.length > 6) g.pts.shift();
    const y = dy >= 0 ? dy : -Math.pow(-dy, 0.62); // pulling up meets resistance
    p.style.setProperty("--drag", `${y.toFixed(1)}px`);
    if (scrim.current) scrim.current.style.opacity = String(Math.max(0, Math.min(1, 1 - dy / (p.offsetHeight * 1.1))));
  }
  function onPointerEnd(e: React.PointerEvent) {
    const g = drag.current;
    const p = panel.current;
    const d = dlg.current;
    if (!g || e.pointerId !== g.id || !p || !d) return;
    drag.current = null;
    if (!g.on) return;
    dragged.current = true;
    setTimeout(() => (dragged.current = false), 0);
    const [t0, y0] = g.pts[0];
    const [t1, y1] = g.pts[g.pts.length - 1];
    const speed = t1 > t0 ? (y1 - y0) / (t1 - t0) : 0; // px per ms
    delete d.dataset.dragging;
    if (e.type !== "pointercancel" && (g.dy > p.offsetHeight * 0.3 || (speed > 0.5 && g.dy > 24))) {
      p.style.setProperty("--drag", `${Math.max(0, g.dy)}px`);
      onClose(true);
      return;
    }
    if (scrim.current) scrim.current.style.opacity = "";
    p.style.setProperty("--drag", "0px"); // spring back
  }

  return (
    <dialog
      ref={dlg}
      className={styles.sheet}
      aria-labelledby={headingId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => {
        // Keep Tab inside the sheet.
        if (e.key !== "Tab") return;
        const all = [...e.currentTarget.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex='-1'])")].filter(
          (el) => el.offsetParent !== null,
        );
        const first = all[0];
        const last = all[all.length - 1];
        if (!first) return;
        if (e.shiftKey && (document.activeElement === first || !e.currentTarget.contains(document.activeElement))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }}
    >
      <div ref={scrim} className={styles.scrim} onClick={() => open && onClose()} />
      <div
        ref={panel}
        className={styles.panel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onClickCapture={(e) => {
          // the click that ends a drag isn't a tap on a button
          if (dragged.current) {
            e.preventDefault();
            e.stopPropagation();
            dragged.current = false;
          }
        }}
      >
        <button type="button" className={styles.grab} aria-label="Close" onClick={() => onClose()}>
          <span />
        </button>
        <div className={styles.head}>{chip}</div>
        <div ref={body} className={styles.body}>
          <div ref={inner} className={styles.in}>
            {children}
          </div>
        </div>
      </div>
    </dialog>
  );
}
