"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { saveSettings } from "@/app/admin/settings/actions";
import type { SettingsData } from "@/lib/server/admin-settings";
import { brandScopeCss } from "../../setup/brand";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { useSnackbar } from "../../ui/Snackbar";
import { FOUNDING, PAID, periodPrice } from "@/lib/pricing";
import { adminPageStyles } from "../AdminPage";
import { changeCount, dirtySections, joinAnd, patchOf, plural, type SectionId, type Work } from "./model";
import { cx, Note, SECTION, SettingsContext, Shp, TonalDialog, type Ctx } from "./parts";
import { AiSection, IntegrationsSection, SmtpSection } from "./sections/Extras";
import { ChangelogSection } from "./sections/Changelog";
import { DataSection } from "./sections/Data";
import { DomainSection } from "./sections/Domain";
import { GeneralSection } from "./sections/General";
import { RequestsSection } from "./sections/Requests";
import { RoadmapSection } from "./sections/Roadmap";
import { TeamSection } from "./sections/Team";
import { AgentsSection } from "./sections/Agents";
import { BillingSection } from "./sections/Billing";
import s from "./Settings.module.css";
import { useBoardId } from "@/components/admin/BoardPin";

const BODY: Partial<Record<SectionId, () => ReactNode>> = {
  general: () => <GeneralSection />,
  roadmap: () => <RoadmapSection />,
  requests: () => <RequestsSection />,
  changelog: () => <ChangelogSection />,
  domain: () => <DomainSection />,
  team: () => <TeamSection />,
  agents: () => <AgentsSection />,
  integrations: () => <IntegrationsSection />,
  ai: () => <AiSection />,
  billing: () => <BillingSection />,
  smtp: () => <SmtpSection />,
  data: () => <DataSection />,
};

/** Sections whose changes happen at once and check the role themselves, so editors see them as they are. */
const ACTS_AT_ONCE = new Set<SectionId>(["domain", "team", "agents", "billing", "data"]);

/** #areas and #emails open a section scrolled to a card; #statuses and #email are older names. */
const ANCHOR: Record<string, SectionId> = { areas: "roadmap", statuses: "roadmap", emails: "changelog", email: "smtp" };
const CARD = new Set(["areas", "emails"]);

function readHash(): string {
  try {
    return decodeURIComponent(location.hash.slice(1));
  } catch {
    return "";
  }
}

/**
 * Settings (prototypes/34-admin-settings.html). A side rail of sections (on phones a list, then the section), and a
 * Save bar: changes wait in a working copy until Save, across sections; the rail marks sections with unsaved
 * changes, and leaving Settings with any asks first. Team actions, uploads, tests and deleting the board happen at
 * once. Editors see everything read-only.
 */
