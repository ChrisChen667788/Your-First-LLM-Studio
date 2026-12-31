"use client";

import { useState } from "react";
import { fmt } from "./crossover-copy";
import { gapCopy } from "./workload-time-text";
import { gapReview } from "./workload-time-review";
import {
  continuityOf,
  identityKeys,
  parseSpans,
  recoveryKind,
  timeCost,
  timingSchema,
  type Timing,
} from "./workload-time";
import type { Category, Job } from "./workload-types";
import css from "./Continuation.module.css";
import ui from "./Crossover.module.css";

type Key = keyof Timing;
type Fields = Partial<Record<Key, string>>;
type Props = {
  locale: string;
  value?: Timing;
  onChange: (t: Timing | undefined) => void;
  onValid?: (ok: boolean) => void;
};
const numbers: Key[] = ["readable", "opened", "decided", "sent", "connected", "ready", "usable", "input"];
function fields(value?: Timing): Fields {
  const entries = Object.entries(value ?? {}).filter(([, v]) => v !== undefined);
  return Object.fromEntries(
    entries.map(([k, v]) => [k, Array.isArray(v) ? v.map((x) => x.join("–")).join(", ") || "0" : String(v)]),
  );
}

function parse(input: Fields): { bad?: string; timing?: Timing } {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(input) as Key[]) {
    const v = input[key]?.trim();
    if (!v) continue;
    if (key === "blocks" || key === "away") {
      try {
        out[key] = parseSpans(v);
      } catch {
        return { bad: key };
      }
    } else if (numbers.includes(key)) {
      if (!/^\d+(\.\d+)?$/.test(v)) return { bad: key };
      out[key] = Number(v);
    } else out[key] = v;
  }
  if (!Object.keys(out).length) return {};
  const result = timingSchema.safeParse(out);
  return result.success ? { timing: result.data } : { bad: String(result.error.issues[0].path[0]) };
}

