"use client";

import { Field } from "../../../setup/bits";
import { Button } from "../../../ui/Button";
import { Icon } from "../../../ui/Icon";
import { Switch } from "../../../ui/Switch";
import { TextArea } from "../../../ui/TextField";
import { Grp, Line, Note, RadioCard, Row, settingsStyles as s, useSettings, useSnack } from "../parts";

/** Whether Gemini can be used: a key in the environment, a saved one (not being removed), or one typed under AI. */
export function useGeminiReady() {
  const { work, data } = useSettings();
  if (data.mode !== "self") return work.ai.on;
  const key = data.gemini.source === "env" || (data.gemini.source === "db" && !work.ai.removeKey) || !!work.ai.key.trim();
  return work.ai.on && key;
}

export function RequestsSection() {
  const { work, edit, go } = useSettings();
  const snack = useSnack();
  const q = work.requests;
  const gemini = useGeminiReady();

  const removeTpl = (k: number) => {
    const before = q.declineTemplates;
    const t = before[k];
    edit((w) => void w.requests.declineTemplates.splice(k, 1));
    snack.show({
      message: `“${t.name || "Untitled"}” deleted. Save to make it final.`,
      action: { label: "Undo", onClick: () => edit((w) => void (w.requests.declineTemplates = before)) },
    });
  };
  const moveTpl = (k: number, by: number) =>
    edit((w) => {
      const l = w.requests.declineTemplates;
      const j = k + by;
      if (j < 0 || j >= l.length) return;
      [l[k], l[j]] = [l[j], l[k]];
    });

  return (
    <>
      <Grp title="Who can post">
        <Row>
          <div className={s.rcGrid} role="radiogroup" aria-label="Who can post">
            <RadioCard
              checked={q.whoCanPost === "verified"}
              onSelect={() => edit((w) => void (w.requests.whoCanPost = "verified"))}
              icon="mark_email_read"
              title="Anyone with a verified email"
              sub="They confirm with a one-click link, then the idea goes live."
            />
            <RadioCard
              checked={q.whoCanPost === "approve"}
              onSelect={() => edit((w) => void (w.requests.whoCanPost = "approve"))}
              icon="how_to_reg"
              title="Only after approval"
              sub="New ideas wait in your Requests inbox until you approve them."
            />
          </div>
        </Row>
      </Grp>

      <Grp title="Your team">
        <Row>
          <Line
            id="rq-team"
            title="Email the team about new requests"
            sub={q.whoCanPost === "approve" ? "Everyone on the team hears when one is waiting for approval." : "Everyone on the team hears when one goes live."}
          >
            <Switch checked={q.notifyTeam} onChange={() => edit((w) => void (w.requests.notifyTeam = !w.requests.notifyTeam))} aria-labelledby="rq-team" aria-describedby="rq-team-d" />
          </Line>
        </Row>
      </Grp>

      <Grp title="Duplicates">
        <Row>
          <Line id="rq-dup" title="Suggest similar requests while people type" sub="So visitors vote for an idea instead of posting it twice.">
            <Switch checked={q.suggestDuplicates} onChange={() => edit((w) => void (w.requests.suggestDuplicates = !w.requests.suggestDuplicates))} aria-labelledby="rq-dup" aria-describedby="rq-dup-d" />
          </Line>
        </Row>
        {q.suggestDuplicates && (
          <Row>
            <div className={s.rcGrid} role="radiogroup" aria-label="How to find similar requests">
              <RadioCard
                checked={q.duplicateMethod === "keywords"}
                onSelect={() => edit((w) => void (w.requests.duplicateMethod = "keywords"))}
                icon="bolt"
                title="Keyword match"
                sub="Fast and private."
              />
              <RadioCard
                checked={q.duplicateMethod === "gemini"}
                onSelect={() => edit((w) => void (w.requests.duplicateMethod = "gemini"))}
                icon="auto_awesome"
                title="AI-powered, uses Gemini"
                sub={gemini ? "Finds the same idea in other words." : "Needs a Gemini API key, under AI."}
                disabled={!gemini && q.duplicateMethod !== "gemini"}
              />
            </div>
            <p className={`${s.note} ${s.noteSm} ${s.mt}`}>
              {q.duplicateMethod === "gemini" && !gemini ? (
                <>
                  <Icon name="info" />
                  <span>
                    Gemini is off or has no key, so saving asks for one. Use keyword match, or{" "}
                    <button type="button" className={s.linkish} onClick={() => go("ai")}>
                      set up AI
                    </button>
                    .
                  </span>
                </>
              ) : q.duplicateMethod === "gemini" ? (
                <>
                  <Icon name="auto_awesome" />
                  <span>Understands that “late payment nudges” and “reminder emails” are the same idea. Uses your Gemini key.</span>
                </>
              ) : (
                <>
                  <Icon name="bolt" />
                  <span>
                    Matches shared words in titles. Instant, private, nothing to set up.
                    {!gemini && (
                      <>
                        {" "}
                        <button type="button" className={s.linkish} onClick={() => go("ai")}>
                          Add a Gemini key
                        </button>{" "}
                        to match by meaning.
                      </>
                    )}
                  </span>
                </>
              )}
            </p>
          </Row>
        )}
      </Grp>

      <Grp title="Decline reasons" hint="Pick one when you decline a request, then edit it if you like. The same list shows up in the Requests inbox.">
        {q.declineTemplates.map((t, k) => (
          <Row key={k}>
            <div className={s.tpl}>
              <Field
                id={`tpl-n-${k}`}
                label="Template name"
                placeholder="e.g. Not a fit right now"
                maxLength={40}
                value={t.name}
                sup={false}
                error={t.name.trim() ? null : "Give it a name."}
                onChange={(e) => edit((w) => void (w.requests.declineTemplates[k].name = e.target.value))}
              />
              <span className={s.tplBtns}>
                <button type="button" className={s.stBtn} aria-label={`Move “${t.name}” up`} disabled={k === 0} onClick={() => moveTpl(k, -1)}>
                  <Icon name="arrow_upward" />
                </button>
                <button type="button" className={s.stBtn} aria-label={`Move “${t.name}” down`} disabled={k === q.declineTemplates.length - 1} onClick={() => moveTpl(k, 1)}>
                  <Icon name="arrow_downward" />
                </button>
                <button type="button" className={s.stBtn} aria-label={`Delete template “${t.name}”`} onClick={() => removeTpl(k)}>
                  <Icon name="delete" />
                </button>
              </span>
              <TextArea
                className={s.tplBody}
                label="Message"
                rows={3}
                maxLength={1000}
                placeholder="What the author reads"
                value={t.body}
                onChange={(e) => edit((w) => void (w.requests.declineTemplates[k].body = e.target.value))}
              />
            </div>
          </Row>
        ))}
        <Row tight>
          <Button
            onClick={() => {
              edit((w) => void w.requests.declineTemplates.push({ name: "", body: "" }));
              requestAnimationFrame(() => document.getElementById(`tpl-n-${q.declineTemplates.length}`)?.focus());
            }}
            disabled={q.declineTemplates.length >= 20}
          >
            <Icon name="add" />
            Add template
          </Button>
          {!q.declineTemplates.length && (
            <Note icon="info" small className={s.mtS}>
              No templates yet. You can still write a reason each time.
            </Note>
          )}
        </Row>
      </Grp>
    </>
  );
}
