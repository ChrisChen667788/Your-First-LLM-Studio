"use client";
import { useLayoutEffect, useRef, useState, useMemo } from "react";
import type { ChoicePairProps } from "./fair-workflow";
import {
  decision,
  fromReview,
  freshBook,
  kinds,
  pairOf,
  share,
  stage,
  type Book,
  type Kind,
  type Rules,
  type Step,
  type View,
} from "./choice-pair";
import { choiceWords, type ChoiceWords } from "./choice-pair-copy";
import ChoicePairArchive from "./ChoicePairArchive";
import css from "./LocateDesk.module.css";
import style from "./ChoicePairDesk.module.css";

function ViewCard({ v, w }: { v: View; w: ChoiceWords }) {
  const issues: Step[] = [];
  if (v.input !== "same") issues.push("input");
  if (!v.coverage) issues.push("order");
  if (v.mode !== "delivery" && v.edited) issues.push("changed");
  if (!v.checked || v.disputed || v.a.grade === "unknown" || v.b.grade === "unknown") issues.push("mark");
  return (
    <div className={css.stack}>
      <strong>
        {w.mode[v.mode]}
        {v.mode === "equal" ? " × " + v.limit : ""}
      </strong>
      {v.mode === "delivery" && <small>{w.delivered}</small>}
      <div className={style.pair}>
        {(["a", "b"] as const).map((s) => (
          <div key={s} className={style.side} data-risk={v[s].risk}>
            <small>{s === "a" ? w.original : w.candidate}</small>
            <b>{w.grade[v[s].grade]}</b>
            {v.mode === "delivery" && <small>{w.budget[v[s].budget]}</small>}
            {v[s].risk && <strong>{s === "a" ? w.steps.baseline : w.steps.hazard}</strong>}
          </div>
        ))}
      </div>
      {!!issues.length && <small>{issues.map((k) => w.steps[k]).join(" · ")}</small>}
    </div>
  );
}
type Common = { book: Book; w: ChoiceWords; commit: (next: Book) => void };
function Intake({ book, w, commit, props, v }: { props: ChoicePairProps; v: View } & Common) {
  const active = book.jobs.find((j) => j.caseToken === props.context.caseToken);
  const [kind, setKind] = useState<Kind>(active?.kind ?? "incident");
  const [must, requirePass] = useState(active?.must ?? false);
  const [agreed, agree] = useState(false),
    [replace, confirmChange] = useState(false);
  const plan = stage(book, props.context, v, kind, must);
  const requiresUpdate = plan.status === "replace";
  const reset = () => {
    agree(false);
    confirmChange(false);
  };
  return (
    <div className={css.panel} data-cp-preview="">
      <div className={css.line}>
        <strong>{w.preview}</strong>
        {active && <small>#{book.jobs.indexOf(active) + 1}</small>}
      </div>
      <ViewCard v={v} w={w} />
      {requiresUpdate && plan.old && (
        <div className={css.panel} data-cp-prior="">
          <small>{w.entry}</small>
          <ViewCard v={plan.old} w={w} />
        </div>
      )}
      {plan.next ? (
        <>
          <div className={css.line}>
            <label>
              {w.family}
              <select
                value={kind}
                data-cp-kind=""
                disabled={!!active}
                onChange={(e) => {
                  setKind(e.target.value as Kind);
                  reset();
                }}
              >
                {kinds.map((k) => (
                  <option key={k} value={k}>
                    {w.kind[k]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                data-cp-must=""
                checked={must}
                disabled={!!active}
                onChange={(e) => {
                  requirePass(e.target.checked);
                  reset();
                }}
              />{" "}
              {w.must}
            </label>
          </div>
          <label>
            <input
              type="checkbox"
              checked={agreed}
              data-cp-confirm=""
              onChange={(e) => agree(e.target.checked)}
            />{" "}
            {w.same}
          </label>
          {requiresUpdate && (
            <label>
              <input
                type="checkbox"
                data-cp-replace=""
                checked={replace}
                onChange={(e) => confirmChange(e.target.checked)}
              />{" "}
              {w.replace}
            </label>
          )}
          <div className={css.line}>
            <button
              type="button"
              className="cc-primary"
              data-cp-add=""
              disabled={!agreed || (requiresUpdate && !replace)}
              onClick={() => {
                if (plan.next) commit(plan.next);
              }}
            >
              {w.status[plan.status]}
            </button>
            {requiresUpdate && (
              <button type="button" className="cc-link" data-cp-abort="" onClick={reset}>
                {w.cancel}
              </button>
            )}
          </div>
        </>
      ) : (
        <small role="status" data-cp-state={plan.status}>
          {w.status[plan.status]}
        </small>
      )}
    </div>
  );
}

function RulesPanel({ book, w, commit }: Common) {
  const r = book.rules;
  const change = (p: Partial<Rules>) => commit({ ...book, rules: { ...r, ...p } });
  return (
    <div className={css.highlight}>
      <div className={css.columns}>
        <label>
          {w.basis}
          <select
            data-cp-basis=""
            value={r.basis}
            onChange={(e) => change({ basis: e.target.value as Rules["basis"] })}
          >
            {(["first", "equal"] as const).map((m) => (
              <option value={m} key={m}>
                {w.mode[m]}
              </option>
            ))}
          </select>
        </label>
        {r.basis === "equal" && (
          <label>
            {w.cap}
            <select
              data-cp-limit=""
              value={r.limit}
              onChange={(e) => change({ limit: Number(e.target.value) })}
            >
              {[
                ...new Set([
                  1,
                  2,
                  3,
                  4,
                  5,
                  6,
                  7,
                  8,
                  9,
                  10,
                  r.limit,
                  ...book.jobs.flatMap((j) => j.views.filter((v) => v.mode === "equal").map((v) => v.limit)),
                ]),
              ]
                .sort((a, b) => a - b)
                .map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
            </select>
          </label>
        )}
        <label>
          {w.daily}
          <select
            data-cp-daily=""
            value={r.daily}
            onChange={(e) => change({ daily: Number(e.target.value) })}
          >
            {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>
      <small>{w.requirement}</small>
    </div>
  );
}
function Review({ book, w, commit, pending }: Common & { pending?: View }) {
  const { rows, groups, result, queue, incidentGap, dailyGap, pivotal } = useMemo(
    () => decision(book),
    [book],
  );
  const display = pending
    ? pending.a.risk || pending.b.risk || result === "pause"
      ? "pause"
      : "insufficient"
    : result;
  const cards = useRef(new Map<number, HTMLElement>());
  const active = useRef<HTMLButtonElement | null>(null);
  return (
    <>
      <div className={css.highlight}>
        <small>
          {w.included} · {book.jobs.length}
        </small>
        <div data-cp-verdict={display} role="status" className={style.summary}>
          {w.decisions[display]}
        </div>
        {display === "hold" && !queue.length && <small>{w.noGain}</small>}
        {(incidentGap || dailyGap > 0) && (
          <span data-cp-gap="">
            {w.gap} ·{" "}
            {[incidentGap ? w.kind.incident + " × 1" : "", dailyGap ? w.kind.routine + " × " + dailyGap : ""]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
        {groups.map((g) => (
          <div key={g.kind} className={style.row} data-cp-group={g.kind}>
            <strong>{w.kind[g.kind]}</strong>
            <b>{g.count}</b>
            {!!g.count && (
              <small>
                {w.mode[book.rules.basis]} ·{" "}
                {(["gain", "loss", "tie", "bothFail", "unknown"] as const)
                  .map((k) => w.score[k] + " " + g[k])
                  .join(" · ")}
              </small>
            )}
          </div>
        ))}
        <span>
          {w.pivotal} · {pivotal}
        </span>
      </div>
      {!!queue.length && (
        <div className={css.panel} data-cp-queue="">
          <strong>
            {w.review} · {queue.length}
          </strong>
          {queue.map((q) => (
            <div className={css.line} key={q.index}>
              <button
                type="button"
                data-cp-go={q.index}
                className="cc-link"
                onClick={(e) => {
                  active.current = e.currentTarget;
                  cards.current.get(q.index)?.focus();
                }}
              >
                #{q.index + 1} · {w.steps[q.steps[0]]}
              </button>
              {q.pivotal && <small>{w.pivotal}</small>}
            </div>
          ))}
        </div>
      )}
      <div className={css.list}>
        {[...rows]
          .sort((a, b) => Number(b.pivotal) - Number(a.pivotal) || a.index - b.index)
          .map((row) => (
            <article
              key={book.jobs[row.index].caseToken}
              tabIndex={-1}
              ref={(el) => {
                if (el) cards.current.set(row.index, el);
                else cards.current.delete(row.index);
              }}
              data-cp-job={row.index}
              className={style.item}
              data-impact={row.pivotal}
            >
              <div className={css.stack}>
                <div className={css.line}>
                  <strong>
                    #{row.index + 1} · {w.kind[row.kind]}
                    {row.must ? " · " + w.must : ""}
                  </strong>
                  <button
                    className="cc-link"
                    type="button"
                    data-cp-remove={row.index}
                    onClick={() => {
                      const jobs = book.jobs.filter((_, i) => i !== row.index);
                      commit({ ...book, group: jobs.length ? book.group : undefined, jobs });
                    }}
                  >
                    {w.remove} #{row.index + 1}
                  </button>
                </div>
                <span>
                  {w.mode[book.rules.basis]} · {w.score[row.score]}　{w.mode.delivery} · {w.score[row.final]}
                </span>
                {row.steps.length > 0 && <small>{row.steps.map((k) => w.steps[k]).join(" · ")}</small>}
                <small>
                  {row.pivotal ? w.pivotal + " · " : ""}
                  {w.exclude} · {w.decisions[row.without]}
                </small>
                <details className={css.panel}>
                  <summary>
                    {w.entry} · {book.jobs[row.index].views.length}
                  </summary>
                  <div className={css.stack}>
                    {book.jobs[row.index].views.map((v) => (
                      <ViewCard v={v} w={w} key={v.mode} />
                    ))}
                  </div>
                </details>
                {row.steps.length > 0 && (
                  <button
                    className="cc-link"
                    type="button"
                    data-cp-return={row.index}
                    onClick={(e) => {
                      const top = e.currentTarget.closest("[data-cp-desk]");
                      const back = active.current?.isConnected
                        ? active.current
                        : top?.querySelector<HTMLButtonElement>("[data-cp-go]");
                      back?.focus();
                    }}
                  >
                    {w.return}
                  </button>
                )}
              </div>
            </article>
          ))}
      </div>
    </>
  );
}
function Report({ book, w }: { book: Book; w: ChoiceWords }) {
  const [open, toggle] = useState(false);
  const text = open ? share(book) : "";
  return (
    <details data-cp-share="" className={css.panel} onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>{w.share}</summary>
      {open && (
        <div className={css.stack}>
          <small>{w.privacy}</small>
          <pre className={style.report} data-cp-json="">
            {text}
          </pre>
          <a
            className="cc-link"
            data-cp-download=""
            href={"data:application/json;charset=utf-8," + encodeURIComponent(text)}
            download="task-decision.json"
          >
            {w.share}
          </a>
        </div>
      )}
    </details>
  );
}
function Board(props: ChoicePairProps) {
  const { locale, context } = props;
  const w = useMemo(() => choiceWords(locale), [locale]);
  const [{ book, before, version }, update] = useState<{ book: Book; before?: Book; version: number }>(
    () => ({ book: freshBook(context.sample), version: 0 }),
  );
  const title = useRef<HTMLHeadingElement>(null);
  const v = fromReview(props),
    group = pairOf(context);
  const commit = (next: Book) => update({ book: next, before: book, version: version + 1 });
  useLayoutEffect(() => {
    if (version) title.current?.focus();
  }, [version]);
  const current = JSON.stringify([context.caseToken, group, v, version]);
  const common = { book, commit, w };
  const plan = stage(book, context, v, "incident", false);
  const { onStatus } = props;
  const outcome = decision(book);
  const state =
    outcome.result === "pause"
      ? "pause"
      : plan.status === "same" && outcome.result === "insufficient"
        ? "queue"
        : plan.status;
  useLayoutEffect(() => {
    onStatus?.(state);
  }, [onStatus, state]);
  return (
    <section className={css.root} data-cp-desk="">
      <div className={style.root}>
        <div className={css.line}>
          <h4 className={style.heading} ref={title} tabIndex={-1} data-cp-title="">
            {w.title}
          </h4>
          {context.sample && <span className={css.indicator}>{w.sample}</span>}
        </div>
        <small>{w.intro}</small>
        {!context.sample && (
          <div className={css.stack}>
            <small>{book.jobs.length ? w.leave : w.resume}</small>
            <details className={css.panel} data-cp-store="">
              <summary>{w.storage}</summary>
              <div className={css.stack}>
                <small>{w.note}</small>
                {(["book", "rules"] as const).map((scope) => (
                  <ChoicePairArchive
                    key={scope === "book" ? JSON.stringify([scope, group]) : scope}
                    book={book}
                    words={w}
                    group={group}
                    scope={scope}
                    load={commit}
                  />
                ))}
              </div>
            </details>
          </div>
        )}
        <Intake {...common} props={props} key={current} v={v} />
        <div className={css.line}>
          {before && (
            <button
              type="button"
              className="cc-link"
              data-cp-undo=""
              onClick={() => update({ book: before, version: version + 1 })}
            >
              {w.undo}
            </button>
          )}
          {book.jobs.length > 0 && (
            <button
              type="button"
              className="cc-link"
              data-cp-clear=""
              onClick={() => update({ book: freshBook(context.sample), version: version + 1 })}
            >
              {w.clear}
            </button>
          )}
        </div>
        <RulesPanel {...common} />
        {!!book.jobs.length && (
          <>
            {plan.status !== "same" && (
              <strong data-cp-unapplied="" role="status">
                {w.changed}
              </strong>
            )}
            <Review {...common} pending={plan.status === "same" ? undefined : v} />
            {plan.status === "same" && <Report key={current} book={book} w={w} />}
          </>
        )}
      </div>
    </section>
  );
}
export default function ChoicePairDesk(props: ChoicePairProps) {
  return <Board key={props.context.sample ? "practice" : "personal"} {...props} />;
}
