"use client";

import type { Matcher } from "@/lib/similar";
import type { DeclineTemplate } from "@/db/schema";
import { Avatar, AvatarStack } from "../Avatar";
import { buttonClass } from "../../ui/Button";
import { Icon, type IconName } from "../../ui/Icon";
import { LocalDate } from "../../ui/LocalDate";
import { Deco } from "../../ui/Shapes";
import { StatusGlyph } from "../../ui/StatusGlyph";
import { BugChip, DupChip, plural, StatusPill } from "./bits";
import { Step, type CommitStep, type Flow, type FlowKind } from "./Steps";
import { STATUS_META, type TriageData, type TriageRequest } from "./types";
import s from "./Triage.module.css";

type Move = "approve" | "review" | "reopen";
type Act = "accept" | "merge" | Move | "decline";

const ACT: Record<Act, { label: string; icon: IconName; tone: "green" | "violet" | "amber" | "blue" | "gray" | "orange" }> = {
  approve: { label: "Approve", icon: "check", tone: "blue" },
  accept: { label: "Accept", icon: "check", tone: "green" },
  merge: { label: "Merge", icon: "call_merge", tone: "violet" },
  review: { label: "Review", icon: "visibility", tone: "amber" },
  reopen: { label: "Back to New", icon: "undo", tone: "blue" },
  decline: { label: "Decline", icon: "close", tone: "gray" },
};

const AVAILABLE: Record<TriageRequest["status"], Act[]> = {
  pending: ["approve", "merge", "decline"],
  new: ["accept", "merge", "review", "decline"],
  review: ["accept", "merge", "reopen", "decline"],
  declined: ["reopen"],
  accepted: [],
  merged: [],
};

