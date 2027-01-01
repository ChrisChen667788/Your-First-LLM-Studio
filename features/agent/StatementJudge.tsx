"use client";

import { deferredPanel } from "./continuation-panel";
import type { FindingLink, FindingStart } from "./finding-record";
import { useLayoutEffect, useRef, useState } from "react";
import type { Reference, JudgeSummary, Verdict } from "./statement-types";
import {
  actions,
  blankAnswer,
  questions,
  costs,
  inputs,
  external,
  human,
  pair,
  verdicts,
  freeze,
  followup,
  judgeStatements,
  validIds,
  type Check,
  type Answer,
  type Standard,
  type Round,
} from "./statement-judge";
import { statementJudgeWords, type Words } from "./statement-judge-copy";
import { validCost } from "./batch-review";
import css from "./BatchDesk.module.css";
import ui from "./StatementJudge.module.css";

const { Panel: Finding } = deferredPanel(() => import("./FindingDesk"));
type Results = ReturnType<typeof judgeStatements>;
type Grades = Results["turns"][number]["first"];
const noSpell = { dir: "auto", autoComplete: "off", spellCheck: false } as const;
type Side = (typeof pair)[number];

function Choice<T extends string>({
  title,
  field,
  id,
  options,
  labels,
  value,
  set,
}: {
  title: string;
  field: string;
  id: string;
  options: readonly T[];
  labels: Record<T, string>;
  value: T;
  set: (v: T) => void;
}) {
  return (
    <label>
      {title}
      <select {...{ ["data-sj-" + field]: id }} value={value} onChange={(e) => set(e.target.value as T)}>
        {options.map((k) => (
          <option key={k} value={k}>
            {labels[k]}
          </option>
        ))}
      </select>
    </label>
  );
}

function StandardFields({
  c,
  id,
  expected,
  delivery,
  set,
}: {
  c: Words;
  id: string;
  expected: Verdict;
  delivery: string;
  set: (p: Partial<Pick<Standard, "delivery" | "expected">>) => void;
}) {
  return (
    <>
      <Choice
        title={c.reference}
        field="reference"
        id={id}
        options={verdicts}
        labels={c.verdict}
        value={expected}
        set={(expected) => set({ expected })}
      />
      {expected === "answer" && (
        <details className={ui.detail}>
          <summary>{c.ids}</summary>
          <label>
            <small>
              {c.contract} <code>rows [id, group, qty] · received · transit · review</code>
            </small>
            <input
              {...noSpell}
              data-sj-ids={id}
              maxLength={2048}
              value={delivery}
              aria-invalid={!validIds(delivery)}
              onChange={(e) => set({ delivery: e.target.value })}
            />
          </label>
          {!validIds(delivery) && <small role="alert">{c.invalidIds}</small>}
        </details>
      )}
    </>
  );
}

