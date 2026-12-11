"use client";

import { useRef, useState } from "react";
import { changeRole, invite, removeMember, resendInvite, restoreInvite, restoreMember, revokeInvite, transferOwnership } from "@/app/admin/settings/actions";
import type { InviteRow, Member } from "@/lib/server/admin-settings";
import { Spinner } from "../../../setup/bits";
import { Button, iconButtonClass } from "../../../ui/Button";
import { useConfirm } from "../../../ui/ConfirmDialog";
import { Icon } from "../../../ui/Icon";
import { Menu, MenuItem, MenuSeparator } from "../../../ui/Menu";
import { Segmented } from "../../../ui/Segmented";
import { Avatar } from "../../Avatar";
import { daysLeft, plural } from "../model";
import { cx, Grp, Note, Row, settingsStyles as s, useSettings, useSnack } from "../parts";
import { useBoardId } from "@/components/admin/BoardPin";

const ROLE = {
  owner: ["Owner", "Everything, plus billing and deleting the board"],
  admin: ["Admin", "Everything except billing and deleting the board"],
  editor: ["Editor", "Triage requests, edit the roadmap, write the changelog"],
} as const;

const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/;

/** Team: who's on it (roles, remove), open invites (resend, cancel), invite people. Everything here happens at once. */
export function TeamSection() {
  const { data } = useSettings();
  const t = data.team;
  const canManage = data.role !== "editor";
  const n = t.members.length + t.invites.length;
  const free = data.plan === "free";

  return (
    <>
      <Grp title="Members">
        <Row>
          <div className={s.seats}>
            <b>{free ? `${n} of 5 teammates` : plural(n, "teammate")}</b>
            {!free && (
              <span className={s.chip} data-tone="green">
                No limit
              </span>
            )}
          </div>
          <Note icon="info" small className={s.mtS}>
            {data.mode === "self"
              ? "Your server, your rules: add as many people as you like."
              : free
                ? "The Free plan fits 5 people. Pro has no limit, and never charges per seat."
                : "Pro has no limit on teammates, and never charges per seat."}
          </Note>
        </Row>
        {t.members.map((m) => (
          <MemberRow key={m.userId} m={m} canManage={canManage} />
        ))}
        {t.invites.map((i) => (
          <InviteRowView key={i.id} i={i} canManage={canManage} />
        ))}
      </Grp>

      {canManage ? (
        <Grp title="Invite people">
          <Row>
            <InviteBox />
          </Row>
        </Grp>
      ) : (
        <Grp title="Invite people">
          <Row>
            <Note icon="lock">Admins and the owner can invite people and change roles.</Note>
          </Row>
        </Grp>
      )}

      <Grp title="Roles">
        <Row>
          <dl className={s.rolesDl}>
            {(["owner", "admin", "editor"] as const).map((r) => (
              <div key={r}>
                <dt>{ROLE[r][0]}</dt>
                <dd>{ROLE[r][1]}</dd>
              </div>
            ))}
          </dl>
        </Row>
      </Grp>
    </>
  );
}

