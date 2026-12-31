"use client";
import { useEffect, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useFocusAfterAction } from "./useFocusAfterAction";
import type { IntakeProps } from "./portable-intake";
import type { PortableSide } from "./portable-types";
import { attemptText } from "./portable-attempt-text";
import {
  attemptGroups,
  attemptStage,
  classifyAttempts,
  clearAttemptDraft,
  loadAttemptDraft,
  mergeAttempts,
  phases,
  readAttemptFile,
  saveAttemptDraft,
  type AttemptEvent,
} from "./portable-attempts";
import css from "./PortableReview.module.css";

type Target = { side: PortableSide; line: number };
type Props = IntakeProps & { attempts: AttemptEvent[]; onChange: (events: AttemptEvent[]) => void; target?: Target };
type Copy = ReturnType<typeof attemptText>;
const action = "analysis-action";
const slotKey = ({ side, line }: Target) => side + "-" + line;
const observed = phases.filter((p) => p !== "partial" && p !== "saved");

function LogEntry({
  c,
  ids,
  record,
  disabled,
  id,
}: {
  c: Copy;
  ids: string[];
  record: (phase: AttemptEvent["phase"], id?: string) => void;
  disabled: boolean;
  id: string;
}) {
  const [phase, observe] = useState<AttemptEvent["phase"]>("start");
  const [chosen, select] = useState("");
  const attempt = ids.includes(chosen) ? chosen : "";
  return (
    <details>
      <summary>{c.manual}</summary>
      <div className={css.sourceGrid}>
        <label>
          {c.label}
          <select disabled={disabled} value={attempt} onChange={(e) => select(e.currentTarget.value)}>
            <option value="">{c.fresh}</option>
            {ids.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        <label>
          {c.stage}
          <select
            disabled={disabled}
            value={phase}
            onChange={(e) => observe(e.currentTarget.value as AttemptEvent["phase"])}
          >
            {observed.map((p) => (
              <option key={p} value={p}>
                {c.phase[p]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <button
        type="button"
        className={action}
        data-attempt-log={id}
        disabled={disabled}
        onClick={() => record(phase, attempt || undefined)}
      >
        {c.manual}
      </button>
    </details>
  );
}

export function PortableAttempts({ active, plan, rows, accept, attempts, onChange, target }: Props) {
  const c = attemptText(useInterfaceText());
  const panel = useRef<HTMLDetailsElement>(null),
    file = useRef<HTMLInputElement>(null),
    feedback = useRef<HTMLDivElement>(null);
  const focus = useFocusAfterAction(feedback);
  const requested = useRef<string | undefined>(undefined);
  const [busy, wait] = useState(false),
    [permit, allow] = useState(false);
  const [note, tell] = useState<keyof Copy["status"]>();
  const [choice, choose] = useState<AttemptEvent>();
  const [undo, stash] = useState<{ before: AttemptEvent[]; after: AttemptEvent[] }>();
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  useEffect(() => {
    if (!target || !panel.current) return;
    panel.current.open = true;
    panel.current.querySelector<HTMLButtonElement>('[data-attempt-pick="' + slotKey(target) + '"]')?.focus();
  }, [target]);
  const slots = classifyAttempts(active, rows, attempts);
  const stage = choice && attemptStage(plan, active, rows, attempts, choice);
  function status(key: keyof Copy["status"]) {
    tell(key);
    allow(false);
    choose(undefined);
    focus();
  }
  function update(events: AttemptEvent[]) {
    stash({ before: attempts, after: events });
    onChange(events);
    status("logged");
  }
  function pick(slot?: Target) {
    requested.current = slot ? slotKey(slot) : undefined;
    file.current?.click();
  }
  async function read(f: File) {
    const token = ++generation.current,
      id = requested.current;
    wait(true);
    try {
      const events = await readAttemptFile(active, f);
      if (generation.current !== token) return;
      if (id && events.some((e) => slotKey(e) !== id)) throw Error("slot");
      update(mergeAttempts(active, attempts, events));
    } catch {
      if (generation.current === token) status("bad");
    } finally {
      if (generation.current === token) wait(false);
    }
  }
  function checkpoint(op: "load" | "save" | "clear") {
    try {
      if (op === "load") update(loadAttemptDraft(active));
      else if (op === "save") {
        saveAttemptDraft(active, attempts);
        status("saved");
      } else status(clearAttemptDraft(active) ? "cleared" : "unavailable");
    } catch {
      status("unavailable");
    }
  }
  return (
    <details className={css.panel} ref={panel} data-attempts="">
      <summary>
        {c.title} · {attempts.length}
      </summary>
      <p className={css.note}>{c.note}</p>
      <div className={css.actions}>
        <input
          type="file"
          hidden
          data-attempt-file=""
          ref={file}
          accept=".jsonl,.ndjson"
          onChange={(event) => {
            const f = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (f) void read(f);
          }}
        />
        <button type="button" className={action} disabled={busy} data-attempt-open="" onClick={() => pick()}>
          {c.all}
        </button>
        {undo && undo.after === attempts && (
          <button
            type="button"
            className={action}
            disabled={busy}
            data-attempt-undo=""
            onClick={() => {
              onChange(undo.before);
              stash(undefined);
              status("logged");
            }}
          >
            {c.undo}
          </button>
        )}
      </div>
      <div tabIndex={-1} ref={feedback} aria-live="polite" aria-busy={busy}>
        {note && (
          <p role={["bad", "unavailable", "refused"].includes(note) ? "alert" : "status"} data-attempt-note={note}>
            {c.status[note]}
          </p>
        )}
      </div>
      {slots.map(({ side, line, status: state }) => {
        const groups = attemptGroups(active, attempts, side, line);
        const id = slotKey({ side, line });
        const label = side + " · #" + line;
        function record(phase: AttemptEvent["phase"], attempt?: string) {
          try {
            update(
              mergeAttempts(active, attempts, [
                {
                  side,
                  line,
                  attempt: attempt ?? crypto.randomUUID(),
                  phase,
                  scope: active.scope,
                  at: new Date().toISOString(),
                  source: "manual",
                },
              ]),
            );
          } catch {
            status("bad");
          }
        }
        return (
          <div className={css.card} key={id} data-attempt-slot={id}>
            <strong>{label}</strong>
            <div className={css.actions}>
              <button
                type="button"
                className={action}
                data-attempt-pick={id}
                aria-label={c.pick + " " + label}
                disabled={busy}
                onClick={() => pick({ side, line })}
              >
                {c.pick}
              </button>
              {state !== "received" && (
                <button
                  type="button"
                  className={action}
                  data-attempt-blocked={id}
                  disabled={busy}
                  aria-label={c.blocked + " " + label}
                  onClick={() => record("blocked")}
                >
                  {c.blocked}
                </button>
              )}
            </div>
            {state !== "received" && (
              <LogEntry
                id={id}
                c={c}
                disabled={busy}
                record={record}
                ids={groups.flatMap((g) => (g.attempt ? [g.attempt] : []))}
              />
            )}
            {groups.map(({ attempt, items, variants, conflict }, i) => (
              <div key={attempt ?? "#" + i} data-attempt-group={attempt ?? ""}>
                <p>
                  <strong>{attempt ? c.label + " · " + attempt : c.noID}</strong>
                </p>
                {items.map((item, n) => (
                  <div key={n}>
                    {c.phase[item.phase]} · <bdi>{item.source}</bdi> · <time dateTime={item.at}>{item.at}</time>
                    {item.phase === "partial" && (
                      <details>
                        <summary>{c.phase.partial}</summary>
                        <pre dir="auto">{item.text}</pre>
                      </details>
                    )}
                  </div>
                ))}
                {conflict && (
                  <p data-attempt-conflict="" className={css.note}>
                    {c.conflict}
                  </p>
                )}
                <div className={css.sourceGrid}>
                  {variants.map(([item, ...rest], v) => (
                    <div key={v}>
                      <strong>
                        {c.copies} × {rest.length + 1}
                      </strong>
                      <p>{[item, ...rest].map((e) => e.source).join(" · ")}</p>
                      <pre dir="auto">{item.text}</pre>
                      {attempt && state !== "received" && (
                        <button
                          type="button"
                          className={action}
                          disabled={busy}
                          data-attempt-select={id}
                          aria-pressed={choice === item}
                          aria-label={c.adopt + " " + label + " · " + attempt + " · " + (v + 1)}
                          onClick={() => {
                            tell(undefined);
                            choose(choice === item ? undefined : item);
                          }}
                        >
                          {c.adopt}
                        </button>
                      )}
                      {choice === item && state !== "received" && (
                        <>
                          <p role="status">{stage ? c.review : c.status.refused}</p>
                          <button
                            type="button"
                            className={action}
                            disabled={!stage || busy}
                            data-attempt-accept=""
                            onClick={() => status(stage && accept(side, stage) ? "accepted" : "refused")}
                          >
                            {c.accept}
                          </button>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        );
      })}
      {!!attempts.length && (
        <label className={css.confirm}>
          <input
            type="checkbox"
            data-attempt-consent=""
            checked={permit}
            onChange={(e) => allow(e.currentTarget.checked)}
          />
          {c.privacy}
        </label>
      )}
      <div className={css.actions}>
        {!!attempts.length && (
          <button
            type="button"
            className={action}
            disabled={!permit || busy}
            data-attempt-save=""
            onClick={() => checkpoint("save")}
          >
            {c.save}
          </button>
        )}
        <button
          type="button"
          className={action}
          disabled={busy}
          data-attempt-load=""
          onClick={() => checkpoint("load")}
        >
          {c.load}
        </button>
        <button
          type="button"
          className={action}
          disabled={busy}
          data-attempt-clear=""
          onClick={() => checkpoint("clear")}
        >
          {c.clear}
        </button>
      </div>
    </details>
  );
}
