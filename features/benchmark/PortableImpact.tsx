"use client";
import { useMemo, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { ScoredReply } from "./portable-review";
import type { PortablePlan } from "./portable-types";
import { displayLocalPath } from "./personal-json-document";
import { portableHistoryText } from "./portable-history-text";
import { impactCounts, impactReview } from "./portable-impact";
import { impactText } from "./portable-impact-text";
import { saveLocal } from "./PortableQueue";
import css from "./PortableReview.module.css";

type Props = { plan: PortablePlan; rows: ScoredReply[]; onPick: (lines: number[]) => void; locked: boolean };
const outcomes = ["win", "tie", "loss", "unknown"] as const;
const methods = ["personal", "strict"] as const;
const action = "analysis-action";

export function PortableImpact({ plan, rows, onPick, locked }: Props) {
  const t = useInterfaceText(),
    c = impactText(t),
    h = portableHistoryText(t);
  const [threshold, setThreshold] = useState(1),
    [keyOnly, filter] = useState(false);
  const [message, report] = useState<"saved" | "error">();
  const review = useMemo(() => impactReview(plan, rows, threshold), [plan, rows, threshold]);
  const tasks = review.tasks.filter((row) => !keyOnly || row.key);
  const summary = impactCounts(review);
  const net = (n: number) => (n > 0 ? "+" + n : String(n));
  const share = (n: number) => (review.total ? net(Math.round((1000 * n) / review.total) / 10) + "%" : "—");
  function download() {
    try {
      saveLocal(summary, "impact-counts.json");
      report("saved");
    } catch {
      report("error");
    }
  }
  return (
    <details className={css.panel} data-impact="">
      <summary>{c.title}</summary>
      <p className={css.note}>{c.note}</p>
      <label>
        {c.threshold}
        <select
          data-impact-threshold=""
          value={threshold}
          onChange={(e) => {
            setThreshold(Number(e.target.value));
            report(undefined);
          }}
        >
          {Array.from({ length: 100 }, (_, i) => (
            <option key={i} value={i + 1}>
              {i + 1}
            </option>
          ))}
        </select>
      </label>
      <div className={css.card} aria-live="polite">
        <strong data-impact-verdict={review.decision}>{c.decision[review.decision]}</strong>
        <p>{c.why[review.why]}</p>
        <p>
          {c.worst} · {net(review.worst)} / {review.total} ({share(review.worst)})
        </p>
      </div>
      <p>{c.bound}</p>
      {methods.map((method) => {
        const scores = review[method];
        return (
          <div key={method} data-impact-rule={method}>
            <p>
              <strong>{c[method]}</strong> · {c.decision[scores.decision]} · {scores.covered} / {review.total}
            </p>
            <div className={css.scores}>
              {outcomes.map((outcome) => (
                <div className={css.tile} key={outcome}>
                  {c[outcome]} <strong>{scores[outcome]}</strong>
                </div>
              ))}
            </div>
            <p>
              {c.net} · {net(scores.net)} · {c.range} {net(scores.min)} … {net(scores.max)} ({share(scores.min)} …{" "}
              {share(scores.max)})
            </p>
          </div>
        );
      })}
      <div className={css.actions}>
        <label className={css.confirm}>
          <input type="checkbox" data-impact-filter="" checked={keyOnly} onChange={(e) => filter(e.target.checked)} />
          {c.filter} · {review.lines.length} / {review.total}
        </label>
        <button
          type="button"
          className={action}
          data-impact-pick=""
          disabled={locked || !review.lines.length}
          onClick={() => onPick([...review.lines])}
        >
          {c.pick} · {review.lines.length}
        </button>
      </div>
      {locked && <p className={css.note}>{c.locked}</p>}
      {tasks.map(({ line, latest, critical, personal, strict, without, reversal, coverage, differs }) => (
        <details key={line} className={css.card} data-impact-line={line}>
          <summary>
            #{line} · R{latest.round} · {c[personal]} {critical && " · " + c.must}
            {reversal && " · " + c.reversal}
            {coverage && " · " + c.coverage}
            {differs && " · " + c.sensitive}
          </summary>
          <p>
            {c.omit} · {c.decision[without]}
          </p>
          <p>
            {c.personal} · {c[personal]} / {c.strict} · {c[strict]}
          </p>
          <strong>{c.expected}</strong>
          <pre dir="auto">{plan.tasks.find((task) => task.line === line)?.expected}</pre>
          <div className={css.sourceGrid}>
            {(["A", "B"] as const).map((side) => (
              <div key={side}>
                <strong>{side}</strong>
                {!latest[side].entries.length && <p>{c.unknown}</p>}
                {latest[side].entries.map(({ observation }, i) => {
                  const row = observation as ScoredReply;
                  return (
                    <div key={i}>
                      <p>
                        {h.state[row.reply.state]} · {h.cache[row.reply.cache]}
                      </p>
                      <p>
                        {c.personal} · {h.verdict[row.verdict]} / {c.strict} · {h.verdict[row.strict]}
                      </p>
                      {row.field && (
                        <p>
                          {c.field} · <bdi>{displayLocalPath(row.field)}</bdi>
                        </p>
                      )}
                      <pre dir="auto">{row.reply.text}</pre>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </details>
      ))}
      <button type="button" className={action} data-impact-export="" onClick={download}>
        {c.save}
      </button>
      <p role="status">{message && c[message]}</p>
    </details>
  );
}
