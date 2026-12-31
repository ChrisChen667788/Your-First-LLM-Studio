"use client";
import { useState, useRef, useEffect } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { PortableSide } from "./portable-types";
import type { IntakeProps } from "./portable-intake";
import {
  recoverBatch,
  recoverySource,
  recoveryPlan,
  replayCounts,
  states,
  type RecoverySource,
} from "./portable-recovery";
import { clearAttemptDraft, type AttemptEvent } from "./portable-attempts";
import { PortableAttempts } from "./PortableAttempts";
import { PortableMachine } from "./PortableMachine";
import { PortablePhases } from "./PortablePhases";
import { saveLocal } from "./PortableQueue";
import { attemptText } from "./portable-attempt-text";
import { recoveryText } from "./portable-recovery-text";
import { intakeText } from "./portable-intake-text";
import { scopeText } from "./portable-scope-text";
import { useFocusAfterAction } from "./useFocusAfterAction";
import css from "./PortableReview.module.css";
const action = "analysis-action";
function RecoveryDesk(props: IntakeProps) {
  const t = useInterfaceText(),
    c = recoveryText(t),
    s = scopeText(t);
  const { active, rows } = props;
  const [events, change] = useState<AttemptEvent[]>([]),
    [side, choose] = useState<PortableSide>(active.A.length ? "A" : "B");
  const [target, locate] = useState<{ side: PortableSide; line: number }>();
  const [limit, setLimit] = useState(1),
    [exclude, skip] = useState<number[]>([]),
    [source, setSource] = useState<RecoverySource>();
  const [ready, consent] = useState(""),
    [status, report] = useState(""),
    [loading, busy] = useState(false),
    [invalid, block] = useState(false);
  const version = useRef(0),
    picker = useRef<HTMLInputElement>(null);
  useEffect(
    () => () => {
      version.current++;
    },
    [],
  );
  const { counts, slots, usable, blocked } = recoveryPlan(props, events, side, source);
  const { lines, content } = recoverBatch(usable, limit, exclude);
  const ticket = JSON.stringify([side, limit, content, events.length, rows.length]);
  const before = replayCounts(rows.filter((r) => r.reply.retest !== active.scope)),
    after = replayCounts(rows);
  function invalidate() {
    consent("");
    report("");
  }
  function restore() {
    version.current++;
    invalidate();
    skip([]);
    setSource(undefined);
    busy(false);
    block(false);
  }
  async function read(file: File) {
    restore();
    busy(true);
    const id = version.current;
    try {
      const data = await recoverySource(props.plan, file);
      if (id === version.current) setSource(data);
    } catch {
      if (id === version.current) block(true);
    } finally {
      if (id === version.current) busy(false);
    }
  }
  function download() {
    if (!content || loading || invalid || ready !== ticket) return;
    try {
      saveLocal(content, "recovery-" + side + ".jsonl");
      report(intakeText(t).saved);
      consent("");
    } catch {
      report(c.error);
    }
  }
  return (
    <>
      <p className={css.note}>{c.guide}</p>
      <div className={css.scores} aria-live="polite">
        {states.map((k) => (
          <div key={k} className={css.tile}>
            {c[k]}
            <strong data-recovery-count={k}>{counts[k]}</strong>
          </div>
        ))}
      </div>
      {slots.map((slot) => (
        <div className={css.batch} key={slot.side + slot.line}>
          <span>
            <b>
              {slot.side} · #{slot.line}
            </b>{" "}
            · {c[slot.status]}
            {slot.last && (
              <>
                <br />
                {attemptText(t).phase[slot.last.phase]} · {slot.last.source} ·{" "}
                <time dateTime={slot.last.at}>{slot.last.at}</time>
              </>
            )}
          </span>
          {slot.status !== "received" && (
            <button
              className={action}
              type="button"
              data-recovery-locate={slot.side + "-" + slot.line}
              aria-label={c.locate + " " + slot.side + " #" + slot.line}
              onClick={() => locate({ side: slot.side, line: slot.line })}
            >
              {c.locate}
            </button>
          )}
        </div>
      ))}
      <details className={css.panel} data-recovery-replay="">
        <summary>
          {c.replay} · 0 {s.cost}
        </summary>
        <p>{c.before}</p>
        <p>
          {c.done} {before.completed} → {after.completed} · {c.tries} {before.attempts} → {after.attempts} · {c.scored}{" "}
          {before.scored} → {after.scored}
        </p>
        {rows.map((r, i) => (
          <details key={i} className={css.card}>
            <summary>
              {r.side} · #{r.original} · R{r.reply.round} · {c[r.verdict]}
            </summary>
            <pre dir="auto" className={css.logBody} tabIndex={0}>
              {r.reply.text}
            </pre>
            <pre dir="auto">{r.expected}</pre>
          </details>
        ))}
      </details>
      <PortableAttempts
        {...props}
        target={target}
        attempts={events}
        onChange={(v) => {
          invalidate();
          change(v);
        }}
      />
      <PortableMachine active={active} />
      <PortablePhases events={events} />
      {!!counts.unsent && (
        <div className={css.panel}>
          <label>
            {c.side}
            <select
              data-recovery-side=""
              value={side}
              onChange={(e) => {
                restore();
                choose(e.target.value as PortableSide);
              }}
            >
              {(["A", "B"] as const)
                .filter((k) => active[k].length)
                .map((k) => (
                  <option key={k} value={k}>
                    {k} · {c.unsent} {slots.filter((slot) => slot.side === k && slot.status === "unsent").length}
                  </option>
                ))}
            </select>
          </label>
          <div className={css.actions}>
            <button className={action} type="button" onClick={() => picker.current?.click()}>
              {c.source}
            </button>
            <input
              hidden
              ref={picker}
              data-recovery-original=""
              type="file"
              accept=".jsonl,.ndjson"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void read(file);
              }}
            />
          </div>
          {(source || invalid || loading) && (
            <button type="button" className={action} onClick={restore}>
              {c.restore}
            </button>
          )}
          {invalid && <p role="alert">{c.invalid}</p>}
          {!invalid && !loading && (
            <>
              {blocked.map((b) => (
                <p key={b.line}>
                  #{b.line} · {b.reasons.map((k) => c.why[k]).join(" · ")}
                </p>
              ))}
              {usable.map((row) => (
                <label key={row.line} className={css.confirm}>
                  <input
                    type="checkbox"
                    data-recovery-line={row.line}
                    checked={!exclude.includes(row.line)}
                    onChange={() => {
                      invalidate();
                      skip(exclude.includes(row.line) ? exclude.filter((n) => n !== row.line) : [...exclude, row.line]);
                    }}
                  />
                  {side} · #{row.line}
                </label>
              ))}
              <label>
                {c.limit}
                <select
                  data-recovery-limit=""
                  value={limit}
                  onChange={(e) => {
                    invalidate();
                    setLimit(Number(e.target.value));
                  }}
                >
                  {Array.from({ length: Math.min(active.limit, 12) + 1 }, (_, i) => (
                    <option key={i}>{i}</option>
                  ))}
                </select>
              </label>
              <p data-recovery-batch="" aria-live="polite">
                {side} · {lines.length} {s.cost} · {lines.map((n) => "#" + n).join(" · ") || "—"}
              </p>
              {!!content && (
                <>
                  <pre dir="auto">{content}</pre>
                  <label className={css.confirm}>
                    <input
                      data-recovery-confirm=""
                      type="checkbox"
                      checked={ready === ticket}
                      onChange={(e) => consent(e.target.checked ? ticket : "")}
                    />
                    {c.private}
                  </label>
                  <button
                    type="button"
                    className={action}
                    data-recovery-save=""
                    disabled={ready !== ticket}
                    onClick={download}
                  >
                    {c.save} · {lines.length}
                  </button>
                </>
              )}
              {status && <p role="status">{status}</p>}
            </>
          )}
        </div>
      )}
    </>
  );
}

export function PortableRecovery(props: IntakeProps) {
  const c = recoveryText(useInterfaceText());
  const [epoch, reset] = useState(0),
    [confirm, setConfirm] = useState(false),
    [note, tell] = useState("");
  const msg = useRef<HTMLParagraphElement>(null),
    focus = useFocusAfterAction(msg);
  function erase() {
    if (!confirm) return;
    if (clearAttemptDraft(props.active)) {
      reset((n) => n + 1);
      setConfirm(false);
      tell(c.cleared);
    } else tell(c.error);
    focus();
  }
  return (
    <details className={css.panel} data-recovery="">
      <summary>{c.title}</summary>
      <RecoveryDesk key={epoch} {...props} />
      <label className={css.confirm}>
        <input
          type="checkbox"
          data-recovery-erase=""
          checked={confirm}
          onChange={(e) => {
            setConfirm(e.target.checked);
            tell("");
          }}
        />
        {c.clear}
      </label>
      <button type="button" data-recovery-clear="" className={action} disabled={!confirm} onClick={erase}>
        {c.erase}
      </button>
      <p tabIndex={-1} role="status" ref={msg}>
        {note}
      </p>
    </details>
  );
}