function MemberRow({ m, canManage }: { m: Member; canManage: boolean }) {
  const boardId = useBoardId();
  const { isOwner } = useSettings();
  const snack = useSnack();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);

  const setRole = async (role: "admin" | "editor") => {
    if (role === m.role) return;
    setBusy(true);
    const r = await changeRole(boardId, m.userId, role);
    setBusy(false);
    if (!r.ok) return snack.show({ message: r.error });
    snack.show({
      message: `${m.name} is now ${role === "admin" ? "an Admin" : "an Editor"}.`,
      action: {
        label: "Undo",
        onClick: async () => {
          const u = await changeRole(boardId, m.userId, r.was);
          snack.show({ message: u.ok ? `${m.name} is ${r.was === "admin" ? "an Admin" : "an Editor"} again.` : u.error });
        },
      },
    });
  };

  const makeOwner = async () => {
    const ok = await confirm({
      title: `Make ${m.name} the owner?`,
      body: (
        <p>
          <b>{m.name}</b> gets billing and deleting the board, and you become an Admin. Only the new owner can hand it back.
        </p>
      ),
      confirmLabel: "Hand over ownership",
      confirmIcon: "shield_person",
      tone: "amber",
    });
    if (!ok) return;
    setBusy(true);
    const r = await transferOwnership(boardId, m.userId);
    setBusy(false);
    snack.show({ message: r.ok ? `${m.name} is the owner now. You’re an Admin.` : r.error });
  };

  const remove = async () => {
    const ok = await confirm({
      title: `Remove ${m.name}?`,
      body: `${m.name} loses access to the admin straight away. What they made stays.`,
      confirmLabel: "Remove",
      confirmIcon: "person_remove",
      destructive: true,
    });
    if (!ok) return;
    setBusy(true);
    const r = await removeMember(boardId, m.userId);
    setBusy(false);
    if (!r.ok) return snack.show({ message: r.error });
    snack.show({
      message: `${m.name} was removed from the team.`,
      action: {
        label: "Undo",
        onClick: async () => {
          const u = await restoreMember(boardId, r.undo);
          snack.show({ message: u.ok ? `${m.name} is back on the team.` : u.error });
        },
      },
    });
  };

  const editable = canManage && m.role !== "owner" && !m.you;
  return (
    <Row className={s.mem}>
      <Avatar name={m.name} image={m.image} size={40} />
      <span className={s.who}>
        <b>
          {m.name}
          {m.you ? " (you)" : ""}
        </b>
        <small>{m.email}</small>
      </span>
      {editable ? (
        <Menu
          label={`Role for ${m.name}`}
          trigger={(p) => (
            <button {...p} type="button" className={cx(s.roleBtn, "sl")} aria-label={`Role for ${m.name}: ${ROLE[m.role][0]}`} disabled={busy}>
              {ROLE[m.role][0]}
              <Icon name="expand_more" />
            </button>
          )}
        >
          {(["admin", "editor"] as const).map((r) => (
            <MenuItem key={r} icon={r === "admin" ? "shield_person" : "edit"} tone="green" checked={m.role === r} description={ROLE[r][1]} onSelect={() => void setRole(r)}>
              {ROLE[r][0]}
            </MenuItem>
          ))}
          {isOwner && (
            <>
              <MenuSeparator />
              <MenuItem icon="workspace_premium" tone="amber" description="Hand the board over; you become an Admin" onSelect={() => void makeOwner()}>
                Make owner
              </MenuItem>
            </>
          )}
        </Menu>
      ) : (
        <span className={cx(s.roleFixed, m.role !== "owner" && s.roleQuiet)}>{ROLE[m.role][0]}</span>
      )}
      <span className={s.memActs}>
        {busy ? (
          <Spinner />
        ) : (
          editable && (
            <button type="button" className={iconButtonClass()} aria-label={`Remove ${m.name} from the team`} title="Remove from the team" onClick={() => void remove()}>
              <Icon name="person_remove" />
            </button>
          )
        )}
      </span>
    </Row>
  );
}

function InviteRowView({ i, canManage }: { i: InviteRow; canManage: boolean }) {
  const boardId = useBoardId();
  const snack = useSnack();
  const [busy, setBusy] = useState(false);

  const resend = async () => {
    setBusy(true);
    const r = await resendInvite(boardId, i.id);
    setBusy(false);
    snack.show({ message: r.ok ? (r.logged ? `No email server yet, so the new link for ${r.email} is in the server log.` : `Sent a fresh invite to ${r.email}.`) : r.error });
  };
  const cancel = async () => {
    setBusy(true);
    const r = await revokeInvite(boardId, i.id);
    setBusy(false);
    if (!r.ok) return snack.show({ message: r.error });
    snack.show({
      message: `Cancelled the invite for ${i.email}. Its link stops working.`,
      action: {
        label: "Undo",
        onClick: async () => {
          const u = await restoreInvite(boardId, r.undo);
          snack.show({ message: u.ok ? `The invite for ${i.email} works again.` : u.error });
        },
      },
    });
  };

  const sent = new Date(i.sentAt);
  const sentText = sent.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return (
    <Row className={s.mem}>
      <span className={s.avInv} aria-hidden="true">
        <Icon name="mail" />
      </span>
      <span className={s.who}>
        <b>{i.email}</b>
        <small className={cx(i.expired && s.expired)}>
          {i.expired ? `Invited ${sentText} · expired, resend to try again` : `Invited ${sentText}${i.invitedBy ? ` by ${i.invitedBy}` : ""} · expires ${daysLeft(new Date(i.expiresAt), new Date())}`}
        </small>
      </span>
      <span className={cx(s.roleFixed, s.roleQuiet)}>{ROLE[i.role][0]}</span>
      <span className={s.memActs}>
        {busy ? (
          <Spinner />
        ) : (
          canManage && (
            <>
              <button type="button" className={iconButtonClass()} aria-label={`Send the invite for ${i.email} again`} title="Resend" onClick={() => void resend()}>
                <Icon name="send" />
              </button>
              <button type="button" className={iconButtonClass()} aria-label={`Cancel the invite for ${i.email}`} title="Cancel invite" onClick={() => void cancel()}>
                <Icon name="close" />
              </button>
            </>
          )
        )}
      </span>
    </Row>
  );
}

