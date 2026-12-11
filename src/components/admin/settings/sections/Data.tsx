"use client";

import { useState } from "react";
import { deleteBoard } from "@/app/admin/settings/actions";
import { Code, Field, Spinner } from "../../../setup/bits";
import { Button, buttonClass } from "../../../ui/Button";
import { Icon } from "../../../ui/Icon";
import { plural } from "../model";
import { Grp, Line, Note, Row, settingsStyles as s, Shp, TonalDialog, useSettings } from "../parts";
import { useBoardId } from "@/components/admin/BoardPin";
import { CONTACT_EMAIL } from "@/components/site/links";

/** Data: export everything (JSON, now), import (later), delete the board (owner only, typed confirmation). */
export function DataSection() {
  const boardId = useBoardId();
  const { data, isOwner } = useSettings();
  const canExport = data.role !== "editor";
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const slug = data.board.slug;
  const match = typed.trim().toLowerCase() === slug.toLowerCase();

  const go = async () => {
    if (!match || busy) return;
    setBusy(true);
    setError("");
    const r = await deleteBoard(boardId, typed);
    if (!r.ok) {
      setBusy(false);
      return setError(r.error);
    }
    // A full load: the board is gone from every cached page. The cloud lands on "board deleted" (app/deleted); a
    // self-hosted instance on sign-in, or on first-run setup once its last board is gone.
    window.location.assign(r.next);
  };

  return (
    <>
      <Grp title="Export">
        <Row>
          <Line id="dt-exp" title="Export everything" sub="Items, requests, votes, voters, changelog posts, team and settings, as one JSON file.">
            {canExport ? (
              <a className={buttonClass("tonal", "md")} href={`/admin/settings/export?board=${boardId}`} download>
                <Icon name="download" />
                JSON
              </a>
            ) : (
              <span className={s.sup}>Admins and the owner can export.</span>
            )}
          </Line>
        </Row>
      </Grp>

      <Grp title="Import">
        <Row>
          <div className={s.drop}>
            <Shp shape={["cookie9", "flower"]} icon="upload_file" tone="blue" />
            <span>
              <b>
                Import from a file <span className={s.chip} data-tone="gray">Coming later</span>
              </b>
              <small>A CSV, a Canny export or a GitHub issues export. You check everything before it goes live.</small>
            </span>
          </div>
        </Row>
      </Grp>

      <Grp title="Danger zone" raw>
        <div className={s.danger}>
          <div>
            <b>Delete this board</b>
            <small>
              Removes the roadmap, requests, votes and changelog for good. {data.host} stops working
              {data.mode === "self" ? " and this server goes back to first-run setup." : "."}
            </small>
          </div>
          {isOwner ? (
            <Button
              variant="danger"
              onClick={() => {
                setTyped("");
                setError("");
                setOpen(true);
              }}
            >
              <Icon name="delete_forever" />
              Delete board…
            </Button>
          ) : (
            <small>Only the owner can delete the board.</small>
          )}
        </div>
      </Grp>

      <TonalDialog
        open={open}
        onClose={() => !busy && setOpen(false)}
        destructive
        title={`Delete ${data.board.name}’s board?`}
        body="This can’t be undone, and nobody can bring it back."
        foot={
          <>
            <Button variant="text" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void go()} disabled={!match || busy} aria-busy={busy || undefined}>
              {busy ? <Spinner /> : <Icon name="delete_forever" />}
              Delete forever
            </Button>
          </>
        }
      >
        <ul className={s.mList}>
          <li>
            <Icon name="view_kanban" />
            <span>{plural(data.counts.items, "roadmap item")} and their votes</span>
          </li>
          <li>
            <Icon name="lightbulb" />
            <span>{plural(data.counts.requests, "request")} and every reply</span>
          </li>
          <li>
            <Icon name="new_releases" />
            <span>
              {plural(data.counts.posts, "changelog post")} and {plural(data.counts.subscribers, "email subscriber")}
            </span>
          </li>
          {data.billing?.subscription && data.billing.subscription.status !== "canceled" && (
            <li>
              <Icon name="credit_card" />
              <span>
                {data.billing.subscription.status === "trialing"
                  ? "Your Pro subscription. It stops now, before its first payment."
                  : `Your Pro subscription. It stops now, and the rest of this ${
                      data.billing.subscription.period === "monthly" ? "month" : data.billing.subscription.period === "yearly" ? "year" : "billing period"
                    } isn’t refunded. A payment from the last 14 days can be, if you ask at ${CONTACT_EMAIL}.`}
              </span>
            </li>
          )}
          {data.mode === "self" && (
            <li>
              <Icon name="group_off" />
              <span>Your team’s accounts. Everyone is signed out, and Ductmap opens on first-run setup with a new token in the server log.</span>
            </li>
          )}
        </ul>
        {canExport && (
          <Note icon="download" small className={s.mt}>
            <span>
              Want a copy first?{" "}
              <a className={s.linkish} href={`/admin/settings/export?board=${boardId}`} download>
                Export everything
              </a>
            </span>
          </Note>
        )}
        <form
          className={s.delField}
          onSubmit={(e) => {
            e.preventDefault();
            void go();
          }}
        >
          <Field
            id="del-confirm"
            label={`Type ${slug} to confirm`}
            autoComplete="off"
            spellCheck={false}
            autoCapitalize="off"
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              setError("");
            }}
            error={error || null}
            sup={
              <>
                That’s the name in your board’s link: <Code>{slug}</Code>.
              </>
            }
          />
        </form>
      </TonalDialog>
    </>
  );
}
