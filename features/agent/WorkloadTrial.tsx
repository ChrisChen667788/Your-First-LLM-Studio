"use client";
import { useLayoutEffect, useRef, useState } from "react";
import { fmt } from "./crossover-copy";
import { route, type Category, type Job } from "./workload-types";
import {
  carry,
  confirm,
  eligible,
  inherit,
  invalidate,
  match,
  narrower,
  observation,
  preview,
  register,
  trialState,
  type Trial,
  type Exception,
  type Change,
  type Study,
} from "./workload-trial";
import { trialText, type TrialText } from "./workload-trial-text";
import css from "./Continuation.module.css";
import ui from "./Crossover.module.css";

type Props = {
  locale: string;
  jobs: Job[];
  categories: Category[];
  sample: boolean;
  value?: Trial;
  onChange: (v: Trial | undefined) => void;
  onCarry: (rule: Exception) => void;
};

function options(labels: Record<string, string>) {
  return Object.entries(labels).map(([v, label]) => (
    <option key={v} value={v}>
      {label}
    </option>
  ));
}
function RangeInput({
  c,
  rule,
  base,
  edit,
}: {
  c: TrialText;
  rule: Exception;
  base?: Exception;
  edit: (v: Exception) => void;
}) {
  return (
    <>
      <label>
        {c.stage}
        <select
          data-trial-stage=""
          value={rule.stage ?? ""}
          disabled={!!base?.stage}
          onChange={(e) => edit({ ...rule, stage: (e.target.value || undefined) as Exception["stage"] })}
        >
          <option value="">{c.any}</option>
          {options(c.stages)}
        </select>
      </label>
      <label>
        {c.privacy}
        <select
          data-trial-privacy=""
          value={String(rule.privacy ?? "")}
          disabled={base?.privacy !== undefined}
          onChange={(e) =>
            edit({ ...rule, privacy: e.target.value === "" ? undefined : e.target.value === "true" })
          }
        >
          <option value="">{c.any}</option>
          <option value="true">{c.yes}</option>
          <option value="false">{c.no}</option>
        </select>
      </label>
      <label>
        {c.gap}
        <input
          type="number"
          data-trial-gap=""
          step="any"
          min={base?.gap ?? 0}
          max="604800"
          placeholder={c.any}
          value={rule.gap ?? ""}
          onChange={(e) => edit({ ...rule, gap: e.target.value === "" ? undefined : e.target.valueAsNumber })}
        />
      </label>
    </>
  );
}
function criteria(rule: Exception, c: TrialText) {
  return (
    [
      rule.stage ? c.stages[rule.stage] : undefined,
      rule.privacy !== undefined ? c.privacy + " · " + (rule.privacy ? c.yes : c.no) : undefined,
      rule.gap !== undefined ? c.gap + " ≥ " + rule.gap : undefined,
    ]
      .filter(Boolean)
      .join(" / ") || c.any
  );
}

