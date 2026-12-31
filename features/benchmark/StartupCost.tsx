"use client";
import { useId, useRef, useState } from "react";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import type { StartupPair } from "./startup-pairs";
import {
  costDelta,
  dailyWait,
  readCostCandidate,
  shareDailyWait,
  type CostIssue,
  type CostReport,
  type Goal,
} from "./startup-cost";
import { costLabels } from "./startup-cost-labels";
import css from "./DeviceInsight.module.css";
import styles from "./StartupPairs.module.css";

function useText() {
  const { locale } = useLocale();
  const labels = costLabels(useInterfaceText());
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  function ms(n: number, sign = false) {
    return (sign && n > 0 ? "+" : "") + number.format(n) + " ms";
  }
  const seconds = new Intl.NumberFormat(locale, { maximumFractionDigits: 6 });
  function wait(n: number, sign = false) {
    return Math.abs(n) < 1000 ? ms(n, sign) : (sign && n > 0 ? "+" : "") + seconds.format(n / 1000) + " s";
  }
  return { ...labels, ms, wait };
}

function CostDetails({ report }: { report: CostReport }) {
  const t = useText();
  const { base, candidate } = report.quantization;
  return (
    <details data-cost-readings="" className={css.row}>
      <summary>
        {t.measured} · {t.ms(report.deadlineMs)}
      </summary>
      <p>
        {t.quant} · {t.base} {base} · {t.candidate} {candidate}
      </p>
      {(["cold", "warm"] as const).map((state) => {
        const q = report.quality[state];
        return (
          <dl key={state} data-cost-state={state}>
            {(["total", "first"] as const).map((goal) => {
              const values = report[goal];
              if (!values) return null;
              const x = values.base[state],
                y = values.candidate[state];
              return (
                <div key={goal} className={styles.grid}>
                  <dt>
                    {t[state]} · {t[goal]}
                  </dt>
                  <dd>
                    <span>{t.base}</span>
                    {t.ms(x)}
                  </dd>
                  <dd>
                    <span>{t.candidate}</span>
                    {t.ms(y)}
                  </dd>
                  <dd>
                    <span>{t.delta}</span>
                    {t.ms(costDelta(x, y), true)}
                  </dd>
                </div>
              );
            })}
            <div className={styles.grid}>
              <dt>
                {t[state]} · {t.probe}
              </dt>
              <dd>
                <span>{t.base}</span>
                {t[q.base.probe]}
              </dd>
              <dd>
                <span>{t.candidate}</span>
                {t[q.candidate.probe]}
              </dd>
            </div>
            <div className={styles.grid}>
              <dt>
                {t[state]} · {t.quality}
              </dt>
              {(["base", "candidate"] as const).map((side) => (
                <dd key={side}>
                  <span>{t[side]}</span>
                  {q[side].firstWindow.passed} / {q[side].firstWindow.planned}
                </dd>
              ))}
            </div>
          </dl>
        );
      })}
    </details>
  );
}

function SaveEstimate({ preview, busy }: { preview: string; busy: boolean }) {
  const t = useText();
  const [error, setError] = useState(false);
  function save() {
    try {
      const link = document.createElement("a");
      const url = URL.createObjectURL(new Blob([preview], { type: "application/json" }));
      try {
        link.href = url;
        link.download = "daily-wait.json";
        link.click();
        setError(false);
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 1500);
      }
    } catch {
      setError(true);
    }
  }
  return (
    <details className={css.row} data-cost-export="">
      <summary>{t.preview}</summary>
      <pre dir="ltr">{preview}</pre>
      <button type="button" className="analysis-action" onClick={save} disabled={busy}>
        {t.save}
      </button>
      {error && <p role="alert">{t.failed}</p>}
    </details>
  );
}