export function SettingsScreen({ data }: { data: SettingsData }) {
  const boardId = useBoardId();
  const router = useRouter();
  const snack = useSnackbar();
  const order = useMemo<SectionId[]>(
    () => [
      "general",
      "roadmap",
      "requests",
      "changelog",
      "domain",
      "team",
      "agents",
      "integrations",
      "ai",
      ...(data.mode === "self" ? (["smtp"] as const) : []),
      ...(data.billing ? (["billing"] as const) : []),
      "data",
    ],
    [data.mode, data.billing],
  );

  const [saved, setSaved] = useState<Work>(data.saved);
  const [work, setWork] = useState<Work>(data.saved);
  const [busy, setBusy] = useState(false);
  const [sec, setSec] = useState<SectionId | null>("general");
  const [narrow, setNarrow] = useState(false);
  const [entered, setEntered] = useState(false);

  const readOnly = data.role === "editor";
  const n = changeCount(work, saved);
  const dirty = dirtySections(work, saved, order);

  const edit = useCallback((fn: (w: Work) => void) => {
    setWork((w) => {
      const next = structuredClone(w);
      fn(next);
      return next;
    });
  }, []);

  /* ---------- routing: #<section>, #areas, #emails ---------- */
  const fromHash = useCallback((): SectionId | null => {
    const h = readHash();
    const id = (ANCHOR[h] ?? h) as SectionId;
    return order.includes(id) ? id : null;
  }, [order]);

  const toCard = useCallback((smooth: boolean) => {
    const h = readHash();
    if (!CARD.has(h)) return;
    requestAnimationFrame(() => {
      const el = document.getElementById(`grp-${h}`);
      if (!el) return;
      el.scrollIntoView({ behavior: smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto", block: "start" });
      document.getElementById(`h-${h}`)?.focus({ preventScroll: true });
    });
  }, []);

  useLayoutEffect(() => {
    const mq = matchMedia("(max-width: 900px)");
    const sync = () => setNarrow(mq.matches);
    sync();
    const first = fromHash();
    // The hash is only known in the browser.
    setSec(first ?? (mq.matches ? null : "general"));
    mq.addEventListener("change", sync);
    const pop = () => {
      setSec(fromHash() ?? (mq.matches ? null : "general"));
      setEntered(true);
      toCard(true);
    };
    addEventListener("popstate", pop);
    return () => {
      mq.removeEventListener("change", sync);
      removeEventListener("popstate", pop);
    };
  }, [fromHash, toCard]);

  useEffect(() => {
    if (fromHash()) toCard(false);
    // only on the first load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shown: SectionId | null = sec ?? (narrow ? null : "general");

  const go = useCallback(
    (id: SectionId | null) => {
      const url = id ? `#${id}` : location.pathname + location.search;
      if (id ? location.hash !== `#${id}` : !!location.hash) history.pushState(null, "", url);
      setSec(id);
      setEntered(true);
      window.scrollTo({ top: 0 });
      requestAnimationFrame(() => {
        const h = document.getElementById(id ? `h-${id}` : "settings-h");
        if (h && !document.activeElement?.closest("nav")) h.focus({ preventScroll: true });
      });
    },
    [],
  );

  /* ---------- save / discard ---------- */
  const save = useCallback(async (): Promise<boolean> => {
    if (busy) return false;
    const count = changeCount(work, saved);
    setBusy(true);
    const res = await saveSettings(boardId, patchOf(work, saved));
    setBusy(false);
    if (!res.ok) {
      snack.show({ message: res.error });
      return false;
    }
    setSaved(res.saved);
    setWork(res.saved);
    snack.show({ message: count === 1 ? "Saved. Visitors see the change now." : `Saved ${count} changes. Visitors see them now.` });
    return true;
  }, [busy, work, saved, snack, boardId]);

  const discard = useCallback(() => {
    const snap = work;
    setWork(saved);
    snack.show({
      message: "Changes discarded.",
      action: {
        label: "Undo",
        onClick: () => {
          setWork(snap);
          snack.show({ message: "Your changes are back. They’re not saved yet." });
        },
      },
    });
  }, [work, saved, snack]);

  /* ---------- leaving with unsaved changes: save, discard or stay ---------- */
  const [leaving, setLeaving] = useState<string | null>(null);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const letGo = useRef(false);
  useEffect(() => {
    if (!n) return;
    document.body.dataset.savebar = "";
    const unload = (e: BeforeUnloadEvent) => {
      if (!letGo.current) e.preventDefault();
    };
    const click = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || letGo.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname === location.pathname) return;
      e.preventDefault();
      e.stopPropagation();
      setLeaving(url.pathname + url.search + url.hash);
      setLeaveOpen(true);
    };
    addEventListener("beforeunload", unload);
    document.addEventListener("click", click, true);
    return () => {
      delete document.body.dataset.savebar;
      removeEventListener("beforeunload", unload);
      document.removeEventListener("click", click, true);
    };
  }, [n]);
  const leave = async (how: "save" | "discard") => {
    if (how === "save" && !(await save())) return;
    letGo.current = true;
    setLeaveOpen(false);
    if (leaving) router.push(leaving);
  };

  const billing = !!data.billing;
  const upsell = useCallback(
    (what: string) =>
      billing
        ? snack.show({ message: `${what} comes with Pro.`, action: { label: "See plans", onClick: () => go("billing") } })
        : snack.show({ message: `${what} comes with Pro, which is on the way.` }),
    [snack, billing, go],
  );

  // Back from Stripe Checkout (/api/stripe/return): say so once, and take ?checkout off the address so a reload
  // doesn't repeat it. "pending": the payment is still processing, and the webhook finishes it.
  useEffect(() => {
    const checkout = new URLSearchParams(location.search).get("checkout");
    if (!checkout) return;
    history.replaceState(history.state, "", location.pathname + location.hash);
    if (checkout === "done" && data.billing?.state === "paying") {
      snack.show({ message: data.billing.subscription?.founding ? "Welcome to Pro. Thanks for backing Ductmap early." : "Welcome to Pro." });
    } else if (checkout === "pending" || checkout === "done") {
      snack.show({ message: "Payment is processing. Your plan updates in a minute." });
    }
    // only on the first load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ctx: Ctx = { data, work, saved, edit, readOnly, isOwner: data.role === "owner", go, upsell };
  const brandCss = useMemo(() => brandScopeCss(work.general.color), [work.general.color]);
  const foot = data.mode === "self" ? (
    <>
      <b>Self-hosted</b> · Ductmap {data.version}, AGPL-3.0
    </>
  ) : data.billing?.state === "trial" ? (
    <>
      You’re on the <b>Pro trial</b>, {plural(data.billing.trial?.daysLeft ?? 0, "day")} left.{" "}
      <button type="button" className={s.linkish} onClick={() => go("billing")}>
        Keep Pro
      </button>
    </>
  ) : (data.billing ? data.billing.state === "paying" || data.billing.state === "comped" : data.plan === "paid") ? (
    <>
      You’re on <b>Pro</b>.
    </>
  ) : (
    <>
      You’re on <b>Free</b>.
      {billing && (
        <>
          {" "}
          <button type="button" className={s.linkish} onClick={() => go("billing")}>
            See what Pro adds
          </button>
        </>
      )}
    </>
  );

  const section = (id: SectionId, tag: "h1" | "h2") => {
    const m = SECTION[id];
    const lede = id === "domain" && data.mode === "self" ? "Where your public page lives. On your own server, your server decides." : m.lede;
    return (
      <section key={id} className={cx(entered && s.enter)} aria-labelledby={`h-${id}`}>
        <header className={s.secHd}>
          <Shp shape={m.shape} icon={m.icon} tone={m.tone} />
          <div>
            {tag === "h1" ? (
              <h1 id={`h-${id}`} tabIndex={-1}>
                {m.name}
              </h1>
            ) : (
              <h2 id={`h-${id}`} tabIndex={-1}>
                {m.name}
              </h2>
            )}
            <p className={s.lede}>{lede}</p>
          </div>
        </header>
        {readOnly && !ACTS_AT_ONCE.has(id) && (
          <Note icon="lock" kind="info" small className={s.ro}>
            You can look around. Only admins and the owner can change settings.
          </Note>
        )}
        <fieldset className={s.fieldset} disabled={readOnly && !ACTS_AT_ONCE.has(id)}>
          {BODY[id]?.()}
        </fieldset>
      </section>
    );
  };

  const dot = (id: SectionId) => dirty.includes(id) && <span className={s.dirty} title="Unsaved changes" />;

  let body: ReactNode;
  if (narrow && !shown) {
    body = (
      <div className={s.content}>
        <div className={s.listHead}>
          <h1 id="settings-h" tabIndex={-1}>
            Settings
          </h1>
          <p>{foot}</p>
        </div>
        <ul className={s.plist}>
          {order.map((id) => {
            const m = SECTION[id];
            return (
              <li key={id}>
                <button type="button" className={cx(s.pl, "sl")} onClick={() => go(id)}>
                  <Shp shape={m.shape} icon={m.icon} tone={m.tone} />
                  <span>
                    <b>
                      {m.name}
                      {dot(id)}
                    </b>
                    <small>{summary(id, work, data)}</small>
                  </span>
                  <Icon name="chevron_right" />
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    );
  } else if (narrow && shown) {
    body = (
      <div className={s.content}>
        <div className={s.backbar}>
          <Button variant="text" onClick={() => go(null)}>
            <Icon name="arrow_back" />
            Settings
          </Button>
        </div>
        {section(shown, "h1")}
      </div>
    );
  } else {
    body = (
      <div className={s.lay}>
        <nav className={s.navd} aria-label="Settings sections">
          <h1 className={s.navdH} id="settings-h" tabIndex={-1}>
            Settings
          </h1>
          <ul>
            {order.map((id) => {
              const m = SECTION[id];
              return (
                <li key={id}>
                  <a
                    className={cx(s.ni, "sl")}
                    href={`#${id}`}
                    aria-current={id === shown ? "page" : undefined}
                    onClick={(e) => {
                      e.preventDefault();
                      go(id);
                    }}
                  >
                    <Shp shape={m.shape} icon={m.icon} tone={m.tone} />
                    <span className={s.niL}>{m.name}</span>
                    {dot(id)}
                    {dirty.includes(id) && <span className="sr">, unsaved changes</span>}
                  </a>
                </li>
              );
            })}
          </ul>
          <p className={s.navdFoot}>{foot}</p>
        </nav>
        <div className={s.content}>{shown && section(shown, "h2")}</div>
      </div>
    );
  }

  return (
    <SettingsContext value={ctx}>
      <style>{brandCss}</style>
      <div className={cx(adminPageStyles.page, s.screen)}>{body}</div>
      <div className={cx(s.savebar, n > 0 && s.show)} role="region" aria-label="Unsaved changes" aria-hidden={n === 0 || undefined} inert={n === 0 || undefined}>
        <Icon name="edit_note" className={s.sbIc} />
        <div className={s.sbT} aria-live="polite">
          <span>{plural(n, "unsaved change")}</span>
          <small>In {dirty.length <= 2 ? joinAnd(dirty.map((d) => SECTION[d].name)) : `${dirty.length} sections`}. Nothing goes live until you save.</small>
        </div>
        <Button variant="text" className={s.sbDiscard} onClick={discard} disabled={busy}>
          Discard
        </Button>
        <Button variant="filled" onClick={() => void save()} disabled={busy} aria-busy={busy || undefined}>
          <Icon name="check" />
          Save
        </Button>
      </div>
      <TonalDialog
        open={leaveOpen}
        onClose={() => setLeaveOpen(false)}
        title="Save your changes?"
        body={`You have ${plural(n, "unsaved change")} in ${joinAnd(dirty.map((d) => SECTION[d].name))}. Save them before you leave Settings, or they’re lost.`}
        foot={
          <>
            <Button variant="text" onClick={() => setLeaveOpen(false)} style={{ marginRight: "auto" }}>
              Keep editing
            </Button>
            <Button variant="outlined" onClick={() => void leave("discard")}>
              Discard
            </Button>
            <Button variant="filled" onClick={() => void leave("save")} disabled={busy}>
              <Icon name="check" />
              Save and leave
            </Button>
          </>
        }
      />
    </SettingsContext>
  );
}

/** One line under each section in the phone list. */
function summary(id: SectionId, w: Work, d: SettingsData): string {
  switch (id) {
    case "general":
      return `${w.general.name.trim() || "Untitled"} · ${w.general.color}`;
    case "roadmap": {
      const vis = w.statuses.filter((x) => !x.hidden).map((x) => x.label);
      const hid = w.statuses.length - vis.length;
      return `${vis.join(" · ") || "All hidden"}${hid ? ` · ${hid} hidden` : ""}${w.areas.show ? "" : " · Areas hidden"}`;
    }
    case "requests":
      return `${w.requests.whoCanPost === "verified" ? "Anyone with a verified email" : "Posts need approval"} · ${plural(w.requests.declineTemplates.length, "decline reason")}`;
    case "changelog":
      return `${w.changelog.digest === "instant" ? "Instant" : "Weekly"} digest · ${w.changelog.emailFooter === "links" ? "Footer with your links" : "Minimal footer"}`;
    case "domain":
      return d.domain?.custom && d.domain.custom.status !== "live" ? `${d.host} · ${d.domain.custom.host} waiting` : d.host;
    case "team":
      return `${plural(d.team.members.length + d.team.invites.length, "teammate")}${d.plan === "free" ? " of 5" : " · no limit"}`;
    case "agents":
      return d.agents.keys.length ? plural(d.agents.keys.length, "API key") : "No keys yet";
    case "integrations":
      return "Coming later";
    case "ai":
      return !w.ai.on ? "Off" : d.mode === "self" && !d.gemini.source && !w.ai.key ? "On · needs an API key" : "On";
    case "smtp":
      return d.smtp?.env ? `${d.smtp.env.host} · from .env` : w.smtp?.host || "Not set up yet";
    case "billing":
      return billingSummary(d);
    case "data":
      return "Export or delete";
    default:
      return "";
  }
}

function billingSummary(d: SettingsData): string {
  const b = d.billing;
  if (!b) return "";
  if (b.state === "comped") return "Pro · on the house";
  if (b.state === "paying") return `Pro${b.subscription?.period ? ` · ${b.subscription.period}` : ""}`;
  if (b.state === "trial") return `Pro trial · ${plural(b.trial?.daysLeft ?? 0, "day")} left`;
  return `Free · Pro ${periodPrice(b.foundingOpen ? FOUNDING : PAID, "monthly")}`;
}