function Replay({
  rule,
  jobs,
  study,
  c,
  locale,
}: {
  rule: Exception;
  jobs: Job[];
  study: Study;
  c: TrialText;
  locale: string;
}) {
  const r = preview(rule, jobs, study);
  return (
    <section className={css.box} data-trial-preview="">
      <strong>{c.replay}</strong>
      <small>{c.before}</small>
      <div className={ui.kv}>
        <span>{c.inside}</span>
        <b>{r.inside.length}</b>
      </div>
      <div className={ui.kv}>
        <span>{c.outside}</span>
        <b>{r.unchanged}</b>
      </div>
      <div className={ui.kv}>
        <span>{c.displaced}</span>
        <b>{r.displaced.length}</b>
      </div>
      <div className={ui.kv}>
        <span>{c.unverified}</span>
        <b>{r.unknown.length}</b>
      </div>
      <div className={ui.kv}>
        <span>{c.risks}</span>
        <b>{r.risks.length}</b>
      </div>
      <details data-trial-jobs="">
        <summary>{c.jobs}</summary>
        {jobs
          .filter((j) => !j.trial)
          .map((j) => (
            <p key={j.id}>
              <bdi>{j.id}</bdi> · {c[match(rule, j)]} · {c.route[route(j)]}
              {r.risks.includes(j) && <strong data-risk=""> · {c.risks}</strong>}
            </p>
          ))}
      </details>
      <div className={ui.kv}>
        <span>{c.overhead}</span>
        <b>{fmt(r.overhead, locale, true)}</b>
      </div>
      <div className={ui.kv}>
        <span>{c.loss}</span>
        <b>{fmt(r.incomplete ? undefined : r.loss, locale, true)}</b>
      </div>
      <div className={ui.kv}>
        <span>{c.minimum}</span>
        <strong data-trial-min="">{r.minimum ?? "—"}</strong>
      </div>
      {r.incomplete ? <small>{c.noMatch}</small> : r.minimum === undefined && <small>{c.noGain}</small>}
      {!!r.ledger.length && (
        <details>
          <summary>{c.order}</summary>
          {r.ledger.map((row) => (
            <p key={row.id}>
              <bdi>{row.id}</bdi> · +{fmt(row.saved, locale, true)} → {fmt(row.accrued, locale, true)}
            </p>
          ))}
        </details>
      )}
      {!r.repeated && <small>{c.empty}</small>}
    </section>
  );
}

