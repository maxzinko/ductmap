"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createAgentKey, revokeAgentKey } from "@/app/admin/settings/actions";
import type { AgentKeyRow } from "@/lib/server/agents";
import { REPO } from "@/components/site/links";
import { useBoardId } from "@/components/admin/BoardPin";
import { CopyButton, Field, Spinner } from "../../../setup/bits";
import { Button, iconButtonClass } from "../../../ui/Button";
import { useConfirm } from "../../../ui/ConfirmDialog";
import { Icon } from "../../../ui/Icon";
import { plural } from "../model";
import { cx, Grp, Line, Note, RadioCard, Row, settingsStyles as s, TonalDialog, useSettings, useSnack } from "../parts";

type Scope = "read" | "write";

const SCOPE: Record<Scope, { label: string; say: string }> = {
  read: { label: "Read only", say: "Looks at the roadmap, requests and changelog. Can’t change anything." },
  write: { label: "Read and write", say: "Also triages requests, moves items, and drafts and publishes posts. Emails go out as they do from here." },
};

const DOCS = `${REPO}/blob/main/docs/agents.md`;
const PLACEHOLDER = "dm_live_…";

/** The copy-paste setup for each client, with this instance's address and the key (or a placeholder). */
function snippets(url: string, key: string) {
  return {
    claudeCode: `claude mcp add --transport http ductmap ${url} --header "Authorization: Bearer ${key}"`,
    cursor: JSON.stringify({ mcpServers: { ductmap: { url, headers: { Authorization: `Bearer ${key}` } } } }, null, 2),
    desktop: JSON.stringify(
      { mcpServers: { ductmap: { command: "npx", args: ["-y", "mcp-remote", url, "--header", "Authorization:${AUTH_HEADER}"], env: { AUTH_HEADER: `Bearer ${key}` } } } },
      null,
      2,
    ),
  };
}

function Snippet({ text, label, block, wide }: { text: string; label: string; block?: boolean; wide?: boolean }) {
  return (
    <div className={cx(s.snippet, block && s.snipBlock, wide && s.snipWide)}>
      <code tabIndex={block ? 0 : undefined} aria-label={label}>
        {text}
      </code>
      <CopyButton text={text} />
    </div>
  );
}

/** "3 min ago", "2 days ago", or a date. Worked out in the browser after it loads, so the server never guesses the time zone. */
function useAgo() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const t = setInterval(tick, 60_000);
    return () => clearInterval(t);
  }, []);
  return (iso: string) => {
    const at = new Date(iso);
    if (now === null) return at.toISOString().slice(0, 10);
    const min = Math.max(0, Math.round((now - at.getTime()) / 60_000));
    if (min < 1) return "just now";
    if (min < 60) return `${min} min ago`;
    const h = Math.round(min / 60);
    if (h < 24) return `${h} ${h === 1 ? "hour" : "hours"} ago`;
    const d = Math.round(h / 24);
    if (d < 30) return `${d} ${d === 1 ? "day" : "days"} ago`;
    return at.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  };
}

/**
 * AI agents (Settings): API keys for the MCP server, and how to connect an assistant with one. Making and revoking
 * keys happens at once, like the team. Owners and admins manage keys; editors see the list.
 */
