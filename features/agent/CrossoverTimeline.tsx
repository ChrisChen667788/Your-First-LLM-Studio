"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { readLocal } from "@/features/benchmark/reconcile-read";
import type { TimelineProps } from "./crossover-types";
import { timeExample, inspectTime, simulate, readTrace, retest, type Mode, type Trace } from "./crossover-time";
import { timelineText } from "./crossover-time-text";
import css from "./Continuation.module.css";

type State = { trace?: Trace; mode: Mode; applied: boolean };
const empty: State = { mode: "observed", applied: false };

export function CrossoverTimeline(props: TimelineProps) {
  return <TimePanel key={JSON.stringify([props.selected, props.candidate, props.tasks])} {...props} />;
}

function TimePanel(props: TimelineProps) {
  const { locale, tasks, selected, candidate, onChange } = props;
  const [value, set] = useState<State>(empty);
  const [previous, remember] = useState<State>();
  const [busy, wait] = useState(false);
  const [error, fail] = useState(false);
  const reading = useRef<AbortController>();
  const locating = useRef(false);
  const order = useRef<HTMLSelectElement>(null);
  const demo = useRef<HTMLButtonElement>(null);
  const c = timelineText(locale);
  const { trace, mode, applied } = value;
  const example = timeExample({ tasks, selected, candidate });
  const result = trace && inspectTime(trace, props);
  const trial = trace && mode !== "observed" ? simulate(trace, mode) : undefined;
  const more = trace && retest(trace, props);
  const time = (n?: number) =>
    n === undefined ? c.missing : new Intl.NumberFormat(locale, { maximumFractionDigits: 4 }).format(n) + " s";
  const count = (n?: number) => (n === undefined ? c.missing : String(n));
  const range = (s?: [number, number]) => (s ? s.join(" – ") + " s" : c.missing);
  useEffect(() => () => reading.current?.abort(), []);
  useLayoutEffect(() => {
    if (locating.current && !busy) {
      locating.current = false;
      (trace ? order.current : demo.current)?.focus();
    }
  }, [value, busy, trace]);
  function update(next: State, undo = false, focus = false) {
    if (next.applied && next.trace) onChange(inspectTime(next.trace, props).overhead);
    else if (applied) onChange(undefined);
    remember(undo ? undefined : value);
    set(next);
    fail(false);
    locating.current = focus;
  }
  async function load(file: File) {
    reading.current?.abort();
    const job = new AbortController();
    reading.current = job;
    wait(true);
    fail(false);
    try {
      const data = readTrace(await readLocal(file, job.signal), props);
      if (!job.signal.aborted) update({ ...empty, trace: data }, false, true);
    } catch {
      if (!job.signal.aborted) fail(true);
    } finally {
      if (!job.signal.aborted) wait(false);
    }
  }
  const canTry =
    !!selected && tasks.some((task) => task.id === selected) && tasks.some((task) => task.id !== selected);
  const missingDue = trace?.jobs.some((j) => j.due === undefined);
  return (
    <details className={css.box} data-cross-time="">
      <summary>{c.title}</summary>
      <div className={css.study}>
        <p>{c.note}</p>
        <div className={css.row}>
          <button
            type="button"
            ref={demo}
            data-time-demo=""
            className="cc-button"
            disabled={busy || !canTry}
            onClick={() => update({ ...empty, trace: example }, false, true)}
          >
            {c.demo}
          </button>
          <label data-triage-picker="">
            {c.load}
            <input
              type="file"
              data-time-import=""
              accept=".json"
              disabled={busy || !canTry}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void load(f);
              }}
            />
          </label>
          <button
            type="button"
            data-time-undo=""
            className="cc-button"
            disabled={busy || !previous}
            onClick={() => previous && update(previous, true, true)}
          >
            {c.undo}
          </button>
          {trace && (
            <button
              type="button"
              className="cc-link"
              disabled={busy}
              data-time-clear=""
              onClick={() => update(empty, false, true)}
            >
              {c.clear}
            </button>
          )}
        </div>
        {!canTry && <p>{c.partial}</p>}
        {error && <p role="alert">{c.invalid}</p>}
        <details>
          <summary>{c.format}</summary>
          <p>{c.schema}</p>
          <textarea
            readOnly
            rows={7}
            data-time-format=""
            aria-label={c.format}
            value={JSON.stringify(example, null, 2)}
          />
        </details>
        {trace && result && more && (
          <>
            <strong data-time-origin={trace.sample ? "sample" : "record"}>
              {trace.sample ? c.sample : c.record} · <bdi>{candidate ?? "B"}</bdi>
            </strong>
            <label>
              {c.mode}
              <select
                value={mode}
                data-time-order=""
                ref={order}
                disabled={busy}
                onChange={(e) => update({ ...value, mode: e.target.value as Mode })}
              >
                {(["observed", "queue", "batch"] as const).map((k) => (
                  <option key={k} value={k} disabled={k !== "observed" && (!result.ordered || !trace.calibrated)}>
                    {c[k]}
                  </option>
                ))}
              </select>
            </label>
            <div className={css.columns} role="status" aria-atomic="true">
              <section className={css.box} data-time-result="observed">
                <strong>{c.observed}</strong>
                <span>
                  {c.waits} · {time(result.observed)}
                </span>
                <span>
                  {c.background} · {time(result.background)}
                </span>
                <span>
                  {c.changes} · {count(result.steps?.length)}
                </span>
                <span>
                  {c.late} · {result.late.length}
                  {missingDue ? " + ?" : ""}
                </span>
                <span>
                  {c.extra} · {time(result.additional)}
                </span>
                <span>
                  {c.review} · {time(result.review)}
                </span>
              </section>
              {mode !== "observed" && (
                <section className={css.box} data-time-result={mode}>
                  <strong>{c[mode]}</strong>
                  {trial ? (
                    <>
                      <small>{c.projection}</small>
                      <span>
                        {c.waits} · {time(trial.wait)}
                      </span>
                      <span>
                        {c.changes} · {trial.switches}
                      </span>
                      <span>
                        {c.late} · {trial.late.length}
                        {missingDue ? " + ?" : ""}
                      </span>
                    </>
                  ) : (
                    <p>{c.restricted}</p>
                  )}
                </section>
              )}
            </div>
            {trial && (
              <details>
                <summary>{c[mode]}</summary>
                <p>{trial.jobs.map((j) => j.id).join(" → ")}</p>
                <p>
                  {c.late} · {trial.late.join(", ") || "—"}
                </p>
              </details>
            )}
            {!result.ordered && <p>{c.missingOrder}</p>}
            {!trace.calibrated && <p>{c.unsynced}</p>}
            {result.shared && <p>{c.shared}</p>}
            {!result.covered && <p>{c.partial}</p>}
            {result.overhead.incomplete && <p className="cc-notice">{c.incomplete}</p>}
            <section className={css.box} data-time-memory={result.overhead.space}>
              <strong>{c.space} · GiB</strong>
              <span>
                {count(trace.space?.available)} / {count(trace.space?.estimate)} /{" "}
                {count(result.coResident ? trace.space?.jointPeak : undefined)}
              </span>
              {result.overhead.space === "insufficient" ? (
                <strong data-risk="">{c.tight}</strong>
              ) : (
                result.overhead.space !== "measured" && <small>{c.unknownPeak}</small>
              )}
              <details>
                <summary>
                  {c.resident} · {trace.residence.length}
                </summary>
                {trace.residence.map((r) => (
                  <p key={r.instance}>
                    {r.side} · <bdi>{r.instance}</bdi> · {range(r.span)}
                  </p>
                ))}
              </details>
            </section>
            {more.needed && (
              <section data-time-retest="" className={css.box}>
                <strong>{c.supplement}</strong>
                {result.firstMissing && (
                  <span>
                    {result.firstMissing.from} → {result.firstMissing.to} · {more.target}
                  </span>
                )}
                {more.known && !result.unexplained && result.firstMissing ? (
                  <>
                    <small>{c.segment}</small>
                    <p>
                      {trace.initial} → {more.segment.map((j) => j.id + " (" + j.side + ")").join(" → ")}
                    </p>
                    <strong>
                      {c.requests} · {more.count}
                    </strong>
                  </>
                ) : (
                  <small>
                    {!more.known
                      ? c.missingOrder
                      : !trace.calibrated
                        ? c.unsynced
                        : result.unexplained
                          ? c.incomplete
                          : c.partial}
                  </small>
                )}
              </section>
            )}
            <details data-time-log="">
              <summary>
                {c.log} · {trace.jobs.length}
              </summary>
              <div className={css.study}>
                {result.rows.map(({ job: j, overlaps }) => {
                  const step = result.steps?.find((x) => x.before === j);
                  const r = j.review;
                  return (
                    <section key={j.id} className={css.box}>
                      <strong>
                        <bdi>{j.id}</bdi> · {j.side} · <bdi>{tasks.find((v) => v.id === j.task)?.name}</bdi>
                      </strong>
                      {step && (
                        <small>
                          {step.from} → {step.to} · {c.loadTime} {range(step.receipt?.loading)} · {c.block}{" "}
                          {range(step.receipt?.blocked)}
                        </small>
                      )}
                      {result.late.includes(j) && <strong data-risk="">{c.late}</strong>}
                      <small>
                        {j.foreground ? c.waits : c.background} · {time(j.usable - j.submit)}
                      </small>
                      <span>{c.events} · s</span>
                      <span>
                        {[j.submit, j.queued, j.service, j.usable, j.delivered, j.due].map(count).join(" / ")}
                      </span>
                      {overlaps.length > 0 && (
                        <span>
                          {c.overlap} · {overlaps.join(", ")}
                        </span>
                      )}
                      {j.queued !== undefined && (
                        <span>
                          {c.cause} · {j.queuedBehind ?? c.missing}
                        </span>
                      )}
                      <span>
                        {c.effort} · {r?.confirmed ? [r.read, r.check, r.fix].map(time).join(" / ") : c.missing}
                      </span>
                    </section>
                  );
                })}
              </div>
            </details>
            {mode === "observed" && (
              <>
                <button
                  className="cc-button"
                  type="button"
                  data-time-apply=""
                  disabled={busy || result.overhead.incomplete || applied || (trace.sample && !props.allowSample)}
                  onClick={() => update({ ...value, applied: true })}
                >
                  {c.apply}
                </button>
                {applied && <span role="status">{c.applied}</span>}
              </>
            )}
          </>
        )}
      </div>
    </details>
  );
}
