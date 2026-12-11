"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { checkSlug, finishSignup, lookupSite, saveDraftStep, startDraft, uploadStartLogo } from "@/app/start/actions";
import { DEFAULT_STATUSES } from "@/db/defaults";
import { cleanSlugInput, NEUTRAL_SEED, SAMPLE_ITEMS, slugFromName, stepOrder, tonesFor, validSlug, type Draft, type DraftItem, type DraftStep } from "@/lib/signup";
import type { Section, StatusKind } from "@/lib/view";
import type { PreviewBrand } from "../setup/PublicPreview";
import type { StartData } from "./types";

/**
 * The sign-up flow's state and what each step does (prototypes/31-onboarding.html), wired to the server actions in
 * src/app/start/actions.ts. Steps 1 to 5 save the draft on the server on every Continue, so the sign-in link works on
 * another device; the step is in the URL's hash, so the browser's Back button moves between steps.
 */

export type Step = DraftStep | "live";
export type SiteSt = "idle" | "fetching" | "found" | "manual";
export type SlugSt = "idle" | "checking" | "ok" | "taken" | "invalid" | "reserved" | "error";
export type QuickRow = { title: string; type: "feature" | "bug"; kind: StatusKind };
/** `wait`: seconds left before another email may go, when the view opened. */
export type Account = { phase: "pick" | "sent" | "code"; email: string; sentAt: number; wait: number };

export const STEP_LABEL: Record<Step, string> = {
  website: "Website",
  link: "Link",
  statuses: "Stages",
  sections: "Sections",
  items: "Items",
  account: "Account",
  live: "Live",
};

const hostOfUrl = (v: string) => v.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").split(/[/?#\s]/)[0];
const titleCase = (w: string) => w.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
const clip = (v: string | null, n: number) => (v && v.length > n ? `${v.slice(0, n - 1).trimEnd()}…` : v);

const QUICK_KINDS: StatusKind[] = ["planned", "progress", "done"];
const emptyRow = (k: number): QuickRow => ({ title: "", type: k === 2 ? "bug" : "feature", kind: QUICK_KINDS[k % 3] });

function readHash(): string {
  try {
    return decodeURIComponent(location.hash.slice(1));
  } catch {
    return "";
  }
}