function Draft({
  c,
  candidates,
  categories,
  locale,
  value,
  jobs,
  onChange,
  sample,
}: Props & { c: TrialText; candidates: Category[] }) {
  const [rule, select] = useState<Exception>(
    value?.draft ?? { task: candidates[0]?.id, stop: "miss", veto: "risk" },
  );
  const [study, set] = useState<Study>({ days: 7, learning: sample ? 0 : NaN, check: sample ? 0 : NaN });
  const [ok, mark] = useState(false);
  function edit(v: Exception) {
    select(v);
    mark(false);
  }
  const valid = trialState.safeParse({ draft: rule, study }).success;
  const prior = jobs.some((j) => j.trial);
  const category = candidates.find((x) => x.id === rule.task);
  const ready = !!category && valid && !prior && preview(rule, jobs, study).repeated;
  return (
    <>
      {value?.draft && (
        <section className={ui.feature} data-trial-inherited="">
          <strong>{c.inherited}</strong>
          <bdi>{categories.find((item) => item.id === value.draft.task)?.name ?? c.unknown}</bdi>
          <span>{criteria(value.draft, c)}</span>
          <small>
            {c.stop} · {c.stops[value.draft.stop]}
            <br />
            {c.veto} · {c.vetoes[value.draft.veto]}
          </small>
        </section>
      )}
      {prior && <p className="cc-notice">{c.stale}</p>}
      {!candidates.length ? (
        <p>{c.empty}</p>
      ) : (
        <>
          <fieldset className={css.box}>
            <legend>{c.rule}</legend>
            <label>
              {c.task}
              <select
                data-trial-task=""
                value={rule.task}
                onChange={(e) =>
                  edit(
                    value?.draft.task === e.target.value
                      ? value.draft
                      : { task: e.target.value, stop: "miss", veto: "risk" },
                  )
                }
              >
                {!category && (
                  <option disabled value={rule.task}>
                    {c.unknown}
                  </option>
                )}
                {candidates.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
            {category && (
              <bdi>
                {category.planned} → {category.original}
              </bdi>
            )}
            <div className={css.columns}>
              <RangeInput rule={rule} edit={edit} c={c} />
              <label>
                {c.stop}
                <select
                  data-trial-stop=""
                  value={rule.stop}
                  onChange={(e) => edit({ ...rule, stop: e.target.value as Exception["stop"] })}
                >
                  {options(c.stops)}
                </select>
              </label>
              <label>
                {c.veto}
                <select
                  data-trial-veto=""
                  value={rule.veto}
                  onChange={(e) => edit({ ...rule, veto: e.target.value as Exception["veto"] })}
                >
                  {options(c.vetoes)}
                </select>
              </label>
              {(["days", "learning", "check"] as const).map((k) => (
                <label key={k}>
                  {k === "days" ? c.window : c[k]}
                  <input
                    type="number"
                    required
                    data-trial-cost={k}
                    min={k === "days" ? 1 : 0}
                    max={k === "days" ? 7 : 604800}
                    step={k === "days" ? 1 : "any"}
                    value={Number.isFinite(study[k]) ? study[k] : ""}
                    onChange={(e) => {
                      set({ ...study, [k]: e.target.valueAsNumber });
                      mark(false);
                    }}
                  />
                </label>
              ))}
            </div>
          </fieldset>
          {valid && category ? (
            <Replay {...{ locale, c, rule, jobs, study }} />
          ) : (
            <small role="status">{c.limits}</small>
          )}
          <label>
            <input
              type="checkbox"
              data-trial-start-check=""
              disabled={!ready}
              checked={ok}
              onChange={(e) => mark(e.target.checked)}
            />
            {c.acknowledge}
          </label>
          <button
            type="button"
            className="cc-primary"
            data-trial-start=""
            disabled={!ready || !ok}
            onClick={() => onChange(register(rule, study, jobs, candidates, ok))}
          >
            {c.start}
          </button>
        </>
      )}
    </>
  );
}

function Review({
  c,
  value,
  jobs,
  categories,
  locale,
  onChange,
  onCarry,
  sample,
}: Props & { c: TrialText; value: Trial }) {
  const { draft: rule, study: locked, follow } = value;
  const study = locked!;
  const [action, pick] = useState<Change["action"] | "">("");
  const [reason, why] = useState<Change["reason"] | "">("");
  const [scope, adjust] = useState<Exception>(rule);
  const [ok, mark] = useState(false);
  const original = categories.find((cat) => cat.id === rule.task);
  const live = !!original && !original.fixed && original.original !== original.planned;
  const report = observation(rule, study, jobs);
  const narrowing = action === "narrow";
  const valid = !narrowing || (narrower(rule, scope) && trialState.safeParse({ draft: scope, study }).success);
  const analysis = narrowing && valid ? observation(scope, study, jobs) : report;
  const next = live ? carry(value, jobs) : undefined;
  const ready = action === "revert" || (!!action && valid && live && analysis.safe);
  const prior = jobs.some((j) => j.trial);
  function save() {
    if (ok && ready && action && reason)
      onChange(confirm(value, { action, reason, scope: narrowing ? scope : undefined }, jobs, ok));
  }
  return (
    <>
      <section className={ui.feature} data-trial-locked="">
        <strong>
          {c.locked} · {c.period} 1–{study.days}
        </strong>
        <bdi>
          {original?.name} · {original?.planned} → {original?.original}
        </bdi>
        <div>{criteria(rule, c)}</div>
        <small>
          {c.stop} · {c.stops[rule.stop]}
          <br />
          {c.veto} · {c.vetoes[rule.veto]}
        </small>
        <small>
          {c.learning} · {study.learning}
          <br />
          {c.check} · {study.check}
        </small>
      </section>
      <details>
        <summary>{c.replay}</summary>
        <Replay {...{ locale, c, rule, jobs, study }} />
      </details>
      <div className={css.box} data-trial-actual="">
        <p>{c.log}</p>
        <div className={ui.kv}>
          <span>{c.inside}</span>
          <b>{report.inside.length}</b>
        </div>
        <div className={ui.kv}>
          <span>{c.unverified}</span>
          <b>{report.unknown.length}</b>
        </div>
        <div className={ui.kv}>
          <span>{c.applied}</span>
          <b>{report.applied.length}</b>
        </div>
        <div className={ui.kv}>
          <span>{c.delivery}</span>
          <b>{report.onTime.length}</b>
        </div>
        <div className={ui.kv}>
          <span>{c.paired}</span>
          <b>{report.paired}</b>
        </div>
        <div className={ui.kv}>
          <span>{c.net}</span>
          <b>{fmt(report.net, locale, true)}</b>
        </div>
        {(report.risks.length > 0 || report.stopped) && <strong data-risk="">{c.stopped}</strong>}
      </div>
      {follow ? (
        <section className={ui.feature} data-trial-follow={follow.action}>
          <strong>
            {c.action} · {c.actions[follow.action]}
          </strong>
          {follow.scope && <div>{criteria(follow.scope, c)}</div>}
          <span>
            {c.reason} · {c.rationale[follow.reason]}
          </span>
          {next && !sample && (
            <button type="button" className="cc-button" data-trial-carry="" onClick={() => onCarry(next)}>
              {c.carry}
            </button>
          )}
        </section>
      ) : (
        <fieldset className={css.box}>
          <legend>{c.action}</legend>
          <label>
            {c.action}
            <select
              data-trial-action=""
              value={action}
              onChange={(e) => {
                pick(e.target.value as Change["action"]);
                mark(false);
              }}
            >
              <option value="">—</option>
              <option value="keep" disabled={!report.safe || !live}>
                {c.actions.keep}
              </option>
              <option value="narrow" disabled={!live}>
                {c.actions.narrow}
              </option>
              <option value="revert">{c.actions.revert}</option>
            </select>
          </label>
          {narrowing && (
            <>
              <RangeInput
                c={c}
                rule={scope}
                base={rule}
                edit={(v) => {
                  adjust(v);
                  mark(false);
                }}
              />
              {!valid ? (
                <small>{c.narrow}</small>
              ) : (
                <small>
                  {c.applied} · {analysis.applied.length} / {analysis.inside.length}
                </small>
              )}
            </>
          )}
          {action !== "revert" && !analysis.safe && <small>{c.evidence}</small>}
          <label>
            {c.reason}
            <select
              data-trial-reason=""
              value={reason}
              onChange={(e) => {
                why(e.target.value as Change["reason"]);
                mark(false);
              }}
            >
              <option value="">—</option>
              {options(c.rationale)}
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              data-trial-confirm=""
              disabled={!ready || !reason}
              checked={ok}
              onChange={(e) => mark(e.target.checked)}
            />
            {c.approve}
          </label>
          <button
            type="button"
            className="cc-primary"
            data-trial-save=""
            disabled={!ok || !ready || !reason}
            onClick={save}
          >
            {c.save}
          </button>
        </fieldset>
      )}
      {!follow && prior ? (
        <small>{c.stale}</small>
      ) : (
        <button
          type="button"
          className="cc-link"
          data-trial-undo=""
          onClick={() => onChange(follow ? invalidate(value) : undefined)}
        >
          {c.undo}
        </button>
      )}
    </>
  );
}

export function WorkloadTrial(props: Props) {
  const { locale, value, jobs, categories, sample } = props;
  const c = trialText(locale);
  const ref = useRef<HTMLElement>(null);
  const step = value?.follow ? 2 : value?.study ? 1 : 0;
  const before = useRef(step);
  useLayoutEffect(() => {
    if (before.current !== step) {
      before.current = step;
      ref.current?.focus();
    }
  }, [step]);
  return (
    <section className={css.study} data-work-trial="" ref={ref} tabIndex={-1} aria-label={c.title}>
      <h3>{c.title}</h3>
      <small>
        {sample && c.sample + " · "}
        {c.hint}
      </small>
      {value?.study ? (
        <Review key={step} {...props} value={value} c={c} />
      ) : (
        <Draft {...props} c={c} candidates={eligible(categories, jobs)} />
      )}
    </section>
  );
}