export function AgentsSection() {
  const boardId = useBoardId();
  const router = useRouter();
  const { data } = useSettings();
  const snack = useSnack();
  const confirm = useConfirm();
  const canManage = data.role !== "editor";
  const url = data.agents.url;

  // What changed here since the page loaded, until the refreshed data arrives.
  const [added, setAdded] = useState<AgentKeyRow[]>([]);
  const [gone, setGone] = useState<string[]>([]);
  const keys = [...added.filter((a) => !data.agents.keys.some((k) => k.id === a.id)), ...data.agents.keys].filter((k) => !gone.includes(k.id));

  const [name, setName] = useState("");
  const [scope, setScope] = useState<Scope>("write");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ key: string; row: AgentKeyRow } | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  const ago = useAgo();

  const create = async () => {
    if (!name.trim()) {
      setErr("Give the key a name, like the assistant that will use it.");
      return;
    }
    setBusy(true);
    const r = await createAgentKey(boardId, { name, scope });
    setBusy(false);
    if (!r.ok) {
      setErr(r.error);
      return;
    }
    setErr("");
    setName("");
    setAdded((l) => [r.row, ...l]);
    setMade({ key: r.key, row: r.row });
    router.refresh();
  };

  const revoke = async (k: AgentKeyRow) => {
    const ok = await confirm({
      title: `Revoke “${k.name}”?`,
      body: "Any assistant using this key is refused from its next request. You can’t undo this, but you can make a new key at any time.",
      confirmLabel: "Revoke key",
      confirmIcon: "key_off",
      destructive: true,
    });
    if (!ok) return;
    setRevoking(k.id);
    const r = await revokeAgentKey(boardId, k.id);
    setRevoking(null);
    if (!r.ok) return snack.show({ message: r.error });
    setGone((l) => [...l, k.id]);
    snack.show({ message: `Revoked “${r.name}”. It stopped working just now.` });
    router.refresh();
  };

  const shown = snippets(url, PLACEHOLDER);

  return (
    <>
      <Grp
        title="Keys"
        chip={
          keys.length > 0 && (
            <span className={s.chip} data-tone="amber">
              {plural(keys.length, "key")}
            </span>
          )
        }
        hint="Each key works on this board only. It stops working when you revoke it, or for good when the person who made it is removed from the team."
      >
        {keys.length ? (
          keys.map((k) => (
            <Row key={k.id} className={s.mem}>
              <span className={s.avInv} aria-hidden="true">
                <Icon name="key" />
              </span>
              <span className={s.who}>
                <b>{k.name}</b>
                <small className={s.keyMeta} suppressHydrationWarning>
                  <span className={s.keyPrefix}>{k.prefix}…</span> · {k.lastUsedAt ? `Last used ${ago(k.lastUsedAt)}` : "Never used"} · Made{" "}
                  {k.createdBy ? `by ${k.createdBy.split(/\s+/)[0]} ` : ""}
                  {ago(k.createdAt)}
                </small>
              </span>
              <span className={cx(s.roleFixed, k.scope === "read" && s.roleQuiet)}>{SCOPE[k.scope].label}</span>
              <span className={s.memActs}>
                {revoking === k.id ? (
                  <Spinner />
                ) : (
                  canManage && (
                    <button type="button" className={iconButtonClass()} aria-label={`Revoke the key “${k.name}”`} title="Revoke" onClick={() => void revoke(k)}>
                      <Icon name="key_off" />
                    </button>
                  )
                )}
              </span>
            </Row>
          ))
        ) : (
          <Row>
            <Note icon="smart_toy">No keys yet. {canManage ? "Make one below to connect an assistant." : "An admin or the owner can make one."}</Note>
          </Row>
        )}
      </Grp>

      <Grp title="New key">
        {canManage ? (
          <>
            <Row>
              <Field
                id="agent-key-name"
                label="Name"
                placeholder="Claude"
                value={name}
                maxLength={40}
                error={err || null}
                sup="Shown in the history next to everything the assistant does."
                onChange={(e) => {
                  setName(e.target.value);
                  if (err) setErr("");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void create();
                }}
              />
            </Row>
            <Row>
              <div role="radiogroup" aria-label="What the key can do" className={s.rcGrid}>
                {(["write", "read"] as const).map((v) => (
                  <RadioCard key={v} checked={scope === v} onSelect={() => setScope(v)} icon={v === "write" ? "edit" : "visibility"} title={SCOPE[v].label} sub={SCOPE[v].say} />
                ))}
              </div>
            </Row>
            <Row>
              <div className={s.agentFoot}>
                <Button variant="filled" onClick={() => void create()} disabled={busy} aria-busy={busy || undefined}>
                  {busy ? <Spinner /> : <Icon name="add" />}
                  Make key
                </Button>
                <small>You see the key once, right after you make it.</small>
              </div>
            </Row>
          </>
        ) : (
          <Row>
            <Note icon="lock">Admins and the owner can make and revoke keys.</Note>
          </Row>
        )}
      </Grp>

      <Grp
        title="Connect an assistant"
        hint={
          <>
            Any assistant that speaks MCP can connect. Put your key where it says <span className={s.keyPrefix}>{PLACEHOLDER}</span>.{" "}
            <a href={DOCS} target="_blank" rel="noreferrer">
              Setup guide
            </a>
          </>
        }
      >
        <Row>
          <Line id="mcp-url" title="Server address" sub="Streamable HTTP, with the key in an Authorization header." />
          <Snippet text={url} label="MCP server address" />
        </Row>
        <Row>
          <Line id="mcp-cc" title="Claude Code" sub="Run this in a terminal." />
          <Snippet text={shown.claudeCode} label="Claude Code command" wide />
        </Row>
        <Row>
          <Line id="mcp-cursor" title="Cursor" sub="Add this to .cursor/mcp.json in a project, or ~/.cursor/mcp.json for all of them." />
          <Snippet text={shown.cursor} label="Cursor settings" block />
        </Row>
        <Row>
          <Line id="mcp-desktop" title="Claude Desktop and other apps" sub="Through mcp-remote, in claude_desktop_config.json or the app’s MCP settings. Needs Node.js." />
          <Snippet text={shown.desktop} label="Claude Desktop settings" block />
        </Row>
        <Row>
          <Note icon="info" small>
            ChatGPT and claude.ai connectors that sign in with OAuth can’t use a key yet. Sign-in for them is on the way.
          </Note>
        </Row>
      </Grp>

      <NewKeyDialog made={made} url={url} onClose={() => setMade(null)} />
    </>
  );
}

/** Shows a new key once, with the Claude Code command ready to paste. */
function NewKeyDialog({ made, url, onClose }: { made: { key: string; row: AgentKeyRow } | null; url: string; onClose: () => void }) {
  const [last, setLast] = useState(made);
  if (made && made !== last) setLast(made);
  const shown = last ?? made;
  return (
    <TonalDialog
      open={!!made}
      onClose={onClose}
      tone="amber"
      title="Copy your new key"
      body={shown ? `This is the only time “${shown.row.name}” is shown. Keep it somewhere safe, like a password manager. Anyone with it can ${shown.row.scope === "write" ? "change" : "read"} your board.` : null}
      foot={
        <Button variant="filled" onClick={onClose}>
          <Icon name="check" />
          I’ve copied it
        </Button>
      }
    >
      {shown && (
        <div className={s.newKey}>
          <Snippet text={shown.key} label="Your new API key" />
          <p className={s.sup}>For Claude Code, run:</p>
          <Snippet text={snippets(url, shown.key).claudeCode} label="Claude Code command with your key" wide />
        </div>
      )}
    </TonalDialog>
  );
}
