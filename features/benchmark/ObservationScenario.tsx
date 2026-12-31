"use client";
import { useMemo, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { saveLocal } from "./PortableQueue";
import { scenarioText } from "./observation-scenario-text";
import {
  compareScenario,
  scenarioPreferences,
  scenarioFollowup,
  followupCounts,
  scenarioCounts,
  validScenario,
  type ScenarioSample,
} from "./observation-scenario";
import css from "./PortableReview.module.css";

const action = "analysis-action";
const sides = ["A", "B"] as const;
const states = ["absent", "resident"] as const;
const integer = (v: string) => (/^\d{1,8}$/.test(v) ? Number(v) : NaN);
function range(value: { low: number; high: number }) {
  if (value.low === value.high) return Math.round(value.low * 1000) / 10 + "%";
  // Round outwards so that narrow non-zero uncertainty remains visible.
  return Math.floor(value.low * 1000 + 1e-9) / 10 + "–" + Math.ceil(value.high * 1000 - 1e-9) / 10 + "%";
}

export function ObservationScenario({
  samples,
  batchKey,
}: {
  samples: readonly ScenarioSample[];
  batchKey?: string;
}) {
  const t = useInterfaceText(),
    c = scenarioText(t);
  const batch = batchKey ?? JSON.stringify(samples.map((r) => [r.candidate, r.attempt]));
  const [selection, select] = useState({ batch, A: "", B: "" });
  // Invalidate both sides before another batch can render under an old selection.
  // Limits and the current budget remain independent of imported material.
  const current = selection.batch === batch ? selection : { batch, A: "", B: "" };
  if (current !== selection) select(current);
  const { A: left, B: right } = current;
  const [share, setShare] = useState("50"),
    [end, setEnd] = useState("10000"),
    [first, setFirst] = useState("");
  const [budget, setBudget] = useState("60");
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const choices = useMemo(
    () => [...new Map(samples.filter((r) => r.candidate.trim()).map((s) => [s.candidate, s.label] as const))],
    [samples],
  );
  const a = choices.findIndex(([k]) => k === left),
    b = choices.findIndex(([k]) => k === right);
  const limits = useMemo(
    () => ({ share: integer(share), end: integer(end), first: first === "" ? null : integer(first) }),
    [share, end, first],
  );
  const seconds = integer(budget);
  const valid = validScenario(limits) && Number.isInteger(seconds) && seconds <= 86400;
  const report = useMemo(
    () => compareScenario(samples, left, right, limits, seconds * 1000),
    [samples, left, right, limits, seconds],
  );
  const past = useMemo(() => scenarioFollowup(samples, limits), [samples, limits]);
  const pastOnly = past.tasks.length > 0 && samples.every((row) => row.previousFail && !row.condition);
  const summary = report && !pastOnly ? scenarioCounts(report) : followupCounts(past);
  const controls = [
    ["share", c.share + " (%)", share, setShare, 100],
    ["first", c.first + " (ms)", first, setFirst, 86400000],
    ["end", c.end + " (ms)", end, setEnd, 86400000],
    ["budget", c.budget, budget, setBudget, 86400],
  ] as const;
  return (
    <details className={css.panel} data-scenario="">
      <summary>{c.title}</summary>
      <p>{pastOnly ? c.recovery : c.hint}</p>
      {pastOnly ? null : choices.length < 2 ? (
        <p className={css.note}>{c.missingPair}</p>
      ) : (
        <div className={css.sourceGrid}>
          {sides.map((side) => (
            <label key={side}>
              {c.candidate} {side}
              <select
                data-scenario-side={side}
                value={(side === "A" ? a : b) + 1}
                onChange={(e) => select({ ...current, [side]: choices[+e.target.value - 1]?.[0] ?? "" })}
              >
                <option value={0}>{c.choose}</option>
                {choices.map(([id, name], index) => (
                  <option key={id} disabled={index === (side === "A" ? b : a)} value={index + 1}>
                    {index + 1} · {name}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}
      <div className={css.sourceGrid}>
        {controls.map(([key, label, value, change, max]) => (
          <label className={css.paste} key={key}>
            {label}
            <input
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              max={max}
              autoComplete="off"
              style={{
                maxWidth: "100%",
                width: "100%",
                minWidth: 0,
                minHeight: 44,
                background: "var(--paper)",
                color: "var(--ink)",
                border: "1px solid var(--control)",
                borderRadius: "var(--radius-small)",
                padding: "6px 8px",
                font: "inherit",
              }}
              data-scenario-share={key === "share" ? "" : undefined}
              data-scenario-budget={key === "budget" ? "" : undefined}
              data-scenario-first={key === "first" ? "" : undefined}
              data-scenario-end={key === "end" ? "" : undefined}
              aria-invalid={!(key === "first" && !value) && !(integer(value) <= max)}
              value={value}
              onChange={(e) => {
                setMessage("");
                change(e.target.value);
              }}
            />
          </label>
        ))}
      </div>
      {!valid && <p role="alert">{c.invalid}</p>}
      <div className={css.actions}>
        {(["save", "restore", "clear"] as const).map((op) => (
          <button
            type="button"
            key={op}
            data-scenario-prefs={op}
            className={action}
            disabled={op === "save" && !valid}
            onClick={() => {
              const saved = scenarioPreferences(op, limits);
              if (typeof saved === "object") {
                setShare(String(saved.share));
                setEnd(String(saved.end));
                setFirst(saved.first === null ? "" : String(saved.first));
              }
              setMessage(saved ? c[op] + " · " + c.done : c.unavailable);
            }}
          >
            {c[op]}
          </button>
        ))}
      </div>
      <div role="status">{message}</div>
      {valid && past.tasks.length > 0 && (
        <details className={css.panel} data-scenario-history="">
          <summary>
            {c.old} · {past.tasks.length}
          </summary>
          {!pastOnly && <p>{c.recovery}</p>}
          <div className={css.matches} tabIndex={0} role="region" aria-label={c.old}>
            {past.tasks.map((row, i) => (
              <div key={i} className={css.card} data-scenario-past="">
                <strong>
                  #{row.task} · <bdi>{row.label}</bdi>
                  {row.critical && " · " + c.required}
                </strong>
                <p>
                  {row.pass === null ? c.missed : row.pass ? c.fixed : c.wrong}
                  {row.over && " · " + c.late}
                </p>
                {!!row.sources.length && (
                  <p>
                    {c.verify} · {row.sources.map((key) => c[key]).join(" · ")}
                  </p>
                )}
              </div>
            ))}
          </div>
        </details>
      )}
      {valid && report && (
        <div data-scenario-result="">
          <div role="status" aria-live="polite">
            <p>
              {c.common} {report.tasks.length} · {c.excluded} {report.excluded} · {c.duplicates}{" "}
              {report.duplicates} · {c.conflict} {report.conflicts}
            </p>
            {report.hold && (
              <p className={css.note}>
                <strong>{report.blocked ? c.blocked : c.hold}</strong>
              </p>
            )}
            {report.latencyReversal && <p data-scenario-speed="">{c.latencyReversal}</p>}
            {report.reversal && <p data-scenario-reversal="">{c.reversal}</p>}
          </div>
          {report.tasks.length > 0 && (
            <>
              <p>{c.method}</p>
              <div className={css.sourceGrid}>
                {(["resident", "absent", "mixed"] as const).map((mode) => (
                  <div className={css.tile} data-scenario-state={mode} key={mode}>
                    <div>
                      {c[mode]} · {mode === "mixed" ? limits.share : mode === "absent" ? 100 : 0}%
                    </div>
                    <div>{c.rate}</div>
                    {sides.map((side) => {
                      const v = report[mode][side];
                      return (
                        <div key={side}>
                          <strong>
                            {side} · {range(v)}
                          </strong>
                          {v.time !== null && (
                            <div>
                              {c.average} {Math.round(v.time * 10) / 10} ms
                            </div>
                          )}
                          {mode !== "mixed" && (
                            <p>
                              {c.samples} {v.eligible} · {c.wrong} {v.wrong} · {c.late} {v.late} · {c.missed}{" "}
                              {v.unknown}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
              <details data-scenario-tasks="">
                <summary>{c.detail}</summary>
                <div className={css.matches} role="region" aria-label={c.detail} tabIndex={0}>
                  {report.tasks.map((row) => (
                    <div key={row.task} className={css.card}>
                      <strong>
                        #{row.task}
                        {row.critical && " · " + c.required}
                        {row.old && " · " + c.old}
                      </strong>
                      {states.map((state) => (
                        <div key={state} className={css.scopeLine}>
                          <b>{c[state]}</b>
                          {sides.map((k) => {
                            const v = row[state][k];
                            return (
                              <div key={k}>
                                {k} · {range(v)}
                                {v.recovered && " · " + c.fixed}
                                {!!v.wrong && " · " + c.wrong + " " + v.wrong}
                                {!!v.late && " · " + c.late + " " + v.late}
                                {!!v.missing && " · " + c.missed + " " + v.missing}
                              </div>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </details>
              <div className={css.card} data-scenario-plan="">
                <strong>{c.plan}</strong>
                <p>
                  {c.verify} {report.checks} · {c.inBudget} {report.calls} · {c.floor}{" "}
                  {Math.round(report.min * 10) / 10} ms
                </p>
                <p>
                  {c.unknown} {report.unknown} · {c.deferred} {report.deferred}
                </p>
                <p>{c.caution}</p>
                {!!report.gaps.length && (
                  <div className={css.matches} role="region" aria-label={c.plan} tabIndex={0}>
                    {report.gaps.map((g, i) => (
                      <div className={css.batch} key={i}>
                        <span>
                          {g.side} · #{g.task} · {c[g.state]}
                          {g.critical && " · " + c.required}
                          {g.old && " · " + c.old}
                        </span>
                        <span>
                          {g.action === "verify"
                            ? c.verify
                            : g.min == null
                              ? c.unknown
                              : (report.plan.includes(g) ? c.collect : c.deferred) + " · " + g.min + " ms"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
      {valid && (report || !!past.tasks.length) && (
        <details data-scenario-preview="" className={css.panel}>
          <summary>{c.preview}</summary>
          <pre data-scenario-counts="" dir="ltr">
            {summary}
          </pre>
          <button
            type="button"
            className={action}
            data-scenario-download=""
            onClick={() => {
              try {
                saveLocal(summary, "scenario-counts.json");
                setError(false);
              } catch {
                setError(true);
              }
            }}
          >
            {c.download}
          </button>
          {error && <p role="alert">{c.failed}</p>}
        </details>
      )}
    </details>
  );
}