/** The selected request in full, with its decisions; or, while one is open, that decision's step. */
export function Pane({
  r,
  data,
  byId,
  m,
  position,
  flow,
  busy,
  templates,
  onTemplates,
  onOpen,
  onCancel,
  onCommit,
  onMove,
  onDelete,
  onBack,
}: {
  r: TriageRequest | null;
  data: TriageData;
  byId: Map<string, TriageRequest>;
  m: Matcher;
  position: { at: number; of: number } | null;
  flow: Flow | null;
  busy: boolean;
  templates: DeclineTemplate[];
  onTemplates: (list: DeclineTemplate[]) => void;
  onOpen: (kind: FlowKind, preset?: Flow["preset"]) => void;
  onCancel: () => void;
  onCommit: CommitStep;
  onMove: (r: TriageRequest, to: Move) => void;
  /** Asks first (it can't be undone), then deletes. */
  onDelete: (r: TriageRequest) => void;
  onBack: () => void;
}) {
  if (!r)
    return (
      <section className={s.pane} aria-label="Selected request">
        <div className={s.paneIn}>
          <p className={s.empty} style={{ margin: 24 }}>
            Nothing to show here.
          </p>
        </div>
      </section>
    );

  const meta = STATUS_META[r.status];
  const dup = r.dup ? (r.dup.kind === "item" ? data.items.find((i) => i.id === r.dup!.id) : byId.get(r.dup.id)) : undefined;

  return (
    <section className={`${s.pane} ${flow ? s.isStep : ""}`} aria-label="Selected request">
      <div className={`${s.paneIn} ${s.swap}`}>
        <div className={s.paneBack}>
          <button type="button" className={buttonClass("text")} onClick={onBack}>
            <Icon name="arrow_back" />
            Inbox
          </button>
          {position && position.at > 0 && (
            <span className={s.pos}>
              {position.at} of {position.of}
            </span>
          )}
        </div>

        <div className={s.hero} data-tone={meta.tone} data-morph="">
          <Deco shape={meta.shape} className={s.heroDeco} />
          <div className={s.pills}>
            <StatusPill status={r.status} onFill />
            {r.type === "bug" && <BugChip onFill />}
            {dup && <DupChip />}
          </div>
          <h2 className={s.title} id="pane-title" tabIndex={-1}>
            {r.title}
          </h2>
          <div className={s.by}>
            <span className={s.who}>
              <Avatar name={r.author} />
              <span>
                {r.author}
                <small title={r.created.long}>
                  Posted <LocalDate date={r.created} show="ago" />
                </small>
              </span>
            </span>
            <span className={`${s.votes} ${r.voters.length ? "" : s.noStack}`}>
              {r.voters.length > 0 && (
                <AvatarStack>
                  {r.voters.map((v, i) => (
                    <Avatar key={i} name={v} />
                  ))}
                </AvatarStack>
              )}
              <span>
                <b>{r.votes}</b> vote{r.votes === 1 ? "" : "s"}
              </span>
            </span>
          </div>
        </div>

        <div className={s.paneMain}>
          {flow ? (
            <Step key={flow.kind} flow={flow} r={r} data={data} byId={byId} m={m} busy={busy} templates={templates} onTemplates={onTemplates} onCancel={onCancel} onCommit={onCommit} />
          ) : (
            <>
              <div className={s.body}>
                {r.description && <p className={s.desc}>{r.description}</p>}
                <Outcome r={r} data={data} byId={byId} />
                {dup && r.dup && (
                  <div className={s.dupcard}>
                    <span className={s.ic}>
                      <Icon name="call_merge" />
                    </span>
                    <span>
                      <span className={s.k}>Possible duplicate</span>
                      <span className={s.v}>{dup.title}</span>
                      <span className={s.s}>
                        {r.dup.kind === "item"
                          ? `On the roadmap · ${data.statuses.find((x) => x.id === (dup as { statusId: string }).statusId)?.label ?? ""}`
                          : `Request · ${STATUS_META[(dup as TriageRequest).status].label}`}{" "}
                        · {plural(dup.votes, "vote")}
                      </span>
                    </span>
                    <button type="button" className={buttonClass("tonal", "sm")} onClick={() => onOpen("merge", { target: r.dup! })}>
                      Merge
                    </button>
                  </div>
                )}
                {r.reply && (
                  <div className={s.reply}>
                    <Avatar name={r.reply.by} size={32} />
                    <div className={s.bub}>
                      <small>{r.reply.by} replied</small>
                      {r.reply.text}
                    </div>
                  </div>
                )}
                <dl className={s.facts}>
                  <div>
                    <dt>Voters to tell</dt>
                    <dd>{r.votes}</dd>
                  </div>
                  <div>
                    <dt>Posted</dt>
                    <dd title={r.created.long}>{r.created.short}</dd>
                  </div>
                  <div>
                    <dt>Type</dt>
                    <dd>{r.type === "bug" ? "Bug report" : "Feature request"}</dd>
                  </div>
                </dl>
              </div>
              <div className={s.acts}>
                <div className={s.actsRow}>
                  {AVAILABLE[r.status].map((k) => {
                    const a = ACT[k];
                    const primary = k === "accept" || k === "approve";
                    return (
                      <button
                        key={k}
                        type="button"
                        className={buttonClass(primary ? "strong" : "tonal", "md", primary ? undefined : s.tone)}
                        data-tone={a.tone}
                        disabled={busy}
                        onClick={() => (k === "approve" || k === "review" || k === "reopen" ? onMove(r, k) : onOpen(k))}
                      >
                        <Icon name={a.icon} />
                        {a.label}
                      </button>
                    );
                  })}
                  <span className={s.grow} />
                  <button type="button" className={buttonClass("text")} disabled={busy} onClick={() => onOpen("edit")}>
                    <Icon name="edit" />
                    Edit
                  </button>
                  <button type="button" className={buttonClass("text")} disabled={busy} onClick={() => onDelete(r)}>
                    <Icon name="delete" />
                    Delete
                  </button>
                </div>
                <Hint r={r} />
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

function Hint({ r }: { r: TriageRequest }) {
  const [icon, text]: [IconName, string] =
    r.status === "pending"
      ? ["lock", "Only your team sees this until you approve it."]
      : r.status === "new" || r.status === "review"
        ? ["mail", `${plural(r.votes, "voter")} hear back, whatever you decide.`]
        : r.status === "accepted"
          ? ["mail", "Voters hear from you again when it ships."]
          : r.status === "declined"
            ? ["info", "Moving it back to New lets you decide again."]
            : ["undo", "Merged by mistake? Undo it from the snackbar right after."];
  return (
    <p className={s.hint}>
      <Icon name={icon} />
      <span>{text}</span>
    </p>
  );
}

/** Where a decided request went: the roadmap item, the reason it was declined, or the request it joined. */
function Outcome({ r, data, byId }: { r: TriageRequest; data: TriageData; byId: Map<string, TriageRequest> }) {
  if (r.status === "accepted" && r.itemId) {
    const item = data.items.find((i) => i.id === r.itemId);
    const st = item && data.statuses.find((x) => x.id === item.statusId);
    if (!item || !st) return null;
    return (
      <div className={s.outcome} data-tone={st.tone}>
        <span className={s.ic}>
          <StatusGlyph kind={st.kind} size={20} />
        </span>
        <span>
          <span className={s.k}>On the roadmap · {st.label}</span>
          <span className={s.v}>{item.title}</span>
          <span className={s.q}>{plural(item.votes, "vote")} there now. Voters hear from you when it ships.</span>
        </span>
      </div>
    );
  }
  if (r.status === "declined")
    return (
      <div className={s.outcome} data-tone="gray">
        <span className={s.ic}>
          <Icon name="close" />
        </span>
        <span>
          <span className={s.k}>Declined</span>
          <span className={s.q}>{r.declineReason || "Answered with a reason on the public page."}</span>
        </span>
      </div>
    );
  if (r.status === "merged" && r.mergedIntoId) {
    // Follow the chain: the request it joined may have joined another since.
    let t = byId.get(r.mergedIntoId);
    for (let guard = 0; t && t.status === "merged" && t.mergedIntoId && guard < 6; guard++) t = byId.get(t.mergedIntoId);
    if (!t) return null;
    return (
      <div className={s.outcome} data-tone="violet">
        <span className={s.ic}>
          <Icon name="call_merge" />
        </span>
        <span>
          <span className={s.k}>Merged into a request</span>
          <span className={s.v}>{t.title}</span>
          <span className={s.q}>Its votes count there now: {plural(t.votes, "vote")}.</span>
        </span>
      </div>
    );
  }
  return null;
}
