"use client";
import { useEffect, useRef, useState } from "react";
import { fmt } from "./crossover-copy";
import { costWords } from "./revision-cost-copy";
import {
  answers,
  costSchema,
  grade,
  modes,
  pauseClock,
  register,
  rangeFor,
  resumeClock,
  startClock,
  type Clock,
  type CostEvent,
  type Delta,
  type Mark,
  type Mode,
  type Pair,
} from "./revision-cost";
import { ObservationSummary, Week, Corrections, type ReportProps } from "./RevisionCostReport";
import css from "./Continuation.module.css";
import style from "./RevisionCost.module.css";

type Props = ReportProps & {
  sample: boolean;
  events: CostEvent[];
  onTracking: (active: boolean) => void;
  scopeKey: string;
  deltas?: Delta[];
};
type Words = ReturnType<typeof costWords>;
type Run = {
  mode: Mode;
  clock: Clock;
  marks: Mark[];
  previous?: { marks: Mark[]; suggestions: boolean[] };
  suggestions: boolean[];
  scope: string;
  sameFiles: boolean;
  present: boolean;
  practice: boolean;
};

function Marks({
  c,
  marks,
  change,
  reference,
  locked,
  rows,
  inspect,
}: {
  c: Words;
  marks: Mark[];
  change: (index: number, x: Mark) => void;
  reference?: boolean;
  locked?: boolean;
  rows: Delta[];
  inspect?: () => void;
}) {
  return (
    <div className={css.columns}>
      {marks.map((v, i) => (
        <div key={i}>
          <label>
            {i + 1} · {c.fields}
            <select
              data-cost-mark={reference ? "reference" : "entry"}
              value={v}
              disabled={locked}
              onChange={(e) => change(i, e.target.value as Mark)}
            >
              <option value="">—</option>
              {answers
                .filter((a) => !reference || a !== "uncertain")
                .map((a) => (
                  <option key={a} value={a}>
                    {c.answers[a]}
                  </option>
                ))}
            </select>
          </label>
          {(rows[i].before !== undefined || rows[i].after !== undefined) && (
            <details
              onToggle={(e) => {
                if (e.currentTarget.open && !locked) inspect?.();
              }}
            >
              <summary>
                {c.ops.inspect} · {i + 1}
              </summary>
              <pre dir="auto" tabIndex={0}>
                {rows[i].before ?? "—"}
              </pre>
              <pre dir="auto" tabIndex={0}>
                {rows[i].after ?? "—"}
              </pre>
            </details>
          )}
        </div>
      ))}
    </div>
  );
}