export function useOnboarding(data: StartData) {
  const [draftId, setDraftId] = useState(data.draftId);
  const [draft, setDraft] = useState<Draft>(data.draft);
  const order = useMemo(() => stepOrder(draft.sections), [draft.sections]);
  // The furthest step saved: the hash can't jump past it.
  const [furthest, setFurthest] = useState<Step>(data.live ? "live" : data.draft.step);
  const [step, setStep] = useState<Step>(() => (data.live ? "live" : (data.notice?.step ?? data.draft.step)));
  const [moved, setMoved] = useState(0);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const [notice, setNotice] = useState(data.notice);

  /* ---------- snackbar + screen reader ---------- */
  const [toast, setToast] = useState<{ msg: string; n: number } | null>(null);
  const [said, setSaid] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const say = useCallback((msg: string) => {
    setSaid("");
    setTimeout(() => setSaid(msg), 30);
  }, []);
  const notify = useCallback((msg: string) => {
    clearTimeout(toastTimer.current);
    setToast((t) => ({ msg, n: (t?.n ?? 0) + 1 }));
    toastTimer.current = setTimeout(() => setToast(null), 3600);
  }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);
  const focus = (sel: string) => setTimeout(() => document.querySelector<HTMLElement>(sel)?.focus(), 40);

  /* ---------- navigation, with the step in the hash ---------- */
  const url = useCallback((s: Step, id = draftId) => `/start${id ? `?d=${encodeURIComponent(id)}` : ""}#${s}`, [draftId]);
  const reachable = useCallback(
    (s: string): s is Step => {
      const i = order.indexOf(s as Step);
      return i >= 0 && i <= Math.max(order.indexOf(furthest), 0) && (s === "live") === (furthest === "live");
    },
    [order, furthest],
  );

  const show = useCallback((to: Step) => {
    setStep(to);
    setMoved((n) => n + 1);
    setErrors({});
    window.scrollTo(0, 0);
    // A heading to land on, or on a big screen the field the step is about.
    setTimeout(() => {
      const wide = window.matchMedia("(min-width: 681px)").matches;
      const field = wide && (to === "link" ? "#slugIn" : to === "website" ? "#urlIn" : null);
      const el = (field && document.querySelector<HTMLInputElement>(field)) || document.getElementById("stepTitle");
      el?.focus({ preventScroll: true });
    }, 40);
  }, []);

  const go = useCallback(
    (to: Step, how: "push" | "replace" = "push", id = draftId) => {
      const depth = (history.state as { n?: number } | null)?.n ?? 0;
      if (how === "push") history.pushState({ start: to, n: depth + 1 }, "", url(to, id));
      else history.replaceState({ start: to, n: depth }, "", url(to, id));
      show(to);
    },
    [draftId, show, url],
  );

  // On load: put the step in the URL (or honour one there that's reachable). The hash is only known in the browser.
  useLayoutEffect(() => {
    const h = readHash();
    const first = h && reachable(h) && !notice ? h : step;
    history.replaceState({ start: first, n: 0 }, "", url(first));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the hash is only known in the browser
    if (first !== step) setStep(first);
    // once, on load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Back and Forward move between steps.
  useEffect(() => {
    const onPop = () => {
      const h = readHash();
      if (reachable(h)) show(h);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [reachable, show]);

  const idx = order.indexOf(step);
  /** The Back button: the browser's own Back when the previous entry is this flow's previous step. */
  const back = () => {
    if (idx <= 0) return;
    const depth = (history.state as { n?: number } | null)?.n ?? 0;
    if (depth > 0) history.back();
    else go(order[idx - 1], "replace");
  };

  /* ---------- saving ---------- */
  const edit = useCallback((patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch })), []);

  /** The draft's id, making the draft on the first call. */
  async function ensureDraft(): Promise<string | null> {
    if (draftId) return draftId;
    const r = await startDraft({ ...draft, step: "website" });
    if (!r.ok) {
      notify(r.error);
      return null;
    }
    setDraftId(r.id);
    history.replaceState(history.state, "", url(step, r.id));
    return r.id;
  }

  /** Saves everything, then moves on to `next`. */
  async function save(next: DraftStep, patch: Partial<Draft> = {}) {
    if (busy) return;
    const nextIdx = order.indexOf(next);
    const keep = order.indexOf(furthest) >= nextIdx ? (furthest as DraftStep) : next;
    const body: Draft = { ...draft, ...patch, step: keep };
    setBusy(true);
    try {
      let id = draftId;
      if (!id) {
        const r = await startDraft(body);
        if (!r.ok) return fail(r.error, r.field);
        id = r.id;
        setDraftId(id);
      } else {
        const r = await saveDraftStep(id, body);
        if (!r.ok) return fail(r.error, r.field);
      }
      setDraft(body);
      setFurthest(keep);
      setNotice(null);
      go(next, "push", id);
    } finally {
      setBusy(false);
    }
  }

  function fail(error: string, field?: string) {
    if (field === "gone") {
      notify(error);
      return;
    }
    const key = field?.split(".").pop();
    if (key) setErrors({ [key]: error });
    notify(error);
  }

  /* ---------- 1. website ---------- */
  const named = !!draft.site.name.trim();
  const [siteSt, setSiteSt] = useState<SiteSt>(() => (named ? (draft.site.url ? "found" : "manual") : "idle"));
  const [web, setWeb] = useState(draft.site.url ? hostOfUrl(draft.site.url) : "");
  const [found, setFound] = useState<{ host: string; logo: boolean; color: boolean } | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const [slugTouched, setSlugTouched] = useState(!!draft.slug);
  const editSite = (patch: Partial<Draft["site"]>) => {
    setDraft((d) => ({ ...d, site: { ...d.site, ...patch } }));
    if (patch.name !== undefined || patch.tagline !== undefined) setErrors((e) => ({ ...e, name: undefined, tagline: undefined }));
  };

  async function fetchSite() {
    if (siteSt === "fetching") return;
    const raw = web.trim();
    const host = hostOfUrl(raw);
    if (!host || !/\./.test(host)) {
      setErrors({ url: raw ? "That doesn’t look like a web address. Try something like harbor.app." : "Paste your website first, like harbor.app." });
      return focus("#urlIn");
    }
    setErrors({});
    setSiteSt("fetching");
    say(`Reading ${host}`);
    const r = await lookupSite(raw);
    if (!r.ok) {
      // Can't read it: fill in the basics by hand, starting from the address.
      setSiteSt("manual");
      setDraft((d) => ({
        ...d,
        site: {
          ...d.site,
          url: /^https?:\/\//i.test(raw) ? raw : `https://${host}`,
          name: d.site.name || titleCase(host.split(".")[0]),
          color: d.site.color === NEUTRAL_SEED ? "#2563eb" : d.site.color,
        },
      }));
      setErrors({ url: r.error });
      say(`Couldn’t read ${host}. Add the basics yourself.`);
      return focus("#prodName");
    }
    const i = r.info;
    const name = clip(i.name, 60) ?? (draft.site.name || titleCase(host.split(".")[0]));
    setDraft((d) => ({
      ...d,
      site: {
        url: i.url,
        name,
        tagline: clip(i.tagline, 140) ?? d.site.tagline,
        color: i.color ?? (d.site.color === NEUTRAL_SEED ? "#2563eb" : d.site.color),
        logoUrl: i.logoUrl ?? d.site.logoUrl,
      },
    }));
    setFound({ host, logo: !!i.logoUrl, color: !!i.color });
    setSiteSt("found");
    say(i.name ? `Found ${name}. Your page uses its look now.` : `Read ${host}. The name and colour are up to you.`);
    focus("#nextBtn");
  }

  function manual() {
    setSiteSt("manual");
    setErrors({});
    setDraft((d) => ({ ...d, site: { ...d.site, url: null, color: d.site.color === NEUTRAL_SEED ? "#2563eb" : d.site.color } }));
    focus("#prodName");
  }

  async function upload(file: File) {
    setLogoBusy(true);
    try {
      const id = await ensureDraft();
      if (!id) return;
      const form = new FormData();
      form.set("file", file);
      form.set("d", id);
      const r = await uploadStartLogo(form);
      if (!r.ok) return notify(r.error);
      editSite({ logoUrl: r.url });
      notify("Logo updated");
    } finally {
      setLogoBusy(false);
    }
  }

  function submitWebsite() {
    if (siteSt === "idle" || siteSt === "fetching") return void fetchSite();
    if (!named) {
      setErrors({ name: "Give your product a name. It’s the title of your page." });
      return focus("#prodName");
    }
    // The link follows the name until it is typed in.
    const slug = slugTouched && draft.slug ? draft.slug : slugFromName(draft.site.name) || draft.slug;
    void save("link", { slug: slug && validSlug(slug) ? slug : draft.slug });
  }

  /* ---------- 2. link ---------- */
  const [slugSt, setSlugSt] = useState<SlugSt>("idle");
  const [alternatives, setAlternatives] = useState<string[]>([]);
  const slugNow = useRef(draft.slug ?? "");
  const slugTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const slugValue = draft.slug ?? "";

  const runCheck = useCallback(async (v: string) => {
    const r = await checkSlug(v);
    if (slugNow.current !== v) return; // typed on since
    if (!r.ok) {
      setSlugSt("error");
      setAlternatives([]);
      return;
    }
    setSlugSt(r.state);
    setAlternatives(r.alternatives);
    if (r.state === "ok") say(`${v} is free`);
  }, [say]);

  const checkNow = useCallback(
    (v: string, wait: number) => {
      clearTimeout(slugTimer.current);
      slugNow.current = v;
      if (!v) return setSlugSt("idle");
      if (!validSlug(v)) return setSlugSt("invalid");
      setSlugSt("checking");
      slugTimer.current = setTimeout(() => void runCheck(v), wait);
    },
    [runCheck],
  );
  useEffect(() => () => clearTimeout(slugTimer.current), []);

  // Arriving on the link step: check what's there.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- asks the server whether the link is free
    if (step === "link") checkNow(draft.slug ?? "", 0);
    // on entering the step only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, moved]);

  function typeSlug(raw: string) {
    const v = cleanSlugInput(raw);
    setSlugTouched(true);
    setDraft((d) => ({ ...d, slug: v || null }));
    checkNow(v, 350);
  }
  function pickSlug(v: string) {
    setSlugTouched(true);
    setDraft((d) => ({ ...d, slug: v }));
    slugNow.current = v;
    setSlugSt("ok");
    setAlternatives([]);
    say(`${v} is yours`);
    focus("#nextBtn");
  }
  function submitLink() {
    if (slugSt !== "ok" || !draft.slug) return focus("#slugIn");
    void save("statuses");
  }

  /* ---------- 3. statuses ---------- */
  const tones = useMemo(() => tonesFor(draft.site.color), [draft.site.color]);
  const nameStatus = (kind: StatusKind, label: string) => setDraft((d) => ({ ...d, statuses: { ...d.statuses, [kind]: label } }));
  const resetStatus = (kind: StatusKind) => {
    if (!draft.statuses[kind].trim()) nameStatus(kind, DEFAULT_STATUSES.find((s) => s.kind === kind)!.label);
  };
  function toggleBacklog() {
    const hide = !draft.hideBacklog;
    edit({ hideBacklog: hide });
    notify(hide ? `${draft.statuses.backlog} is private now. Visitors won’t see it.` : `${draft.statuses.backlog} is back on the public page.`);
  }
  function submitStatuses() {
    const statuses = Object.fromEntries(
      DEFAULT_STATUSES.map((s) => [s.kind, draft.statuses[s.kind].trim() || s.label]),
    ) as Draft["statuses"];
    void save("sections", { statuses });
  }

  /* ---------- 4. sections ---------- */
  const [tab, setTab] = useState<Section>("roadmap");
  function toggleSection(id: Section) {
    const on = !draft.sections[id];
    if (!on && Object.values(draft.sections).filter(Boolean).length === 1) {
      return notify("Keep at least one part on. Your page needs something to show.");
    }
    edit({ sections: { ...draft.sections, [id]: on } });
    if (on) setTab(id);
    say(`${id[0].toUpperCase()}${id.slice(1)} ${on ? "is on your page" : "is off"}`);
  }
  function submitSections() {
    void save(draft.sections.roadmap ? "items" : "account");
  }

  /* ---------- 5. items ---------- */
  const [quick, setQuick] = useState<QuickRow[]>(() => {
    const own = draft.items.filter((i) => !i.sample).map(({ title, type, kind }) => ({ title, type, kind }));
    return [...own, ...[0, 1, 2].map(emptyRow)].slice(0, Math.max(3, own.length));
  });
  const [samples, setSamples] = useState(() => draft.items.some((i) => i.sample));
  const items: DraftItem[] = useMemo(
    () => [
      ...quick.filter((r) => r.title.trim()).map((r) => ({ ...r, title: r.title.trim(), sample: false })),
      ...(samples ? SAMPLE_ITEMS : []),
    ],
    [quick, samples],
  );
  const editRow = (k: number, patch: Partial<QuickRow>) => setQuick((rows) => rows.map((r, j) => (j === k ? { ...r, ...patch } : r)));
  function addRow() {
    setQuick((rows) => [...rows, emptyRow(rows.length)]);
    focus(`[data-qa="${quick.length}"]`);
  }
  function setSampleData(on: boolean) {
    setSamples(on);
    say(on ? "Added sample items, each marked Sample" : "Cleared the samples");
    focus(on ? "#clearSamples" : "#useSamples");
  }
  function submitItems() {
    void save("account", { items });
  }

  /* ---------- 6. account ---------- */
  const [account, setAccount] = useState<Account>({ phase: "pick", email: "", sentAt: 0, wait: 0 });
  const [finishing, setFinishing] = useState(false);
  function sent(email: string, sentAt: number) {
    setAccount({ phase: "sent", email, sentAt, wait: Math.max(0, Math.ceil((sentAt + 30_000 - Date.now()) / 1000)) });
    setMoved((n) => n + 1);
    setTimeout(() => document.getElementById("stepTitle")?.focus({ preventScroll: true }), 40);
  }
  function accountPhase(phase: Account["phase"]) {
    setAccount((a) => ({ ...a, phase, wait: Math.max(0, Math.ceil((a.sentAt + 30_000 - Date.now()) / 1000)) }));
    setMoved((n) => n + 1);
    setTimeout(() => {
      const el = phase === "pick" ? document.getElementById("email") : document.getElementById("stepTitle");
      el?.focus({ preventScroll: true });
    }, 40);
  }
  /** Signed in already: make the board now. */
  async function putLive() {
    if (!draftId || finishing) return;
    setFinishing(true);
    const r = await finishSignup(draftId);
    if (!r.ok) {
      setFinishing(false);
      if (r.field === "taken" || r.field === "reserved") {
        setNotice({ text: r.error, step: "link" });
        return go("link");
      }
      return notify(r.error);
    }
    window.location.assign(r.href);
  }

  /* ---------- the live preview ---------- */
  const itemsIdx = order.indexOf("items");
  const seenItems = itemsIdx < 0 || Math.max(order.indexOf(furthest), idx) >= itemsIdx;
  const statuses = DEFAULT_STATUSES.map((s) => ({
    kind: s.kind,
    label: draft.statuses[s.kind].trim() || s.label,
    description: s.description,
    color: data.live?.statuses.find((x) => x.kind === s.kind)?.color ?? tones[s.kind],
    hidden: s.kind === "backlog" && draft.hideBacklog,
  }));
  const liveItems = step === "items" ? items : draft.items;
  const preview: PreviewBrand = {
    name: draft.site.name,
    tagline: draft.site.tagline,
    logoUrl: draft.site.logoUrl,
    sections: draft.sections,
    statuses,
    items: seenItems ? liveItems.map((i) => ({ ...i, votes: 0 })) : "skeleton",
    approve: draft.whoCanPost === "approve",
  };
  // The preview follows the step: roadmap steps show the Roadmap tab.
  const shownTab: Section =
    (step === "website" || step === "link" || step === "statuses" || step === "items") && draft.sections.roadmap ? "roadmap" : tab;

  const slug = draft.slug || slugFromName(draft.site.name) || "yourproduct";
  const host = data.live?.host ?? `${slug}.${data.rootDomain}`;

  const submit = () => {
    if (step === "website") return submitWebsite();
    if (step === "link") return submitLink();
    if (step === "statuses") return submitStatuses();
    if (step === "sections") return submitSections();
    if (step === "items") return submitItems();
  };

  return {
    data,
    draftId,
    draft,
    edit,
    order,
    step,
    idx,
    moved,
    busy,
    errors,
    notice,
    toast,
    said,
    notify,
    say,
    back,
    submit,
    // website
    siteSt,
    web,
    setWeb: (v: string) => {
      setWeb(v);
      if (errors.url) setErrors((e) => ({ ...e, url: undefined }));
    },
    found,
    fetchSite,
    manual,
    upload,
    logoBusy,
    editSite,
    named,
    // link
    slugValue,
    slugSt,
    alternatives,
    typeSlug,
    pickSlug,
    // statuses
    tones,
    nameStatus,
    resetStatus,
    toggleBacklog,
    // sections
    toggleSection,
    setTab,
    // items
    quick,
    editRow,
    addRow,
    samples,
    setSampleData,
    items,
    // account
    account,
    sent,
    accountPhase,
    putLive,
    finishing,
    // preview
    preview,
    shownTab,
    host,
  };
}

export type Onboarding = ReturnType<typeof useOnboarding>;