export function WorkloadTime({ locale, value, onChange, onValid }: Props) {
  const c = gapCopy(locale);
  const [draft, set] = useState(() => fields(value));
  const { timing, bad } = parse(draft);
  const summary = timing && timeCost(timing);
  const identity = continuityOf(timing ?? {});
  const sec = (value: Parameters<typeof fmt>[0]) => fmt(value, locale, true);
  function update(next: Fields) {
    set(next);
    const r = parse(next);
    onValid?.(!r.bad);
    if (!r.bad) onChange(r.timing);
  }
  function bind(key: Key) {
    return {
      value: draft[key] ?? "",
      "aria-invalid": bad === key,
      ["data-gap-" + key]: "",
      onChange: (e: { target: { value: string } }) => update({ ...draft, [key]: e.target.value }),
    };
  }
  function field(key: Key, label: string) {
    const interval = key === "blocks" || key === "away";
    const numeric = numbers.includes(key);
    return (
      <label key={key}>
        {label}
        {numeric && key !== "input" ? " (s)" : ""}
        <input
          type="text"
          inputMode={numeric ? "decimal" : "text"}
          autoComplete="off"
          maxLength={numeric ? 14 : interval ? 700 : 40}
          placeholder={interval ? "5–12, 20–28" : "—"}
          {...bind(key)}
        />
      </label>
    );
  }
  function choice(key: Key, label: string, options: Record<string, string>) {
    return (
      <label key={key}>
        {label}
        <select {...bind(key)}>
          <option value="">—</option>
          {Object.entries(options).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <details data-gap-editor="" className={css.box}>
      <summary>{c.title}</summary>
      <div className={css.study}>
        <small>{c.note}</small>
        <fieldset className={css.box}>
          <legend>{c.marks}</legend>
          <div className={css.columns}>
            {field("readable", c.readable)}
            {field("opened", c.opened)}
            {field("decided", c.decided)}
            {field("sent", c.sent)}
          </div>
          <small>{c.intervals}</small>
          {field("away", c.away)}
          {field("blocks", c.blocks)}
          {choice("cause", c.cause, {
            pause: c.pause,
            quit: c.quit,
            disconnect: c.disconnect,
            unknown: c.unknown,
          })}
        </fieldset>
        <details className={css.box} data-gap-resume-details="">
          <summary>{c.recovery}</summary>
          <div className={css.columns}>
            {choice("visible", c.visible, { kept: c.kept, lost: c.lost })}
            {choice("resume", c.resume, {
              read: c.actions.read,
              continue: c.actions.continue,
              restart: c.actions.restart,
            })}
            {field("connected", c.connected)}
            {field("ready", c.ready)}
            {field("usable", c.usable)}
          </div>
          <fieldset className={css.box}>
            <legend>{c.continuity}</legend>
            <div className={css.columns}>
              {identityKeys.map((k) => choice(k, c[k], { same: c.same, changed: c.changed }))}
            </div>
          </fieldset>
          <small>
            {c.continuity} · {c[identity.state]} {identity.changed.map((k) => c[k]).join(", ")}
          </small>
        </details>
        <details className={css.box} data-gap-match="">
          <summary>{c.pair}</summary>
          <small>{c.pairing}</small>
          <div className={css.columns}>
            {choice("pace", c.pace, { continuous: c.continuous, gap: c.delayed })}
            {choice("stage", c.stage, { draft: c.draft, check: c.check, final: c.final })}
            {field("device", c.device)}
            {field("setup", c.setup)}
            {field("input", c.input)}
            {field("output", c.output)}
          </div>
        </details>
        {bad && <small role="alert">{c.invalid}</small>}
        {summary && timing && (
          <div className={css.box} data-gap-totals="">
            <div className={ui.kv}>
              {c.read}
              <b data-gap-reading="">{sec(summary.readBounds)}</b>
            </div>
            <div className={ui.kv}>
              {c.wait}
              <b data-gap-wait="">{sec(summary.wait)}</b>
            </div>
            <div className={ui.kv}>
              {c.gap}
              <b>{sec(summary.gap)}</b>
            </div>
            {summary.excluded > 0 && (
              <small>
                {c.excluded} · {sec(summary.excluded)}
              </small>
            )}
            {summary.overlap > 0 && (
              <small>
                {c.overlap} · {sec(summary.overlap)}
              </small>
            )}
            {timing.resume && (
              <small>
                {c.resume} · {c.actions[recoveryKind(timing)]}
              </small>
            )}
            {timing.resume !== "read" && timing.sent !== undefined && (
              <small>
                {c.response} · {sec(summary.response)}
              </small>
            )}
          </div>
        )}
        <button
          type="button"
          data-gap-clear=""
          className="cc-link"
          disabled={!bad && !timing}
          onClick={() => update({})}
        >
          {c.clear}
        </button>
      </div>
    </details>
  );
}

export function WorkloadGaps({
  locale,
  jobs,
  categories,
}: {
  locale: string;
  jobs: Job[];
  categories: Category[];
}) {
  const c = gapCopy(locale);
  const sec = (v: Parameters<typeof fmt>[0]) => fmt(v, locale, true);
  return (
    <details data-gap-summary="" className={css.box}>
      <summary>{c.report}</summary>
      <div className={css.study}>
        <small>{c.scope}</small>
        {categories.map((category) => {
          const r = gapReview(jobs, category);
          return (
            <section key={category.id} className={css.box}>
              <strong>
                <bdi>{category.name}</bdi>
              </strong>
              <div className={ui.kv}>
                {c.count}
                <b>{r.count}</b>
              </div>
              <div className={ui.kv}>
                {c.gap}
                <b>{sec(r.range)}</b>
              </div>
              {r.observations.map((o) => (
                <small key={o.id}>
                  <bdi>{o.id}</bdi> ·{" "}
                  {o.pace === "gap" ? c.delayed : o.pace === "continuous" ? c.continuous : c.unknown} ·{" "}
                  {sec(o.gap)}
                  <br />
                  {c.response} · {sec(o.response)}
                  {o.cause && " · " + c[o.cause]}
                </small>
              ))}
              {r.links.length ? (
                <div className={css.study}>
                  <div className={ui.kv}>
                    {c.matched}
                    <b>{r.links.length}</b>
                  </div>
                  {r.links.map((pair) => (
                    <small key={pair.id}>
                      {pair.id} ↔ {pair.controls.join(", ")} · {sec(pair.difference)}
                    </small>
                  ))}
                  <div className={ui.kv}>
                    {c.excess}
                    <b>{sec(r.extra)}</b>
                  </div>
                  <div className={ui.kv}>
                    {c.actual}
                    <b>{sec(r.actual)}</b>
                  </div>
                  <div className={ui.kv}>
                    {c.adjusted}
                    <b>{sec(r.projected)}</b>
                  </div>
                  {r.flip && <strong data-gap-flip="">{c.flip}</strong>}
                </div>
              ) : (
                <small>{c.unpaired}</small>
              )}
            </section>
          );
        })}
      </div>
    </details>
  );
}