function Trial(p: Props & { c: Words }) {
  const { value, c, scopeKey, deltas = [], events, onTracking, onChange, locale } = p;
  const rows = deltas.slice(0, 64);
  const scope = JSON.stringify([scopeKey, rows.map((x) => [x.id, x.safe, x.kind])]);
  const section = useRef<HTMLDivElement>(null);
  const focus = useRef<"entry" | "result" | undefined>(undefined);
  const [origin, lock] = useState("");
  const [reference, setReference] = useState<Mark[]>([]);
  const [run, setRun] = useState<Run>();
  const [first, setFirst] = useState<Pair>();
  const [ok, ack] = useState(false);
  const [now, tick] = useState(0);
  const marks = reference.length ? reference : rows.map(() => "" as Mark);
  const changed = !!origin && origin !== scope;
  const active = run?.clock.start !== undefined;
  const pair = value?.pair;
  const required = !!scopeKey && rows.length > 0;
  const ready = required && !changed && marks.every(Boolean) && (!pair || !!first || ok);
  useEffect(() => {
    if (!focus.current) return;
    const selector =
      focus.current === "entry" ? '[data-cost-fill]:enabled, [data-cost-mark="entry"]' : "[data-cost-result]";
    section.current?.querySelector<HTMLElement>(selector)?.focus();
    focus.current = undefined;
  }, [run?.mode]);
  // A throttled tab or sleep cannot silently add a long interval to the bill.
  // No key logger, document listener or background timer outside a live run.
  useEffect(() => {
    if (!active || changed) return;
    let last = Date.now();
    const id = window.setInterval(() => {
      const n = Date.now();
      if (document.hidden || n - last > 5000 || n < last) {
        setRun((old) =>
          old && old.clock.start !== undefined
            ? { ...old, present: false, clock: { ...old.clock, unknown: true } }
            : old,
        );
      }
      tick(n);
      last = n;
    }, 1000);
    return () => window.clearInterval(id);
  }, [active, changed]);
  useEffect(() => {
    if (changed) {
      setRun((old) =>
        old && old.clock.start !== undefined
          ? { ...old, present: false, clock: { ...old.clock, start: undefined, unknown: true } }
          : old,
      );
      return;
    }
    if (!active) return;
    onTracking(true);
    return () => onTracking(false);
  }, [active, changed, onTracking]);
  function start(mode: Mode) {
    if (run || !ready) return;
    const n = Date.now();
    lock(scope);
    focus.current = "entry";
    tick(n);
    setRun({
      mode,
      scope,
      clock: startClock(n, events.length),
      suggestions: rows.map(() => false),
      marks: rows.map(() => ""),
      sameFiles: false,
      present: false,
      practice: false,
    });
  }
  function reset() {
    setRun(undefined);
    setReference([]);
    lock("");
    setFirst(undefined);
    ack(false);
  }
  function record(next: Mark[], action: CostEvent["type"]) {
    if (!run || !active || changed || next.every((v, i) => v === run.marks[i])) return;
    const suggestions =
      action === "undo"
        ? run.previous!.suggestions
        : next.map((v, i) => (v === run.marks[i] ? run.suggestions[i] : action === "check"));
    setRun({
      ...run,
      marks: next,
      suggestions,
      previous: action === "undo" ? undefined : { marks: run.marks, suggestions: run.suggestions },
      clock: register(run.clock, action),
    });
  }
  function submit() {
    if (!run || !active || run.scope !== scope || changed) return;
    const end = Date.now();
    const clock = pauseClock(
      register(run.clock, "submit"),
      events,
      end,
      !run.present || document.hidden || end - now > 5000,
    );
    const next: Pair = {
      ...first,
      actual: pair?.actual && first?.[pair.actual] ? pair.actual : undefined,
      draft: p.draftId,
      range: first?.range ?? rangeFor(p.coverage[p.job.id]),
      first: first?.first ?? run.mode,
      fields: marks.length,
      practiceControlled: !!first && run.practice,
      [run.mode]: {
        ...grade(marks, run.marks),
        sameFiles: run.sameFiles,
        counts: clock.counts,
        active: clock.unknown ? undefined : clock.spans,
      },
    };
    const checked = costSchema.safeParse({ ...value, pair: next });
    if (!checked.success || onChange(checked.data) === false) {
      setRun({
        ...run,
        present: false,
        clock: { ...clock, counts: { ...clock.counts, submit: clock.counts.submit - 1 } },
      });
      return;
    }
    focus.current = "result";
    if (first) reset();
    else {
      setRun(undefined);
      setFirst(next);
    }
  }
  const targets = rows.map((x, i) => x.safe && x.kind === "same" && !run?.marks[i]);
  const elapsed = run
    ? (run.clock.spans.reduce((s, [a, b]) => s + b - a, 0) +
        (active ? Math.max(0, now - run.clock.start!) : 0)) /
      1000
    : 0;
  return (
    <div className={css.study} ref={section}>
      <strong>{c.trialName}</strong>
      <small>{c.privacy}</small>
      {pair && pair.draft !== p.draftId && !run && <strong>{c.previous}</strong>}
      {pair && !run && <ObservationSummary pair={pair} c={c} locale={locale} />}
      {changed ? (
        <p role="alert">{c.conflict}</p>
      ) : !required ? (
        <small>{c.missingDraft}</small>
      ) : (
        <>
          <small>{c.guide}</small>
          {!first && !run && (
            <>
              <strong>{c.truth}</strong>
              <Marks
                rows={rows}
                marks={marks}
                c={c}
                reference
                change={(i, x) => {
                  lock(scope);
                  setReference(marks.map((v, j) => (i === j ? x : v)));
                }}
              />
              {pair && (
                <label>
                  <input
                    type="checkbox"
                    data-cost-replace=""
                    checked={ok}
                    onChange={(e) => ack(e.target.checked)}
                  />
                  {c.replace}
                </label>
              )}
            </>
          )}
          {!run ? (
            <div className={css.row}>
              {modes
                .filter((k) => !first?.[k])
                .map((k) => (
                  <button
                    type="button"
                    key={k}
                    className="cc-button"
                    data-cost-start={k}
                    disabled={!ready}
                    onClick={() => start(k)}
                  >
                    {c.start} · {c.mode[k]}
                  </button>
                ))}
            </div>
          ) : (
            <>
              <strong>
                {c.mode[run.mode]} · {c.active} · {run.clock.unknown ? c.lost : fmt(elapsed, locale, true)}
              </strong>
              <div className={css.row}>
                <button
                  type="button"
                  className="cc-button"
                  data-cost-pause=""
                  onClick={() => {
                    const n = Date.now();
                    tick(n);
                    setRun({
                      ...run,
                      present: false,
                      clock: active
                        ? pauseClock(run.clock, events, n, document.hidden || n - now > 5000)
                        : resumeClock(run.clock, n, events.length),
                    });
                  }}
                >
                  {active ? c.pause : c.resume}
                </button>
                {run.mode === "assisted" && (
                  <button
                    type="button"
                    className="cc-button"
                    data-cost-fill=""
                    disabled={!active || !targets.some(Boolean)}
                    onClick={() =>
                      record(
                        run.marks.map((v, i) => (targets[i] ? "same" : v)),
                        "check",
                      )
                    }
                  >
                    {c.accept} · {targets.filter(Boolean).length}
                  </button>
                )}
                <button
                  type="button"
                  className="cc-button"
                  data-cost-undo=""
                  disabled={!active || !run.previous}
                  onClick={() => record(run.previous!.marks, "undo")}
                >
                  {c.ops.undo}
                </button>
              </div>
              <Marks
                c={c}
                rows={rows}
                inspect={() => setRun((r) => (r ? { ...r, clock: register(r.clock, "inspect") } : r))}
                marks={run.marks}
                locked={!active}
                change={(i, x) => {
                  const prior = run.marks[i];
                  const action = prior
                    ? run.suggestions[i]
                      ? "reselect"
                      : "revise"
                    : run.marks.slice(i + 1).some(Boolean)
                      ? "fill"
                      : "select";
                  record(
                    run.marks.map((v, j) => (j === i ? x : v)),
                    action,
                  );
                }}
              />
              <label>
                <input
                  type="checkbox"
                  data-cost-files=""
                  checked={run.sameFiles}
                  onChange={(e) => setRun({ ...run, sameFiles: e.target.checked })}
                />
                {c.sameFiles}
              </label>
              {!run.clock.unknown && (
                <label>
                  <input
                    type="checkbox"
                    data-cost-present=""
                    disabled={!active}
                    checked={run.present}
                    onChange={(e) => setRun({ ...run, present: e.target.checked })}
                  />
                  {c.present}
                </label>
              )}
              {first && (
                <label>
                  <input
                    type="checkbox"
                    data-cost-practice=""
                    checked={run.practice}
                    onChange={(e) => setRun({ ...run, practice: e.target.checked })}
                  />
                  {c.practice}
                </label>
              )}
              <button
                type="button"
                className="cc-button"
                data-cost-finish=""
                disabled={!active}
                onClick={submit}
              >
                {c.end} · {c.mode[run.mode]}
              </button>
            </>
          )}
        </>
      )}
      {(run || origin) && (
        <button type="button" className="cc-link" data-cost-cancel="" onClick={reset}>
          {c.cancel}
        </button>
      )}
      {pair && !run && (
        <label>
          {c.actual}
          <select
            data-cost-charge=""
            value={pair.actual ?? ""}
            onChange={(e) =>
              onChange({
                ...value,
                pair: { ...pair, actual: (e.target.value || undefined) as Mode | undefined },
              })
            }
          >
            <option value="">—</option>
            {modes.map((k) => (
              <option value={k} key={k} disabled={!pair[k]?.active}>
                {c.mode[k]}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}

export default function RevisionCost(p: Props) {
  const c = costWords(p.locale);
  return (
    <details className={css.box + " " + style.panel} data-revision-cost="" key={p.job.id}>
      <summary>
        {c.heading}
        {p.sample && " · " + c.sample}
      </summary>
      <div className={css.study}>
        <Trial {...p} c={c} />
        <Week {...p} c={c} />
        <Corrections key={p.draftId} {...p} c={c} />
      </div>
    </details>
  );
}
