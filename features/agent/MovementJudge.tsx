"use client";
import { useMemo, useState } from "react";
import { sides } from "./basis-verdict";
import type { Side } from "./basis-types";
import type { Result } from "./batch-ledger-types";
import type { MovementReport, EventStep } from "./movement-types";
import { judgeWords, type JudgeWords } from "./movement-judge-copy";
import {
  judgeMovement,
  initialComparison,
  proofTypes,
  receipts,
  type SideGrade,
  type Trial,
} from "./movement-judge";
import css from "./BatchDesk.module.css";

const grades = ["unknown", "pass", "fail"] as const;
const noSpell = { autoComplete: "off", spellCheck: false, dir: "auto" } as const;
function mark<T>(xs: T[], i: number, x: T) {
  const copy = xs.slice();
  copy[i] = x;
  return copy;
}
function answerRoute(steps: EventStep[], i: number, reverse: boolean) {
  const { event: e } = steps[i];
  const base = e.prev === "T0" ? e.prev : e.prev || "—";
  return (reverse ? [e.id, base] : [base, e.id]).join(" → ");
}
type SideProps = {
  k: Side;
  trial: Trial;
  c: JudgeWords;
  grade: SideGrade;
  steps: EventStep[];
  report: MovementReport;
  change: (delta: Partial<Trial>) => void;
  critical: boolean[];
};
function TimePanel({ trial, c, k, change, grade }: SideProps) {
  const { cost } = grade;
  const { times } = cost;
  return (
    <details data-mj-cost={k}>
      <summary>
        {c.log} · {times?.total ?? "—"}
      </summary>
      <div className={css.stack}>
        <label>
          {c.queue}
          <small>
            {(["wait", "evidence", "review", "redo"] as const)
              .map((tag) => tag + " = " + c.keys[tag])
              .join(" · ")}
          </small>
          <textarea
            {...noSpell}
            data-mj-log={k}
            rows={4}
            maxLength={16384}
            placeholder={"wait,r1,T3,0,10\nwait,r1,T5,5,9\nevidence,6,8\nreview,9,11\nredo,11,12"}
            aria-invalid={!!cost.invalid}
            value={trial.timeline}
            onChange={(e) =>
              change({
                timeline: e.target.value,
                accounted: false,
                selected: "",
                received: [],
                proof: "unknown",
              })
            }
          />
        </label>
        {cost.invalid && (
          <small role="alert">
            {c.invalidLine} · {cost.invalid}
          </small>
        )}
        {!!cost.attempts.length && (
          <label>
            {c.used}
            <select
              data-mj-selected={k}
              value={trial.selected}
              onChange={(e) =>
                change({
                  selected: e.target.value,
                  received: [],
                  proof: "unknown",
                  history: [],
                  complete: false,
                })
              }
            >
              <option value="">{c.pending}</option>
              {cost.attempts.map((a, i) => (
                <option key={a.id} value={a.id}>
                  {[
                    "#" + (i + 1),
                    a.request,
                    a.version,
                    a.span.map((v) => v / 1000).join("–"),
                    a.retry && c.retry,
                    a.rerun && c.rerun,
                    a.late && c.late,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </option>
              ))}
            </select>
            {grade.attemptUnknown && <small>{c.receipts.unlinked}</small>}
          </label>
        )}
        {times && (
          <>
            <div className={css.grid}>
              {(Object.keys(times) as (keyof typeof times)[]).map((id) => (
                <small key={id}>
                  {c.keys[id]} · {times[id]}
                </small>
              ))}
            </div>
            {!!cost.duplicates && (
              <small>
                {c.segment} · {cost.duplicates}
              </small>
            )}
            <label className={css.check}>
              <input
                type="checkbox"
                data-mj-accounted={k}
                checked={trial.accounted}
                onChange={(e) => change({ accounted: e.target.checked })}
              />
              {c.accounted}
            </label>
          </>
        )}
      </div>
    </details>
  );
}
function TrialPanel(props: SideProps) {
  const { trial: x, k, c, grade: g, steps, report, change, critical } = props;
  const previous = x.previous;
  const unit = report.ledger.closing.unit;
  const history = report.set.period.view === "history";
  const confirmed = x.proof === "request" && !g.attemptUnknown;
  const fields = (["transit", "net"] as const).filter(
    (key) => key === "transit" || report.set.period.view === "net",
  );
  return (
    <section className={css.card} data-mj-side={k}>
      <div className={css.row}>
        <h4>{c[k]}</h4>
        <strong>{c[g.status]}</strong>
      </div>
      <label>
        {c.answer}
        <textarea
          {...noSpell}
          data-mj-answer={k}
          value={x.text}
          rows={5}
          maxLength={131072}
          placeholder="ID,Group,Qty,Unit"
          aria-invalid={g.invalid}
          onChange={(e) => change({ ...initialComparison()[k], text: e.target.value, timeline: x.timeline })}
        />
      </label>
      {g.invalid && <small role="alert">{c.invalid}</small>}
      <div className={css.grid}>
        {fields.map((field) => (
          <label key={field}>
            {c[field]} · {unit}
            <input
              {...noSpell}
              type="text"
              inputMode="decimal"
              data-mj-number={field}
              maxLength={80}
              value={x[field]}
              onChange={(e) => change({ [field]: e.target.value })}
              aria-invalid={!!x[field] && g[field] === "unknown"}
            />
            {g[field] && (
              <small>
                {c[g[field]!]} · {c.source}{" "}
                {field === "net" ? report.ledger.net : report.ledger.closing.transit}
              </small>
            )}
          </label>
        ))}
      </div>
      <label className={css.check}>
        <input
          data-mj-complete={k}
          type="checkbox"
          checked={x.complete}
          onChange={(e) => change({ complete: e.target.checked })}
        />
        {c.complete}
      </label>
      <TimePanel {...props} />
      <label>
        {c.proof}
        <select
          data-mj-proof={k}
          value={x.proof}
          onChange={(e) => change({ proof: e.target.value as Trial["proof"], received: [] })}
        >
          {proofTypes.map((p) => (
            <option key={p} value={p}>
              {c.proofs[p]}
            </option>
          ))}
        </select>
      </label>
      <label>
        {c.at}
        <input
          data-mj-time={k}
          type="text"
          {...noSpell}
          maxLength={48}
          placeholder="2026-12-01T12:00+08:00"
          aria-invalid={g.invalidTime}
          value={x.at}
          onChange={(e) => change({ at: e.target.value })}
        />
        {g.invalidTime && <small role="alert">{c.timeError}</small>}
      </label>
      <label className={css.check}>
        <input
          data-mj-all={k}
          type="checkbox"
          disabled={!confirmed}
          checked={confirmed && steps.every((_, i) => x.received[i] === "received")}
          onChange={(e) => change({ received: e.target.checked ? steps.map(() => "received") : [] })}
        />
        {c.all}
      </label>
      <details data-mj-notices={k}>
        <summary>
          {c.supplied} · {g.input.filter((p) => p === "received").length} / {steps.length}
        </summary>
        <div className={css.list}>
          {steps.map(({ event: e }, i) => (
            <div className={css.item} key={e.id}>
              <label>
                <bdi>{[e.id, e.source, e.key].join(" · ")}</bdi>
                <select
                  data-mj-receipt={e.id}
                  disabled={!confirmed}
                  value={x.received[i] ?? "unknown"}
                  onChange={(ce) =>
                    change({ received: mark(x.received, i, ce.target.value as Trial["received"][number]) })
                  }
                >
                  {receipts.map((state) => (
                    <option key={state} value={state}>
                      {c.receipts[state]}
                    </option>
                  ))}
                </select>
              </label>
              <small>
                <bdi>{answerRoute(steps, i, g.input[i] === "reversed")}</bdi> · {c.receipts[g.input[i]]}
              </small>
              {(history || critical[i]) && (
                <label>
                  {c.history} · <bdi>{e.id}</bdi>
                  <select
                    data-mj-handling={e.id}
                    value={x.history[i] ?? "unknown"}
                    onChange={(ev) => change({ history: mark(x.history, i, ev.target.value as Result) })}
                  >
                    {grades.map((g) => (
                      <option value={g} key={g}>
                        {c[g]}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          ))}
        </div>
      </details>
      <details data-mj-old={k}>
        <summary>
          {c.old} · {c[previous.verdict]}
        </summary>
        <div className={css.stack}>
          <label>
            {c.score}
            <input
              data-mj-score={k}
              type="text"
              {...noSpell}
              maxLength={240}
              value={previous.score}
              onChange={(e) => change({ previous: { ...previous, score: e.target.value } })}
            />
          </label>
          <label>
            {c.verdict}
            <select
              data-mj-verdict={k}
              value={previous.verdict}
              onChange={(e) => change({ previous: { ...previous, verdict: e.target.value as Result } })}
            >
              {grades.map((g) => (
                <option value={g} key={g}>
                  {c[g]}
                </option>
              ))}
            </select>
          </label>
          <label>
            {c.basis}
            <select
              data-mj-basis={k}
              value={previous.version}
              onChange={(e) => change({ previous: { ...previous, version: e.target.value } })}
            >
              <option value="">{c.pending}</option>
              <option value="T0">T0</option>
              {steps.map(({ event: e }) => (
                <option key={e.id} value={e.id}>
                  {e.id}
                </option>
              ))}
            </select>
          </label>
          {g.stale && <small>{c.outdated}</small>}
          <label className={css.check}>
            <input
              type="checkbox"
              checked={x.repaired}
              onChange={(e) => change({ repaired: e.target.checked })}
            />
            {c.repaired}
          </label>
        </div>
      </details>
      <div className={css.note}>
        <strong data-mj-regraded={k}>
          {g.changed && c[previous.verdict] + " → "}
          {c[g.status]}
        </strong>
        <small>{c.offline}</small>
        <small>
          {c.covered} {g.ledgerCheck.covered.length} / {report.final.rows.length} · {c.missing}{" "}
          {g.ready ? g.ledgerCheck.missing.length : "—"} · {c.added} {g.ledgerCheck.added.length} ·{" "}
          {c.repeated} {g.ledgerCheck.repeated.length}
        </small>
        {g.citation && (
          <small>
            {c.ref} · {c[g.citation]}
          </small>
        )}
      </div>
    </section>
  );
}
export default function MovementJudge({ locale, report }: { locale: string; report: MovementReport }) {
  const [form, set] = useState(initialComparison);
  const c = useMemo(() => judgeWords(locale), [locale]);
  const result = useMemo(() => judgeMovement(report, form), [report, form]);
  const { steps, decision, count } = result;
  return (
    <details className={css.card} data-mj-open="">
      <summary>{c.heading}</summary>
      {!steps.length ? (
        <p>{c.need}</p>
      ) : (
        <div className={css.stack}>
          <small>{c.hint}</small>
          <details data-mj-critical="">
            <summary>
              {c.critical} · {form.critical.filter(Boolean).length}
            </summary>
            <div className={css.list}>
              {steps.map(({ event: e }, i) => (
                <label key={e.id} className={css.check}>
                  <input
                    data-mj-risk={e.id}
                    type="checkbox"
                    checked={!!form.critical[i]}
                    onChange={(ev) => set({ ...form, critical: mark(form.critical, i, ev.target.checked) })}
                  />
                  <bdi>{[e.id, e.key, e.group].filter(Boolean).join(" · ")}</bdi>
                </label>
              ))}
            </div>
          </details>
          <div className={css.pair}>
            {sides.map((k) => (
              <TrialPanel
                key={k}
                k={k}
                c={c}
                steps={steps}
                report={report}
                trial={form[k]}
                critical={form.critical}
                grade={result[k]}
                change={(delta) => set({ ...form, same: false, [k]: { ...form[k], ...delta } })}
              />
            ))}
          </div>
          <label className={css.check}>
            <input
              data-mj-equal=""
              type="checkbox"
              checked={form.same}
              onChange={(e) => set({ ...form, same: e.target.checked })}
            />
            {c.same}
          </label>
          <div data-mj-result="" data-decision={decision} className={css.hero} role="status">
            <strong>{decision === "process" ? c.process : c.decisions[decision]}</strong>
            <span>
              {c.matched} · {count} / {steps.length}　{c.excluded} · {steps.length - count}
            </span>
            {result.supply.length > 0 && (
              <span>
                {c.scope} · {result.supply.map((k) => c[k]).join(" / ")}
              </span>
            )}
            <span data-mj-budget="">
              {c.requests} · {result.requests.length} {result.requests.map((k) => c[k]).join(" / ")}
            </span>
            <small>{c.assumption}</small>
            {!!result.improvements.length && (
              <p>
                {c.improvements} · {result.improvements.map((x) => x.key + " " + x.group).join(" / ")}
              </p>
            )}
            <small data-mj-total="">
              {result.costDelta !== undefined
                ? c.saved + " · " + result.costDelta
                : !result.comparable
                  ? c.waitCost
                  : c.missingCost}
            </small>
          </div>
          <div className={css.list}>
            {steps.map(({ event: e }, i) => (
              <div className={css.item} key={e.id} data-mj-item={e.id}>
                <b>
                  <bdi>
                    {e.id} · {e.key}
                  </bdi>{" "}
                  · {result.shared[i] ? c.matched : c.excluded}
                  {form.critical[i] ? " · " + c.risk : ""}
                </b>
                {sides.map((k) => (
                  <small key={k}>
                    {c[k]} · {c.receipts[result[k].input[i]]} ·{" "}
                    {report.set.period.view === "history" ? c.history : c.impact} · {c[result[k].handling[i]]}
                  </small>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </details>
  );
}
