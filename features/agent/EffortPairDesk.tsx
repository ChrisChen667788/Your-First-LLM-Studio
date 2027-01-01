"use client";
import { useMemo, useEffect, useRef, useState } from "react";
import type { EffortPairProps, FairSide } from "./fair-workflow";
import { effortWords, type Words } from "./effort-pair-copy";
import {
  effortReport,
  actions,
  axes,
  sides,
  blankInput,
  noLimits,
  startDraft,
  maxRows,
  numberField,
  type RecordInput,
  type Timeline,
  type Event,
  type EffortReport,
} from "./effort-pair";
import css from "./LocateDesk.module.css";
import styles from "./EffortPairDesk.module.css";

const show = (ms: number | null) => (ms === null ? "—" : ms / 1000 + " s");
const delta = (ms: number | null) => (ms === null ? "—" : (ms > 0 ? "+" : "") + show(ms));

function Numeric({
  value,
  name,
  label,
  invalid,
  read,
  set,
  integer = false,
}: {
  value: string;
  name: string;
  label: string;
  invalid?: boolean;
  read?: boolean;
  set: (s: string) => void;
  integer?: boolean;
}) {
  return (
    <label>
      {label}
      <input
        type="text"
        inputMode={integer ? "numeric" : "decimal"}
        spellCheck={false}
        autoComplete="off"
        data-ep-input={name}
        value={value}
        readOnly={read}
        aria-invalid={invalid || undefined}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
}
function Breakdown({ w, r }: { w: Words; r: Timeline }) {
  const segments = ["modelOnly", "humanOnly", "both", "gap"] as const;
  const data = r.split;
  return (
    <div className={css.stack}>
      <h5>{w.split}</h5>
      {data && r.elapsed !== null && r.elapsed > 0 && (
        <div aria-hidden="true" className={styles.bar}>
          {segments.map((k) => (
            <span key={k} data-tone={k} style={{ flexGrow: data[k] }} />
          ))}
        </div>
      )}
      <div className={styles.numbers}>
        {segments.map((k) => (
          <span key={k}>
            {w[k]} <b>{show(data?.[k] ?? null)}</b>
          </span>
        ))}
        {(["gross", "duplicate", "machine"] as const).map((k) => (
          <span key={k}>
            {w[k]} <b>{show(data?.[k] ?? null)}</b>
          </span>
        ))}
        <span>
          {w.tail} <b>{show(r.tail)}</b>
        </span>
        <span>
          {w.lag} <b>{show(r.lag)}</b>
        </span>
      </div>
    </div>
  );
}
function Window({
  w,
  r,
  side,
  input,
  update,
}: {
  w: Words;
  r: Timeline;
  side: FairSide;
  input: RecordInput;
  update: (n: RecordInput) => void;
}) {
  const add = useRef<HTMLButtonElement>(null),
    heading = useRef<HTMLHeadingElement>(null),
    root = useRef<HTMLDivElement>(null);
  const [limit, expand] = useState(8);
  const change = (values: Partial<RecordInput>) => update({ ...input, confirmed: false, ...values });
  function event(index: number, patch: Partial<Event>) {
    change({ work: input.work.map((e, i) => (i === index ? { ...e, ...patch } : e)) });
  }
  function append() {
    change({ work: [...input.work, { kind: "check", start: "", end: "" }] });
    const id = side + "-" + input.work.length;
    requestAnimationFrame(() =>
      root.current?.querySelector<HTMLSelectElement>('[data-ep-action="' + id + '"]')?.focus(),
    );
  }
  const error = (id: string) => r.errors.has(id);
  return (
    <div data-ep-side={side} className={styles.box} ref={root}>
      <h5 tabIndex={-1} ref={heading}>
        {w.base[side]} · {w.tries} {r.requests ?? "—"}
      </h5>
      <small>
        {w.logged} {r.counts.observed} · {w.branches} {r.counts.branches} · {w.visible} {r.counts.visible} ·{" "}
        {w.after} {r.counts.after}
      </small>
      <small>
        {w.status.failed} {r.counts.failed} · {w.status.rejected} {r.counts.rejected} · {w.status.late}{" "}
        {r.counts.late}
      </small>
      <small>{w.note}</small>
      <div className={css.columns}>
        {(["queue", "ready"] as const).map((k) => (
          <Numeric
            key={k}
            name={side + "-" + k}
            label={w[k]}
            value={input[k]}
            set={(value) => change({ [k]: value })}
            invalid={error(k)}
          />
        ))}
      </div>
      {r.jobs.slice(0, limit).map(({ i, source }) => {
        const changes = input.corrections[i] ?? {};
        return (
          <div className={styles.attempt} key={i} data-selected={source.selected}>
            <div className={css.line}>
              <strong>
                #{source.ordinal ?? "?"} · {w.status[source.status]}
              </strong>
              {source.selected && <b className={css.indicator}>{w.selected}</b>}
            </div>
            <small>
              {w.branches} {source.branches} · {w.visible} {source.visible}
              {source.edited ? " · " + w.changed : ""}
            </small>
            <div className={styles.grid}>
              {(["start", "end", "delivery"] as const).map((k) => {
                if (k === "delivery" && !source.selected) return null;
                const imported = source[k === "start" ? "startMs" : k === "end" ? "endMs" : "deliveredMs"];
                return (
                  <Numeric
                    key={k}
                    name={side + "-" + i + "-" + k}
                    label={w[k]}
                    value={imported === undefined ? (changes[k] ?? "") : String(imported / 1000)}
                    read={imported !== undefined}
                    invalid={error(i + "-" + k)}
                    set={(v) =>
                      change({ corrections: { ...input.corrections, [i]: { ...changes, [k]: v } } })
                    }
                  />
                );
              })}
            </div>
          </div>
        );
      })}
      {r.jobs.length > limit && (
        <button type="button" className="cc-link" data-ep-more={side} onClick={() => expand((n) => n + 8)}>
          + {r.jobs.length - limit} · {w.logged}
        </button>
      )}
      <strong>{w.work}</strong>
      <small>{w.actionNote}</small>
      {(r.counts.clarifications > 0 || r.edited) && (
        <small>
          {w.clarifications} ≥ {r.counts.clarifications}
          {r.edited ? " · " + w.changed : ""}
        </small>
      )}
      {input.work.map((e, n) => (
        <div key={n} className={styles.event}>
          <div className={css.line}>
            <label>
              {w.action} #{n + 1}
              <select
                data-ep-action={side + "-" + n}
                value={e.kind}
                onChange={(a) => event(n, { kind: a.target.value as Event["kind"] })}
              >
                {actions.map((k) => (
                  <option key={k} value={k}>
                    {w.kinds[k]}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="cc-link"
              type="button"
              data-ep-remove={side + "-" + n}
              onClick={() => {
                change({ work: input.work.filter((_, i) => i !== n) });
                requestAnimationFrame(() => add.current?.focus());
              }}
            >
              {w.remove} #{n + 1}
            </button>
          </div>
          <div className={styles.grid}>
            {(["start", "end"] as const).map((k) => (
              <Numeric
                key={k}
                name={side + "-work-" + n + "-" + k}
                value={e[k]}
                label={w[k]}
                invalid={error("event-" + n)}
                set={(v) => event(n, { [k]: v })}
              />
            ))}
          </div>
        </div>
      ))}
      <button
        type="button"
        className="cc-button"
        data-ep-add={side}
        ref={add}
        disabled={input.work.length >= maxRows}
        onClick={append}
      >
        {w.add}
      </button>
      <label>
        <input
          type="checkbox"
          data-ep-confirm={side}
          checked={input.confirmed}
          onChange={(e) => change({ confirmed: e.target.checked })}
        />{" "}
        {w.confirm}
      </label>
      {r.needs.length > 0 && (
        <ul className={styles.needs}>
          {r.needs.map((k) => (
            <li key={k} data-ep-need={k}>
              {w.problems[k]}
            </li>
          ))}
        </ul>
      )}
      {!!r.errors.size && (
        <button
          type="button"
          className="cc-link"
          data-ep-error={side}
          onClick={() => {
            expand(r.jobs.length);
            requestAnimationFrame(() =>
              root.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]')?.focus(),
            );
          }}
        >
          {w.jump}
        </button>
      )}
      <Breakdown w={w} r={r} />
      <button
        type="button"
        className="cc-link"
        data-ep-reset={side}
        onClick={() => {
          update(blankInput());
          heading.current?.focus();
        }}
      >
        {w.reset}
      </button>
    </div>
  );
}
const result = (w: Words, v: boolean | null) => (v === null ? w.missing : v ? w.exceeds : w.meets);
function Summary({ w, side, data }: { w: Words; side: FairSide; data: EffortReport }) {
  const row = data.rows[side],
    current = data.current[side];
  const noCap = axes.every((k) => data.limits[k] === null);
  return (
    <article className={styles.summary} data-ep-summary={side} data-over={String(current.over)}>
      <div className={css.line}>
        <h5>{w.base[side]}</h5>
        <b data-ep-status={side}>{noCap ? w.noBudget : result(w, current.over)}</b>
      </div>
      <div className={styles.values}>
        <span>
          {w.wall}
          <b data-ep-elapsed={side}>{show(row.elapsed)}</b>
        </span>
        <span>
          {w.human}
          <b data-ep-human={side}>{show(row.human)}</b>
        </span>
        <span>
          {w.touches}
          <b data-ep-touches={side}>{row.interactions ?? "—"}</b>
        </span>
      </div>
      <small>
        {w.quality} · {w.outcome[data.source?.outcome[side] ?? "unknown"]} · {w.tries} {row.requests ?? "—"}
      </small>
      {current.over &&
        axes
          .filter((k) => current.extra[k] > 0)
          .map((k) => (
            <small key={k}>
              {w.extra} · {w[k]} +{k === "deadline" ? show(current.extra[k]) : current.extra[k]}
            </small>
          ))}
    </article>
  );
}
function Effort({ locale, context, blind, onResult }: EffortPairProps) {
  const w = useMemo(() => effortWords(locale), [locale]);
  const [draft, write] = useState(startDraft);
  const [previous, back] = useState<typeof draft>();
  const set = (value: typeof draft) => {
    back(draft);
    write(value);
  };
  const data = useMemo(() => effortReport(context, draft, blind), [context, draft, blind]);
  const last = useRef("");
  useEffect(() => {
    const needs = (side: FairSide) => {
      const row = data.rows[side],
        fields: string[] = [];
      for (const j of row.jobs) {
        if (j.start === null) fields.push(j.i + "-start");
        if (j.end === null) fields.push(j.i + "-end");
        if (j.source.selected && j.delivery === null) fields.push(j.i + "-delivery");
      }
      for (const error of row.errors) fields.push(error);
      if (row.needs.includes("missingAction")) fields.push("add");
      if (!draft[side].confirmed) fields.push("confirm");
      return [...new Set(fields)];
    };
    const digest = { ...data.digest, fields: { a: needs("a"), b: needs("b") } };
    const next = JSON.stringify(digest);
    if (last.current === next) return;
    last.current = next;
    onResult(digest);
  }, [data, draft, onResult]);
  const cap = context.mode !== "delivery";
  const errors = axes.filter((k) => numberField(draft.limits[k], k === "deadline") === undefined);
  return (
    <section className={css.root} data-ep-desk="">
      <div className={css.line}>
        <h4>{w.title}</h4>
        {previous && (
          <button
            className={"cc-link " + styles.undo}
            data-ep-undo=""
            type="button"
            onClick={() => {
              write(previous);
              back(undefined);
            }}
          >
            {w.undo}
          </button>
        )}
        <span className={css.indicator}>
          {w.mode[context.mode]}
          {cap ? " · " + w.limit + " " + (context.mode === "first" ? 1 : context.limit) : ""}
        </span>
      </div>
      {context.sample && <small>{w.demoNote}</small>}
      <small>{w.lead}</small>
      <div className={css.highlight + " " + styles.limits}>
        <div className={css.columns}>
          {axes.map((k) => (
            <Numeric
              key={k}
              name={k}
              label={w[k]}
              value={draft.limits[k]}
              integer={k !== "deadline"}
              invalid={errors.includes(k)}
              set={(v) => set({ ...draft, limits: { ...draft.limits, [k]: v } })}
            />
          ))}
        </div>
        {errors.length > 0 && <small role="alert">{w.invalid}</small>}
        <button
          type="button"
          className="cc-link"
          data-ep-clear=""
          onClick={() => set({ ...draft, limits: noLimits() })}
        >
          {w.clear}
        </button>
      </div>
      <div className={styles.row} role="status">
        {sides.map((s) => (
          <Summary key={s} w={w} side={s} data={data} />
        ))}
      </div>
      <div className={css.line}>
        <strong>{w.compare}</strong>
        <span>
          {w.wall} {delta(data.elapsedDiff)} · {w.human} {delta(data.humanDiff)}
        </span>
      </div>
      {(data.risk || data.disputed || data.sidesDiffer) && (
        <div className={styles.warning}>
          {data.risk && <strong>{w.risk}</strong>}
          {data.disputed && <small>{w.disputed}</small>}
          {data.sidesDiffer && <small>{w.conditions}</small>}
        </div>
      )}
      <details className={css.panel} data-ep-record="">
        <summary>
          {w.work} · {w.split}
        </summary>
        <div className={styles.row}>
          {sides.map((s) => (
            <Window
              key={s}
              side={s}
              r={data.rows[s]}
              input={draft[s]}
              w={w}
              update={(v) => set({ ...draft, [s]: v })}
            />
          ))}
        </div>
      </details>
      <details className={css.panel} data-ep-scenarios="">
        <summary>{w.scenarios}</summary>
        <div className={css.stack}>
          <small>{w.scenarioNote}</small>
          {data.valid ? (
            <table className={styles.matrix}>
              <thead>
                <tr>
                  <th scope="col">{w.deadline}</th>
                  {sides.map((s) => (
                    <th scope="col" key={s}>
                      {w.base[s]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[
                  ...data.scenarios.map((v) => ({ ...v, label: show(v.deadline) })),
                  { ...data.once, label: w.once },
                  { ...data.handsOff, label: w.handsOff },
                ].map((row) => (
                  <tr key={row.label}>
                    <th scope="row">{row.label}</th>
                    {sides.map((s) => (
                      <td key={s}>{result(w, row[s].over)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <small>{w.invalid}</small>
          )}
        </div>
      </details>
      <details data-ep-share="" className={css.panel}>
        <summary>{w.share}</summary>
        {data.valid ? (
          <div className={css.stack}>
            <pre tabIndex={0} className={styles.preview} data-ep-json="">
              {data.summary}
            </pre>
            <a
              className="cc-link"
              data-ep-download=""
              href={"data:application/json;charset=utf-8," + encodeURIComponent(data.summary)}
              download="studio-delivery-cost.json"
            >
              {w.download}
            </a>
          </div>
        ) : (
          <small>{w.invalid}</small>
        )}
      </details>
    </section>
  );
}
export default function EffortPairDesk(props: EffortPairProps) {
  return <Effort key={props.context.token} {...props} />;
}