function Scenario({
  report,
  busy,
  goal,
  setGoal,
  revision,
}: {
  report: CostReport;
  busy: boolean;
  goal: Goal;
  setGoal: (goal: Goal) => void;
  revision: number;
}) {
  const t = useText();
  const [total, setTotal] = useState("20");
  const [cold, setCold] = useState("2");
  const errorId = useId();
  const { estimate, issue } = dailyWait(report, goal, total, cold);
  const cuts = new Set<number>();
  if (estimate) {
    for (const range of estimate.coldStartRanges) {
      cuts.add(range.from);
      cuts.add(range.to);
    }
  }
  return (
    <div className={css.group} data-cost-model="">
      {report.sameName && <p data-cost-name="">{t.sameName}</p>}
      {(report.quality.cold.review || report.quality.warm.review) && (
        <strong data-cost-review="">{t.review}</strong>
      )}
      <CostDetails report={report} />
      <p>{t.caveat}</p>
      <div className={css.box}>
        <label>
          {t.goal}
          <select data-cost-goal="" value={goal} onChange={(e) => setGoal(e.currentTarget.value as Goal)}>
            <option value="total">{t.total}</option>
            <option value="first" disabled={!report.first}>
              {t.first}
            </option>
          </select>
        </label>
        <label>
          {t.requests}
          <input
            data-cost-total=""
            inputMode="numeric"
            value={total}
            onChange={(e) => setTotal(e.currentTarget.value)}
            aria-invalid={issue === "requests"}
            aria-describedby={issue === "requests" ? errorId : undefined}
          />
        </label>
        <label>
          {t.starts}
          <input
            data-cost-cold=""
            inputMode="numeric"
            value={cold}
            onChange={(e) => setCold(e.currentTarget.value)}
            aria-invalid={issue === "cold"}
            aria-describedby={issue === "cold" ? errorId : undefined}
          />
        </label>
      </div>
      {!report.first && <p data-cost-unavailable="">{t.unavailable}</p>}
      {issue && (
        <p role="alert" id={errorId}>
          {issue === "requests" ? t.requestError : issue === "cold" ? t.coldError : t.unavailable}
        </p>
      )}
      {estimate && (
        <>
          <div role="status" aria-atomic="true" data-cost-estimate="">
            <strong>
              {t.estimate} · {t[goal]}
            </strong>
            <p>
              {t.cold} × {estimate.cold} · {t.warm} × {estimate.warm}
            </p>
            {(["base", "candidate"] as const).map(
              (side) =>
                estimate.completion[side].exceedsDay && (
                  <p key={side} data-cost-day={side}>
                    <strong>{t[side]}</strong> · {t.exceeds}
                  </p>
                ),
            )}
            <dl className={css.box}>
              <div>
                <dt>{t.base}</dt>
                <dd>{t.wait(estimate.baseMs)}</dd>
              </div>
              <div>
                <dt>{t.candidate}</dt>
                <dd>{t.wait(estimate.candidateMs)}</dd>
              </div>
              <div>
                <dt>{t.delta}</dt>
                <dd data-cost-delta="">{t.wait(estimate.candidateMinusBaseMs, true)}</dd>
              </div>
            </dl>
          </div>
          <div>
            <strong>{t.ranges}</strong>
            <dl className={css.box}>
              {estimate.coldStartRanges.map(({ from, to, outcome }) => (
                <div key={from} data-cost-outcome={outcome}>
                  <dt>{from === to ? from : from + "–" + to}</dt>
                  <dd>{t[outcome]}</dd>
                </div>
              ))}
            </dl>
            <div className={css.flex}>
              {[...cuts].map((n) => (
                <button
                  type="button"
                  className="analysis-action"
                  key={n}
                  data-cost-try={n}
                  aria-pressed={n === estimate.cold}
                  onClick={() => setCold(String(n))}
                >
                  {n === 0
                    ? t.allWarm
                    : n === estimate.requests
                      ? t.allCold
                      : t.try + " · " + t.cold + " × " + n}
                </button>
              ))}
            </div>
          </div>
          <SaveEstimate
            key={revision}
            busy={busy}
            preview={JSON.stringify(shareDailyWait(report, estimate), null, 2)}
          />
        </>
      )}
    </div>
  );
}

export function StartupCost({ base }: { base: StartupPair }) {
  const t = useText();
  const pick = useRef<HTMLInputElement>(null),
    open = useRef<HTMLButtonElement>(null),
    seq = useRef(0);
  const [current, setCurrent] = useState<{ report: CostReport; revision: number } | null>(null);
  const [issue, setIssue] = useState<CostIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const [goal, setGoal] = useState<Goal>("total");
  async function load(files: File[]) {
    const revision = ++seq.current;
    setIssue(null);
    setBusy(true);
    const result = await readCostCandidate(base, files);
    if (seq.current !== revision) return;
    setBusy(false);
    if ("issue" in result) setIssue(result.issue);
    else {
      if (!result.report.first) setGoal("total");
      setCurrent({ report: result.report, revision });
    }
  }
  function clear() {
    seq.current++;
    setCurrent(null);
    setGoal("total");
    setIssue(null);
    setBusy(false);
    open.current?.focus();
  }
  return (
    <details data-cost="" className={css.row}>
      <summary>{t.title}</summary>
      <p>{t.hint}</p>
      <div className={css.flex}>
        <input
          hidden
          multiple
          type="file"
          ref={pick}
          accept=".json,application/json"
          data-cost-files=""
          onChange={(e) => {
            const files = Array.from(e.currentTarget.files ?? []);
            e.currentTarget.value = "";
            if (files.length) void load(files);
          }}
        />
        <button
          ref={open}
          type="button"
          className="analysis-action"
          data-cost-open=""
          onClick={() => pick.current?.click()}
        >
          {current ? t.replace : t.pick}
        </button>
        {(current || issue || busy) && (
          <button type="button" className="analysis-action" data-cost-clear="" onClick={clear}>
            {t.clear}
          </button>
        )}
      </div>
      <div role="status">{busy ? t.checking : current && !issue ? t.ready : null}</div>
      {issue && (
        <p role="alert" data-cost-error={issue}>
          {t.issues[issue]} {current ? t.retained : null}
        </p>
      )}
      {current && (
        <Scenario
          goal={goal}
          setGoal={setGoal}
          revision={current.revision}
          report={current.report}
          busy={busy}
        />
      )}
    </details>
  );
}
