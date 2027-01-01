"use client";
import { useLayoutEffect, useRef, useState } from "react";
import { sides, type Place } from "./trial-pair-plan";
import { nextSteps, type Inspection, type Result } from "./trial-pair-review";
import type { TrialWords } from "./trial-pair-copy";
import { trialReasons } from "./trial-pair-reasons";
import css from "./TrialPairDesk.module.css";

type Props = { locale: string; c: TrialWords; report: Inspection; edit: (n?: number) => void };
export default function TrialPairReport({ locale, c, report: r, edit }: Props) {
  const { decisions, errors } = trialReasons(locale);
  const { digest: d } = r;
  const [budget, limit] = useState("2");
  const steps = nextSteps(r, budget);
  const head = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    head.current?.focus();
  }, [r]);
  const detail = (x: Result) =>
    x.grade ? c.values[x.grade] : x.state === "valid" ? c.values.unknown : c.values[x.state];
  const named = (place: Place, round: number) => c.position[place] + " · " + round;
  const metrics = [
    [c.pair, d.paired],
    [c.wins, d.wins],
    [c.losses, d.losses],
    [c.tied, r.tied],
    [c.bothFail, r.bothFail],
    [c.pending, d.pending],
    [c.B + " · " + c.values.forbidden, d.blocked],
    [c.B + " · " + c.values.spill, r.spills],
    [c.values.prefix, r.prefix],
    [c.duplicates, r.duplicates],
  ];
  return (
    <div className={css.stack} data-tp-report="">
      <div className={css.note} data-tp-verdict={d.verdict}>
        <h4 ref={head} tabIndex={-1} data-tp-result="">
          {d.sample ? c.sample : c.personal} · {c.outcomes[d.verdict]}
        </h4>
        <strong data-tp-reason={r.reason}>{decisions[r.reason]}</strong>
        <small>{c.scope}</small>
        {r.errors.length > 0 && (
          <div className={css.compact}>
            {r.errors.map((x) => (
              <button
                key={x.row}
                type="button"
                className="cc-link"
                data-tp-issue={x.reason}
                onClick={() => edit(x.row)}
              >
                #{x.row} · {errors[x.reason]}
              </button>
            ))}
          </div>
        )}
        <div className={css.grid}>
          {metrics.map(([label, n]) => (
            <span key={label}>
              {label} · <b>{n}</b>
            </span>
          ))}
        </div>
        <button type="button" className="cc-link" data-tp-edit="" onClick={() => edit()}>
          {c.edit}
        </button>
      </div>
      <div className={css.card}>
        <strong>{c.positions}</strong>
        {r.positions.map((p) => (
          <div key={p.place} className={css.line}>
            <div className={css.row}>
              <strong>
                {c.position[p.place]}
                {p.original && p.place !== "original" && " · " + c.position.original}
              </strong>
              {sides.map((s) => (
                <span key={s}>
                  {s} · {p[s].n ? p[s].pass + " / " + p[s].n : "—"}
                </span>
              ))}
            </div>
            {(p.A.unstable || p.B.unstable) && <small>{decisions.unstable}</small>}
            <details data-tp-rounds={p.place}>
              <summary>
                {c.detail} · {p.pairs.length}
              </summary>
              <div className={css.stack}>
                {p.pairs.map((x) => (
                  <div key={x.round} className={css.line}>
                    <strong>
                      #{x.round} · {x.order === "A" ? "A → B" : "B → A"} ·{" "}
                      {x.outcome === "bothPass"
                        ? c.tied
                        : x.outcome === "bothFail"
                          ? c.bothFail
                          : x.outcome === "win"
                            ? c.wins
                            : x.outcome === "loss"
                              ? c.losses
                              : c.open}
                    </strong>
                    {[x.a, x.b].map((o) => (
                      <div key={o.slot.side}>
                        {o.slot.side} · {detail(o)}
                        {o.prefix && " · " + c.values.prefix}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </details>
          </div>
        ))}
        {r.reversed && <small>{decisions.reversed}</small>}
      </div>
      <div className={css.card}>
        {r.review.length > 0 && (
          <>
            <strong>{c.pendingHint}</strong>
            {r.review.map((x) => (
              <span key={x.slot.id}>
                {named(x.slot.place, x.slot.round)} · {x.slot.side} · {detail(x)}
              </span>
            ))}
          </>
        )}
        {steps.stopped ? (
          <strong data-tp-stop="">{c.stopped}</strong>
        ) : (
          <>
            <label>
              {c.budget}
              <input
                inputMode="numeric"
                maxLength={3}
                data-tp-budget=""
                value={budget}
                aria-invalid={!steps.valid}
                onChange={(e) => limit(e.target.value)}
              />
            </label>
            {!steps.valid && <small role="alert">{c.invalidBudget}</small>}
            <small>{c.noHalf}</small>
          </>
        )}
        <div className={css.row} role="status">
          <span>
            {c.plan} · {r.rows.length}
          </span>
          <span>
            {c.planned} · <b data-tp-allocated="">{steps.allocated.length}</b>
          </span>
          <span>
            {c.waiting} · {steps.remaining}
          </span>
        </div>
        {steps.allocated.length > 0 && (
          <div className={css.stack}>
            {steps.allocated.map((x) => (
              <span key={x.id}>
                {named(x.place, x.round)} · {x.side} · <bdi>{x.id}</bdi>
              </span>
            ))}
          </div>
        )}
        <small>{c.offline}</small>
      </div>
    </div>
  );
}