/** Email chips (Enter, comma or space adds one), the role, Send. Invites go out right away, before any Save. */
function InviteBox() {
  const boardId = useBoardId();
  const snack = useSnack();
  const [chips, setChips] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [role, setRole] = useState<"editor" | "admin">("editor");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const take = (raw: string) => {
    const parts = raw
      .split(/[\s,;]+/)
      .map((x) => x.trim().replace(/^<|>$/g, ""))
      .filter(Boolean);
    if (!parts.length) return true;
    const bad = parts.find((p) => !EMAIL.test(p));
    if (bad) {
      setErr(`“${bad}” doesn’t look like an email address.`);
      return false;
    }
    setChips((c) => [...new Set([...c, ...parts.map((p) => p.toLowerCase())])]);
    setErr("");
    return true;
  };

  const send = async () => {
    const pending = text.trim();
    let list = chips;
    if (pending) {
      if (!take(pending)) return;
      list = [...new Set([...chips, ...pending.split(/[\s,;]+/).filter(Boolean).map((p) => p.toLowerCase())])];
      setText("");
    }
    if (!list.length) {
      setErr("Type an email first.");
      return input.current?.focus();
    }
    setBusy(true);
    const r = await invite(boardId, { emails: list, role });
    setBusy(false);
    if (!r.ok) {
      setErr(r.error);
      return;
    }
    setChips([]);
    setErr("");
    snack.show({
      message: r.logged
        ? `No email server yet, so the invite ${r.sent.length === 1 ? "link is" : "links are"} in the server log.`
        : r.sent.length === 1
          ? `Invite sent to ${r.sent[0]}.`
          : `${r.sent.length} invites sent.`,
    });
  };

  return (
    <>
      <div className={s.chipbox} aria-invalid={!!err || undefined} onClick={() => input.current?.focus()}>
        {chips.map((c) => (
          <span key={c} className={s.echip}>
            <span>{c}</span>
            <button type="button" className={s.echipX} aria-label={`Remove ${c}`} onClick={() => setChips((l) => l.filter((x) => x !== c))}>
              <Icon name="close" />
            </button>
          </span>
        ))}
        <input
          ref={input}
          type="text"
          inputMode="email"
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="off"
          placeholder={chips.length ? "Add another" : "sam@harbor.app, alex@harbor.app"}
          aria-label="Teammate emails"
          aria-describedby="inv-note"
          value={text}
          disabled={busy}
          onChange={(e) => {
            const v = e.target.value;
            if (/[,;\s]$/.test(v) && v.trim()) {
              if (take(v)) setText("");
              else setText(v);
            } else {
              setText(v);
              if (err) setErr("");
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (text.trim()) {
                if (take(text)) setText("");
              } else if (chips.length) void send();
            } else if (e.key === "Backspace" && !text && chips.length) {
              setChips((l) => l.slice(0, -1));
            }
          }}
          onPaste={(e) => {
            const v = e.clipboardData.getData("text");
            if (/[,;\s]/.test(v.trim())) {
              e.preventDefault();
              take(v);
            }
          }}
        />
      </div>
      <div className={s.invFoot}>
        <span className={s.invRole}>
          <span aria-hidden="true">Join as</span>
          <Segmented
            label="Role for new teammates"
            options={[
              { value: "editor", label: "Editor" },
              { value: "admin", label: "Admin" },
            ]}
            value={role}
            onChange={setRole}
          />
        </span>
        <Button variant="filled" onClick={() => void send()} disabled={busy || (!chips.length && !text.trim())} aria-busy={busy || undefined}>
          {busy ? <Spinner /> : <Icon name="send" />}
          {chips.length > 1 ? `Send ${chips.length} invites` : "Send invite"}
        </Button>
      </div>
      <Note icon={err ? "error" : "mail"} small className={cx(s.mt, err && s.supErr)} id="inv-note">
        {err || "Press Enter after each email. Invites go out right away, even before you save. Links work for 7 days."}
      </Note>
    </>
  );
}