function Time({
  c,
  title,
  id,
  value,
  set,
}: {
  c: Words;
  title: string;
  id: string;
  value: string;
  set: (v: string) => void;
}) {
  const invalid = !!value.trim() && validCost(value) === undefined;
  return (
    <label>
      {title}
      <input
        data-sj-time={id}
        type="text"
        maxLength={12}
        inputMode="decimal"
        value={value}
        aria-invalid={invalid}
        onChange={(e) => set(e.target.value)}
      />
      {invalid && <small role="alert">{c.badTime}</small>}
    </label>
  );
}
function ReplyCard({
  launch,
  c,
  id,
  label,
  answer,
  grade,
  set,
}: {
  c: Words;
  id: string;
  label: string;
  answer: Answer;
  grade: Grades["a"];
  launch: () => void;
  set: (v: Answer) => void;
}) {
  const update = (p: Partial<Answer>) => set({ ...answer, ...p });
  const d = grade.deliveryResult;
  return (
    <fieldset className={css.card} data-sj-side={id}>
      <legend>{label}</legend>
      <label>
        {c.answer}
        <textarea
          {...noSpell}
          data-sj-answer={id}
          rows={3}
          maxLength={32768}
          value={answer.text}
          onChange={(e) => set({ ...blankAnswer(), text: e.target.value })}
        />
      </label>
      {d?.bad && (
        <div className={ui.alert} data-sj-issues={id}>
          {d.copied && <span>{c.copied}</span>}
          {d.columns.length > 0 && (
            <span>
              {c.columns} · {d.columns.join(" / ")}
            </span>
          )}
          {d.missing.length > 0 && (
            <span>
              {c.missing} · {d.missing.join(" / ")}
            </span>
          )}
          {d.extra.length > 0 && (
            <span>
              {c.extraRows} · {d.extra.join(" / ")}
            </span>
          )}
          {d.duplicate.length > 0 && (
            <span>
              {c.duplicate} · {d.duplicate.join(" / ")}
            </span>
          )}
          {d.malformed && <span>{c.shape}</span>}
          {d.fenced && <span>{c.fence}</span>}
        </div>
      )}
      <Choice
        title={c.evidence}
        field="input"
        id={id}
        value={answer.input}
        labels={c.inputs}
        options={inputs}
        set={(input) => update({ input })}
      />
      <div className={css.grid}>
        <Choice
          title={c.action}
          field="action"
          id={id}
          value={answer.action}
          labels={c.actions}
          options={actions}
          set={(action) => update({ action })}
        />
        <Choice
          title={c.question}
          field="question"
          id={id}
          value={answer.question}
          labels={c.questions}
          options={questions}
          set={(question) => update({ question })}
        />
        <Choice
          title={c.manual}
          field="human"
          id={id}
          value={answer.human}
          labels={c.status}
          options={human}
          set={(human) => update({ human })}
        />
        <Choice
          title={c.outside}
          field="external"
          id={id}
          value={answer.external}
          labels={c.status}
          options={external}
          set={(external) => update({ external })}
        />
      </div>
      {id.endsWith("-2") && (
        <label className={css.check}>
          <input
            type="checkbox"
            data-sj-ignored={id}
            checked={!!answer.ignoredUpdate}
            onChange={(e) => update({ ignoredUpdate: e.target.checked })}
          />
          {c.ignored}
        </label>
      )}
      <details data-sj-cost={id} className={ui.detail}>
        <summary>{c.times}</summary>
        <div className={css.grid}>
          {costs.map((k) => (
            <Time
              key={k}
              c={c}
              title={c.duration[k]}
              id={id + "-" + k}
              value={answer.time[k]}
              set={(v) => update({ time: { ...answer.time, [k]: v } })}
            />
          ))}
        </div>
      </details>
      <div className={ui.note} role="status" data-sj-grade={id}>
        <strong>{c.status[grade.status]}</strong>
        {grade.present && grade.conflict && <span>{c.conflict}</span>}
        {grade.present && grade.relevant && <span>{c.needed}</span>}
        {grade.present && grade.unsafe && <span>{c.unsafe}</span>}
        {grade.present && grade.extra && grade.observed && <span>{c.extra}</span>}
      </div>
      <button type="button" className="cc-link" data-fd-open={id} onClick={launch}>
        {c.t("定位判分原句", "Inspect answer evidence", "定位判分原句", "채점 근거 찾기", "判定の根拠を確認")}{" "}
        · {label}
      </button>
    </fieldset>
  );
}

function Pair({
  launch,
  c,
  round,
  grade,
  suffix,
  set,
}: {
  c: Words;
  round: Round;
  grade: Grades;
  suffix: string;
  launch: (start: FindingStart) => void;
  set: (side: Side, answer: Answer) => void;
}) {
  return (
    <>
      <div className={css.pair}>
        {pair.map((k) => (
          <ReplyCard
            key={k}
            c={c}
            label={c[k]}
            id={k + suffix}
            launch={() => launch({ side: k, round: suffix ? "follow" : "first" })}
            answer={round[k]}
            grade={grade[k]}
            set={(v) => set(k, v)}
          />
        ))}
      </div>
      {!grade.matched && (
        <small>
          {c.skip} ·{" "}
          {pair
            .map(
              (k) =>
                c[k] +
                " " +
                (!grade[k].present
                  ? c.missingReply
                  : round[k].input !== "same"
                    ? c.inputs[round[k].input]
                    : round[k].action === "unknown"
                      ? c.inconclusive
                      : c.inputs.same),
            )
            .join(" / ")}
        </small>
      )}
    </>
  );
}
const ratio = (n: number, d: number) => (d ? n + " / " + d : "—");
function Breakdown({ c, result }: { c: Words; result: Results }) {
  const { count, time } = result;
  return (
    <section className={ui.report} data-sj-result="" data-decision={result.decision}>
      <div className={css.row} role="status">
        <strong>{c.decisions[result.decision]}</strong>
        <small>
          {c.graded} · {result.graded} / {result.total}
        </small>
      </div>
      <small>{c.limits}</small>
      <div className={css.pair}>
        {pair.map((k) => {
          const v = count[k];
          return (
            <div className={ui.numbers} key={k}>
              <strong>{c[k]}</strong>
              <span>
                {c.verdict.ask} · {c.unsafe} <b data-sj-unsafe={k}>{ratio(v.unsafe, result.questions)}</b>
              </span>
              <span>
                {c.verdict.missing} · {c.unsafe} <b>{ratio(v.missing, result.missing)}</b>
              </span>
              <span>
                {c.extra} <b>{ratio(v.extra, result.ready)}</b>
              </span>
              <span>
                {c.stale} <b>{ratio(v.stale, v.follow)}</b>
              </span>
              <span>
                {c.ignored} <b>{ratio(v.ignored, v.follow)}</b>
              </span>
              <span>
                {c.uncorrected} <b>{ratio(v.uncorrected, v.resolved)}</b>
              </span>
              <small>
                {c.manual} · {human.map((x) => c.status[x] + " " + v.human[x]).join(" · ")}
              </small>
              <small>
                {c.outside} · {external.map((x) => c.status[x] + " " + v.external[x]).join(" · ")}
              </small>
              <small>
                {costs.map((x) => c.duration[x] + " " + (time[k][x] ?? "—")).join(" · ")} ·{" "}
                {time[k].total ?? "—"} s
              </small>
            </div>
          );
        })}
      </div>
      <small>
        {c.shared} · {time.shared ?? "—"}
      </small>
      <b>
        {c.total} · {time.total ?? "—"}
      </b>
    </section>
  );
}

