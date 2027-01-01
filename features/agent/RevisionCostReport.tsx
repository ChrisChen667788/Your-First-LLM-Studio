"use client";
import { useState } from "react";
import { fmt } from "./crossover-copy";
import type { costWords } from "./revision-cost-copy";
import {
  compareRegistration,
  correctionEffect,
  costSchema,
  costWeek,
  disputed,
  modes,
  operations,
  seconds,
  totalOperations,
  type Pair,
  type CostState,
  type Coverage,
} from "./revision-cost";
import type { Entry } from "./workload-records";
import type { Category } from "./workload-types";
import css from "./Continuation.module.css";
import ui from "./Crossover.module.css";

export type ReportProps = {
  locale: string;
  jobs: Entry[];
  categories: Category[];
  job: Entry;
  coverage: Coverage;
  costs: Record<string, CostState>;
  value?: CostState;
  onChange: (x: CostState) => void | boolean;
  draftId?: string;
};
type Words = ReturnType<typeof costWords>;
export function ObservationSummary({ pair, c, locale }: { pair: Pair; c: Words; locale: string }) {
  const report = compareRegistration(pair);
  return (
    <>
      <small>
        {c.first} · {c.mode[pair.first]} · {c.fields} {pair.fields}
      </small>
      <div className={css.columns}>
        {modes.map((k) => {
          const o = pair[k];
          if (!o) return null;
          return (
            <article className={css.study} key={k}>
              <b>
                {c.mode[k]} · {fmt(seconds(o), locale, true)}
              </b>
              <div>
                {c.stats} · {o.missed} / {o.wrong} / {o.open}
              </div>
              <details>
                <summary>
                  {c.actions} · {totalOperations(o)}
                </summary>
                {operations.map((key) => (
                  <div key={key} className={ui.kv}>
                    <span>{c.ops[key]}</span>
                    <b>{o.counts[key]}</b>
                  </div>
                ))}
              </details>
            </article>
          );
        })}
      </div>
      <div role="status" data-cost-result="" tabIndex={-1} data-cost-saved-actions={report.actions}>
        {report.limit ? (
          c.limit[report.limit]
        ) : (
          <strong>
            {c.delta} · {fmt(report.seconds, locale, true)} · {c.actions} {report.actions}
          </strong>
        )}
      </div>
    </>
  );
}

export function Week(p: ReportProps & { c: Words }) {
  const { c, categories, job, locale } = p;
  const report = costWeek(p.jobs, categories, p.costs, p.coverage);
  const [seconds, setSeconds] = useState("");
  const [risk, setRisk] = useState(false);
  const cat = categories.find((x) => x.id === job.task);
  const sensitivity = cat && seconds !== "" ? disputed(job, cat, Number(seconds), risk) : undefined;
  const s = (n?: number) => fmt(n, locale, true);
  return (
    <details className={css.box} data-cost-week="">
      <summary>{c.weekTitle}</summary>
      <div className={css.study}>
        <div className={ui.kv}>
          <span>{c.gross}</span>
          <b>{s(report.gross)}</b>
        </div>
        <div className={ui.kv}>
          <span>
            {c.bill} · {report.observed} / {report.recorded}
          </span>
          <b>{s(report.totalOverhead)}</b>
        </div>
        <div className={ui.kv}>
          <span>{c.net}</span>
          <b>{s(report.net)}</b>
        </div>
        <strong>
          {c.subset} · {report.paired} / {report.recorded}
        </strong>
        <div className={ui.kv}>
          <span>{c.gross}</span>
          <b>{s(report.pairedGross)}</b>
        </div>
        <div className={ui.kv}>
          <span>{c.bill}</span>
          <b>{s(report.overhead)}</b>
        </div>
        <div className={ui.kv}>
          <span>{c.net}</span>
          <b>{s(report.pairedNet)}</b>
        </div>
        <small>{c.groups}</small>
        {report.groups.map((g, i) => (
          <div key={i} className={ui.kv}>
            <span>
              <bdi>{categories.find((x) => x.id === g.task)?.name}</bdi> · {c.version} {g.versions} ·{" "}
              {c.scope[g.scope]}
            </span>
            <b>
              {g.faster} / {g.pairs} / {g.count}
            </b>
          </div>
        ))}
        <strong>{c.disputed}</strong>
        <label>
          {c.redo} · {s(job.costs.redo)}
          <input
            type="number"
            data-cost-disputed=""
            min={0}
            max={job.costs.redo}
            step="any"
            value={seconds}
            onChange={(e) => setSeconds(e.target.value)}
          />
        </label>
        <label>
          <input type="checkbox" checked={risk} onChange={(e) => setRisk(e.target.checked)} />
          {c.issueRisk}
        </label>
        <div role="status">
          {sensitivity ? (
            <>
              {(["charged", "excluded"] as const).map((k) => (
                <div key={k} className={ui.kv}>
                  <span>
                    {c[k]} · {c.verdict[sensitivity[k].verdict]}
                  </span>
                  <b>{s(sensitivity[k].net)}</b>
                </div>
              ))}
              {sensitivity.sensitive && <strong>{c.sensitive}</strong>}
            </>
          ) : (
            c.needCosts
          )}
        </div>
      </div>
    </details>
  );
}
export function Corrections({ c, value, onChange, draftId }: ReportProps & { c: Words }) {
  const v = value?.correction?.draft === draftId ? value?.correction : undefined;
  const [requirements, setRequirements] = useState(v?.requirements ?? "unknown");
  const [materials, setMaterials] = useState(v?.materials ?? "unknown");
  const [original, setOriginal] = useState(String(v?.original ?? ""));
  const [candidate, setCandidate] = useState(String(v?.candidate ?? ""));
  const check =
    original && candidate
      ? costSchema.safeParse({
          ...value,
          correction: {
            draft: draftId,
            original: Number(original),
            candidate: Number(candidate),
            requirements,
            materials,
          },
        })
      : undefined;
  const next = check?.success ? check.data : undefined;
  const effect = next?.correction && correctionEffect(next.correction);
  return (
    <details className={css.box} data-cost-corrections="">
      <summary>{c.compare}</summary>
      <div className={css.columns}>
        <label>
          {c.requirements}
          <select
            value={requirements}
            onChange={(e) => setRequirements(e.target.value as typeof requirements)}
          >
            <option value="unknown">{c.unknown}</option>
            <option value="same">{c.same}</option>
            <option value="different">{c.different}</option>
          </select>
        </label>
        <label>
          {c.materials}
          <select value={materials} onChange={(e) => setMaterials(e.target.value as typeof materials)}>
            <option value="unknown">{c.unknown}</option>
            <option value="same">{c.same}</option>
            <option value="extra">{c.extraInfo}</option>
          </select>
        </label>
        <label>
          {c.original}
          <input
            type="number"
            min="0"
            max="100000"
            value={original}
            onChange={(e) => setOriginal(e.target.value)}
          />
        </label>
        <label>
          {c.candidate}
          <input
            type="number"
            min="0"
            max="100000"
            value={candidate}
            onChange={(e) => setCandidate(e.target.value)}
          />
        </label>
      </div>
      <div role="status">
        {effect?.fewer !== undefined
          ? (effect.type === "same" ? c.fewer : c.unpaired) + " · " + effect.fewer
          : c.unknown}
      </div>
      <button
        type="button"
        className="cc-button"
        disabled={!next || JSON.stringify(v) === JSON.stringify(next.correction)}
        onClick={() => next && onChange(next)}
      >
        {c.save}
      </button>
    </details>
  );
}
