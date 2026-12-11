"use client";

import { useEffect, useRef, type RefObject } from "react";
import s from "./Roadmap.module.css";

/**
 * Drag and drop for the roadmap (prototype 32's engine): the mouse drags the whole card, touch and pen drag by its
 * handle. A ghost follows the pointer; the zone under it lights up when the drop would change something, and inside
 * a status a bar shows where the card lands. The page (and the timeline, sideways) scrolls near the edges.
 *
 * Markup: cards carry `data-drag-id`, handles `data-handle`, zones `data-drop` ("s:<status>", "c:<status>|<column>",
 * "tray"). `drop` gets the card, the zone and, in a status zone, the neighbours it landed between.
 */
export type DropAt = { zone: string; before: string | null; after: string | null };

export function useDrag(
  root: RefObject<HTMLElement | null>,
  opts: { enabled: boolean; valid: (id: string, zone: string) => boolean; drop: (id: string, at: DropAt) => void },
) {
  const latest = useRef(opts);
  useEffect(() => {
    latest.current = opts;
  });

  useEffect(() => {
    const el = root.current;
    if (!el || !opts.enabled) return;
    const host: HTMLElement = el;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

    type Drag = {
      card: HTMLElement;
      id: string;
      x0: number;
      y0: number;
      pid: number;
      on: boolean;
      dx?: number;
      dy?: number;
      ghost?: HTMLElement;
      caret?: HTMLElement;
      px?: number;
      py?: number;
      at?: DropAt | null;
      raf?: number;
    };
    let drag: Drag | null = null;
    let suppress = false;

    const clearHighlights = (except?: Element | null) =>
      host.querySelectorAll(`.${s.dropOn}`).forEach((z) => z !== except && z.classList.remove(s.dropOn));

    /** Where in a status zone the pointer is: between which two cards (the dragged one left out). */
    function slot(zone: HTMLElement, x: number, y: number) {
      const cards = [...zone.querySelectorAll<HTMLElement>("[data-drag-id]")].filter((c) => c.dataset.dragId !== drag!.id);
      const rects = cards.map((c) => c.getBoundingClientRect());
      // In a two-column grid the cards of one row sit side by side: there left/right decides; in a column, up/down.
      const k0 = rects.findIndex((r, k) => {
        if (y < r.top) return true;
        if (y > r.bottom) return false;
        const rowmate = rects.some((o, j) => j !== k && Math.abs(o.top - r.top) < 4);
        return rowmate ? x < r.left + r.width / 2 : y < r.top + r.height / 2;
      });
      const before = k0 >= 0 ? cards[k0] : null;
      const k = before ? cards.indexOf(before) : cards.length;
      return { before, after: k > 0 ? cards[k - 1] : null };
    }

    function placeCaret(before: HTMLElement | null, after: HTMLElement | null, zone: HTMLElement) {
      const d = drag!;
      if (!d.caret) {
        d.caret = document.createElement("div");
        d.caret.className = s.caret;
        d.caret.setAttribute("aria-hidden", "true");
        document.body.appendChild(d.caret);
      }
      const ref = before ?? after;
      if (!ref) {
        const z = zone.getBoundingClientRect();
        Object.assign(d.caret.style, { display: "block", left: `${z.left + 16}px`, width: `${z.width - 32}px`, top: `${z.top + z.height / 2}px` });
      } else {
        const r = ref.getBoundingClientRect();
        Object.assign(d.caret.style, { display: "block", left: `${r.left}px`, width: `${r.width}px`, top: `${before ? r.top - 2 : r.bottom + 2}px` });
      }
      d.caret.style.setProperty("--strong", getComputedStyle(zone).getPropertyValue("--strong"));
    }

    function locate(x: number, y: number): DropAt | null {
      const d = drag!;
      const under = document.elementFromPoint(x, y);
      const zone = under?.closest<HTMLElement>("[data-drop]") ?? null;
      clearHighlights(zone);
      if (d.caret) d.caret.style.display = "none";
      if (!zone || !host.contains(zone)) return null;
      const key = zone.dataset.drop!;
      const changes = latest.current.valid(d.id, key);
      if (key.startsWith("s:") && !zone.matches(`.${s.strip}`)) {
        const { before, after } = slot(zone, x, y);
        placeCaret(before, after, zone);
        zone.classList.toggle(s.dropOn, changes);
        return { zone: key, before: before?.dataset.dragId ?? null, after: after?.dataset.dragId ?? null };
      }
      zone.classList.toggle(s.dropOn, changes);
      return changes ? { zone: key, before: null, after: null } : null;
    }

    function autoScroll() {
      const d = drag;
      if (!d?.on) return;
      let dy = 0;
      let dx = 0;
      const top = document.querySelector("header")?.getBoundingClientRect().bottom ?? 0;
      const sc = host.querySelector<HTMLElement>("[data-tl-scroll]");
      if (d.py! > window.innerHeight - 56) dy = 14;
      else if (d.py! < top + 40) dy = -14;
      if (sc) {
        const br = sc.getBoundingClientRect();
        if (d.py! > br.top && d.py! < br.bottom) {
          if (d.px! > br.right - 48) dx = 12;
          else if (d.px! < br.left + 48) dx = -12;
        }
      }
      if (dy) window.scrollBy(0, dy);
      if (dx && sc) sc.scrollLeft += dx;
      if (dx || dy) d.at = locate(d.px!, d.py!);
      d.raf = requestAnimationFrame(autoScroll);
    }

    function end(apply: boolean) {
      const d = drag;
      drag = null;
      if (!d) return;
      if (d.raf) cancelAnimationFrame(d.raf);
      if (!d.on) return;
      d.ghost?.remove();
      d.caret?.remove();
      document.body.classList.remove("rm-dragging");
      d.card.classList.remove(s.dragging);
      clearHighlights();
      suppress = true;
      setTimeout(() => (suppress = false), 0);
      if (apply && d.at) latest.current.drop(d.id, d.at);
    }

    function onDown(e: PointerEvent) {
      if (e.button !== 0 || !(e.target instanceof Element)) return;
      const card = e.target.closest<HTMLElement>("[data-drag-id]");
      if (!card || !host!.contains(card)) return;
      const handle = e.target.closest("[data-handle]");
      if (!handle && e.target.closest("button:not([data-edit]), a, input, textarea, [contenteditable], [role=menu]")) return;
      if (e.pointerType !== "mouse" && !handle) return;
      drag = { card, id: card.dataset.dragId!, x0: e.clientX, y0: e.clientY, pid: e.pointerId, on: false };
      if (handle) e.preventDefault();
    }

    function onMove(e: PointerEvent) {
      const d = drag;
      if (!d || e.pointerId !== d.pid) return;
      if (!d.on) {
        if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 6) return;
        const rc = d.card.getBoundingClientRect();
        const g = d.card.cloneNode(true) as HTMLElement;
        g.classList.add(s.ghost);
        g.classList.remove(s.settle);
        g.removeAttribute("data-drag-id");
        g.setAttribute("aria-hidden", "true");
        g.style.width = `${rc.width}px`;
        g.querySelectorAll("[id]").forEach((x) => x.removeAttribute("id"));
        // the ghost keeps the card's tonal palette, which comes from its zone
        const zone = d.card.closest<HTMLElement>("[data-tone]");
        if (zone) g.setAttribute("data-tone", zone.dataset.tone!);
        d.dx = d.x0 - rc.left;
        d.dy = d.y0 - rc.top;
        d.ghost = g;
        d.on = true;
        document.body.appendChild(g);
        document.body.classList.add("rm-dragging");
        d.card.classList.add(s.dragging);
      }
      e.preventDefault();
      d.ghost!.style.transform = `translate(${e.clientX - d.dx!}px, ${e.clientY - d.dy!}px)${reduced.matches ? "" : " scale(1.03)"}`;
      d.px = e.clientX;
      d.py = e.clientY;
      d.at = locate(e.clientX, e.clientY);
      if (!d.raf) d.raf = requestAnimationFrame(autoScroll);
    }

    const onUp = (e: PointerEvent) => drag && e.pointerId === drag.pid && end(true);
    const onCancel = (e: PointerEvent) => drag && e.pointerId === drag.pid && end(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && drag?.on && end(false);
    const onClick = (e: MouseEvent) => {
      if (!suppress) return;
      e.stopPropagation();
      e.preventDefault();
      suppress = false;
    };

    host.addEventListener("pointerdown", onDown);
    document.addEventListener("pointermove", onMove, { passive: false });
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", onCancel);
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onClick, true);
    return () => {
      end(false);
      host.removeEventListener("pointerdown", onDown);
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointercancel", onCancel);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onClick, true);
    };
  }, [root, opts.enabled]);
}