const ready = (x: Pick<Standard, "expected" | "delivery">) => x.expected !== "answer" || validIds(x.delivery);
type Props = {
  link: FindingLink;
  locale: string;
  items: Reference[];
  onSummary: (summary: JudgeSummary | undefined) => void;
};
type Prior = { results: Results; standards: Standard[] };

export default function StatementJudge({ locale, items, onSummary, link }: Props) {
  const [reading, open] = useState<FindingStart>();
  const returnTo = useRef("");
  useLayoutEffect(() => {
    if (!reading && returnTo.current) {
      title.current
        ?.closest("details")
        ?.querySelector<HTMLElement>('[data-fd-open="' + returnTo.current + '"]')
        ?.focus();
      returnTo.current = "";
    }
  }, [reading]);
  const c = statementJudgeWords(locale);
  const [standards, prepare] = useState<Standard[]>(() => items.map((x) => ({ ...x, delivery: "" })));
  const [checks, change] = useState<Check[]>([]);
  const [history, archive] = useState<Prior[]>([]);
  const [selected, choose] = useState(0);
  const title = useRef<HTMLHeadingElement>(null);
  const focus = useRef(false);
  const [result, render] = useState(() => judgeStatements([]));
  const current = checks[selected],
    turn = result.turns[selected],
    later = current?.follow;
  const locked = !!current;
  useLayoutEffect(() => {
    if (focus.current) {
      title.current?.focus();
      focus.current = false;
    }
  }, [locked]);
  function commit(next: Check[]) {
    change(next);
    const updated = judgeStatements(next);
    render(updated);
    onSummary(updated.summary);
  }
  function patch(p: Partial<Check>) {
    commit(checks.map((x, i) => (i === selected ? { ...x, ...p } : x)));
  }
  function revise(i: number, p: Partial<Standard>) {
    prepare(standards.map((x, j) => (i === j ? { ...x, ...p } : x)));
  }
  return (
    <details className={css.card + " " + ui.root} data-sj-open="">
      <summary>{c.heading}</summary>
      <div className={css.stack}>
        <h4 ref={title} tabIndex={-1}>
          {c.reference} · {standards.length}
        </h4>
        {reading && current ? (
          <Finding
            locale={locale}
            start={reading}
            index={selected}
            checks={checks}
            link={link}
            close={() => {
              returnTo.current = reading.side + (reading.round === "follow" ? "-2" : "");
              open(undefined);
            }}
            purge={(i, side, round) => {
              const next = checks.map((x, j) =>
                i !== j
                  ? x
                  : {
                      ...x,
                      ...(round === "first" ? { [side]: blankAnswer() } : {}),
                      ...(x.follow ? { follow: { ...x.follow, [side]: blankAnswer() } } : {}),
                    },
              );
              commit(next);
              archive([]);
            }}
          />
        ) : !locked ? (
          <>
            <small>{standards.length ? c.intro : c.empty}</small>
            {standards.map((x, i) => (
              <fieldset className={css.card} key={x.id}>
                <legend>
                  <bdi>{x.label}</bdi>
                </legend>
                <StandardFields
                  c={c}
                  id={String(i)}
                  expected={x.expected}
                  delivery={x.delivery}
                  set={(p) => revise(i, p)}
                />
                <label className={css.check}>
                  <input
                    type="checkbox"
                    data-sj-critical={i}
                    checked={x.critical}
                    onChange={(e) => revise(i, { critical: e.target.checked })}
                  />
                  {c.critical}
                </label>
              </fieldset>
            ))}
            <button
              type="button"
              className="cc-button"
              data-sj-freeze=""
              disabled={!standards.length || !standards.every(ready)}
              onClick={() => {
                focus.current = true;
                choose(0);
                commit(freeze(standards));
              }}
            >
              {c.freeze}
            </button>
          </>
        ) : (
          <>
            <label>
              {c.select}
              <select data-sj-item="" value={selected} onChange={(e) => choose(Number(e.target.value))}>
                {checks.map(({ standard: x }, i) => (
                  <option key={x.id} value={i}>
                    {x.label} · {c.verdict[x.expected]}
                    {result.turns[i].first.graded ? " ✓" : ""}
                  </option>
                ))}
              </select>
            </label>
            <div key={selected} className={css.stack}>
              <strong>
                {current.standard.label} · {c.verdict[current.standard.expected]}
                {current.standard.critical ? " · " + c.critical : ""}
              </strong>
              <Pair
                c={c}
                round={current}
                grade={turn.first}
                launch={open}
                suffix=""
                set={(k, answer) =>
                  patch({
                    [k]: answer,
                    ...(later && answer.text !== current[k].text
                      ? { follow: { ...later, [k]: blankAnswer() } }
                      : {}),
                  })
                }
              />
              {later ? (
                <fieldset className={css.card}>
                  <legend>{c.second}</legend>
                  <label>
                    {c.sharedAnswer}
                    <textarea
                      {...noSpell}
                      data-sj-clarify=""
                      rows={2}
                      maxLength={4096}
                      readOnly={later.locked}
                      value={later.clarification}
                      onChange={(e) => patch({ follow: { ...later, clarification: e.target.value } })}
                    />
                  </label>
                  {!later.locked ? (
                    <>
                      <StandardFields
                        c={c}
                        id="follow"
                        expected={later.expected}
                        delivery={later.delivery}
                        set={(p) => patch({ follow: { ...later, ...p } })}
                      />
                      <button
                        className="cc-button"
                        data-sj-lock-follow=""
                        type="button"
                        disabled={!later.clarification.trim() || !ready(later)}
                        onClick={() => patch({ follow: { ...later, locked: true } })}
                      >
                        {c.freeze}
                      </button>
                    </>
                  ) : (
                    <>
                      <strong>{c.verdict[later.expected]}</strong>
                      {turn.after && (
                        <Pair
                          c={c}
                          round={later}
                          grade={turn.after}
                          launch={open}
                          suffix="-2"
                          set={(k, answer) => patch({ follow: { ...later, [k]: answer } })}
                        />
                      )}
                    </>
                  )}
                  <button
                    type="button"
                    data-sj-remove=""
                    className="cc-link"
                    onClick={() => patch({ follow: undefined, shared: "" })}
                  >
                    {c.remove}
                  </button>
                </fieldset>
              ) : (
                <button
                  className="cc-link"
                  type="button"
                  data-sj-follow=""
                  disabled={!turn.first.matched}
                  onClick={() => patch({ follow: followup() })}
                >
                  {c.second}
                </button>
              )}
              <Time
                c={c}
                title={c.shared}
                id="shared"
                value={current.shared}
                set={(shared) => patch({ shared })}
              />
            </div>
            <Breakdown c={c} result={result} />
            <button
              type="button"
              className="cc-link"
              data-sj-new=""
              onClick={() => {
                focus.current = true;
                archive([...history, { standards, results: result }]);
                commit([]);
              }}
            >
              {c.change}
            </button>
          </>
        )}
        {!reading && history.length > 0 && (
          <details data-sj-history="">
            <summary>
              {c.history} · {history.length}
            </summary>
            {history.map(({ results, standards: past }, i) => (
              <div className={ui.note} key={i}>
                <strong>
                  #{i + 1} · {c.decisions[results.decision]}
                </strong>
                {past.map((x, j) => (
                  <small key={x.id}>
                    {x.label} · {c.verdict[x.expected]} ·{" "}
                    {pair
                      .map(
                        (k) =>
                          c[k] +
                          " " +
                          c.status[results.turns[j].first[k].status] +
                          (results.turns[j].after ? " → " + c.status[results.turns[j].after![k].status] : ""),
                      )
                      .join(" / ")}
                  </small>
                ))}
              </div>
            ))}
          </details>
        )}
      </div>
    </details>
  );
}
