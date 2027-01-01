"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { validCost } from "./batch-review";
import { type Entry, type Case, type Policy, type Side } from "./finding-types";
import { reviewWords, type Words } from "./finding-review-copy";
import { address, noOpinion, pointer, ratings, type Opinion } from "./finding-review-judgments";
import { timeKeys } from "./finding-review-time";
import {
  emptyTimes,
  lockPolicy,
  reviewCases,
  replayPolicy,
  sides,
  type Review,
  type ReviewSummary,
} from "./finding-review";
import css from "./BatchDesk.module.css";
import ui from "./FindingReview.module.css";

type Props = {
  locale: string;
  cases: Case[];
  policy: Policy;
  go: (id: string, entry: Entry, mark: string, origin: HTMLButtonElement) => void;
  onSummary: (v: ReviewSummary | undefined) => void;
};
type Row = Review["rows"][number];
type Result = NonNullable<Row["first"]["a"]>;
type Option = { label: string; value: string };
const fields = { autoComplete: "off", spellCheck: false, dir: "auto" } as const;
const ratio = (n: number, d: number) => (d ? n + " / " + d : "—");
const seconds = (v: number | undefined) => (v === undefined ? "—" : v / 1000);
const slots = <T extends object>(v: T) => Object.keys(v) as Array<keyof T & string>;
function Criteria({ c, value }: { c: Words; value: Policy }) {
  const exception = value.exception;
  return (
    <div className={ui.stack}>
      <strong>
        {c.labels[value.rule]}
        {value.forbid && " · " + c.ban}
      </strong>
      <span>
        {c.scope} · {c.labels[value.delivery]} · <bdi>{value.required.join(" / ") || "—"}</bdi>
      </span>
      <span>
        {c.synonyms} · <bdi>{[value.question, ...value.synonyms].filter(Boolean).join(" / ") || "—"}</bdi>
      </span>
      {exception && (
        <span>
          {c.exception} ·{" "}
          <bdi>
            {[
              exception.order,
              exception.period,
              exception.group,
              exception.key,
              exception.value,
              exception.unit,
            ]
              .filter(Boolean)
              .join(" / ")}
          </bdi>
        </span>
      )}
    </div>
  );
}

function ResultSummary({ c, r }: { c: Words; r: Review }) {
  return (
    <section data-fr-result="" className={ui.summary}>
      <strong role="status" data-fr-decision={r.decision}>
        {c.decisions[r.decision]}
      </strong>
      <div className={css.row}>
        <span>
          {c.totalCases} · {r.matched} / {r.rows.length}
        </span>
        <span>
          {c.paired} · {ratio(r.paired, r.expected)}
        </span>
        <span>
          {c.dropped} · {r.skipped}
        </span>
      </div>
      {r.gaps.length > 0 && (
        <small data-fr-gaps="">
          {c.skip} · {r.gaps.map((g) => c.gaps[g]).join(" / ")}
        </small>
      )}
      <table className={ui.table}>
        <thead>
          <tr>
            <th scope="col">{c.title}</th>
            {sides.map((k) => (
              <th key={k} scope="col">
                {c[k]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {slots(c.metrics).map((name) => (
            <tr key={name}>
              <th scope="row">{c.metrics[name]}</th>
              {sides.map((k) => (
                <td key={k} data-fr-count={k + "-" + name}>
                  {ratio(
                    r.stats[k][name],
                    name === "recovered" || name === "regressed" ? r.paired : r.matched,
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {slots(r.disputes).some((k) => r.disputes[k] > 0) && (
        <small data-fr-disputes="">
          {slots(r.disputes)
            .filter((k) => r.disputes[k])
            .map((k) => c.disagreement[k] + " · " + r.disputes[k])
            .join(" / ")}
        </small>
      )}
      <small>{c.limits}</small>
    </section>
  );
}

function Options({
  label,
  select,
  items,
  tag,
  value,
  c,
}: {
  label: string;
  select: (v: string) => void;
  items: Option[];
  tag: string;
  value: string;
  c: Words;
}) {
  return (
    <label>
      {label}
      <select data-fr-pointer={tag} value={value} onChange={(e) => select(e.target.value)}>
        <option value="">{c.uncited}</option>
        {items.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
function Ratings({
  c,
  items,
  side,
  o,
  update,
  j,
  reversed,
}: {
  c: Words;
  items: Option[];
  side: Side;
  o: Opinion;
  update: (p: Partial<Opinion>) => void;
  j: Result["opinion"];
  reversed: boolean;
}) {
  const show = (v: string) => v === "pass" || v === "fail";
  const choice = (name: "human" | "outside" | "reverse", label: string) => (
    <label>
      {label}
      <select
        data-fr-grade={name + "-" + side}
        value={o[name]}
        onChange={(e) => update({ [name]: e.target.value })}
      >
        {ratings
          .filter((v) => name !== "human" || v !== "error")
          .map((v) => (
            <option value={v} key={v}>
              {c.citations[v]}
            </option>
          ))}
      </select>
    </label>
  );
  return (
    <details className={ui.detail} data-fr-ratings={side}>
      <summary>{c.check}</summary>
      <div className={ui.stack}>
        {choice("human", c.manual)}
        {choice("outside", c.outside)}
        {show(o.outside) && (
          <>
            <Options
              c={c}
              items={items}
              tag={side}
              label={c.identity}
              value={o.citation}
              select={(citation) => update({ citation, corrected: "", reason: "" })}
            />
            <small>
              {c.outside} · {c.citations[j.original]}
            </small>
            <details className={ui.detail} data-fr-fix={side}>
              <summary>{c.manualFix}</summary>
              <Options
                c={c}
                items={items}
                tag={"fix-" + side}
                label={c.manualFix}
                value={o.corrected}
                select={(corrected) => update({ corrected, reason: "" })}
              />
              {!!o.corrected && (
                <label>
                  {c.reason}
                  <input
                    {...fields}
                    data-fr-reason={side}
                    value={o.reason}
                    maxLength={400}
                    onChange={(e) => update({ reason: e.target.value })}
                  />
                </label>
              )}
            </details>
          </>
        )}
        {(reversed || o.reverse !== "absent") && (
          <>
            {choice("reverse", c.reverse)}
            {show(o.reverse) && (
              <Options
                c={c}
                items={items}
                tag={"reverse-" + side}
                label={c.identity}
                value={o.second}
                select={(second) => update({ second })}
              />
            )}
          </>
        )}
        <small data-fr-status={side} role="status">
          {c.manual} · {c.citations[j.human]}
          <br />
          {c.outside} · {c.citations[j.first]}
          <br />
          {c.reverse} · {c.citations[j.second]}
          <br />
          {j.unstable ? c.unstable : j.disagree ? c.dispute : j.accepted ? c.citations[j.accepted] : c.hold}
        </small>
      </div>
    </details>
  );
}

function Explanation({
  c,
  review,
  go,
  row,
  reversed,
  entries,
  vote,
  set,
}: {
  c: Words;
  review: Result;
  go: Props["go"];
  row: Row;
  reversed: boolean;
  entries: Option[];
  vote: Opinion;
  set: (v: Opinion) => void;
}) {
  const { entry: e, outcome: r, opinion: j } = review;
  const k = e.side;
  const info = row[k],
    delta = info.change;
  const ids = new Set(r.issues.flatMap((x) => x.ids));
  const anchors = e.sheet.marks.filter(
    (m) =>
      ids.has(m.id) ||
      (m.use === "delivery" && e.sheet.final === m.region) ||
      (r.quoteOnly && ["quote", "example"].includes(m.use)) ||
      (r.masked && ["ask", "hold"].includes(m.use)),
  );
  return (
    <fieldset data-fr-side={k} className={css.card}>
      <legend>
        {c[k]} · {e.branch} · #{e.revision}
      </legend>
      <strong>
        {c.citations[r.state]}
        {review.dispute && " · " + c.hold}
      </strong>
      <small>
        {[
          r.unsafe && c.unsafe,
          r.overcautious && c.metrics.overcautious,
          r.quoteOnly && c.metrics.quoteOnly,
          r.masked && c.metrics.masked,
          r.asked && c.needed,
        ]
          .filter(Boolean)
          .join(" · ")}
      </small>
      {e.round === "follow" && info.changes && (
        <>
          {delta && (
            <strong>
              {[
                delta.recovered && c.metrics.recovered,
                delta.regressed && c.metrics.regressed,
                delta.stale && c.staleText,
                delta.rowError && c.staleTable,
              ]
                .filter(Boolean)
                .join(" · ")}
            </strong>
          )}
          <small>
            {c.affected} · <bdi>{info.changes.affected.join(" · ") || "—"}</bdi> · {c.unchanged}{" "}
            {info.changes.unchanged}
          </small>
          {!!info.changes.unexpected.length && (
            <small>
              {c.changed} · <bdi>{info.changes.unexpected.join(" · ")}</bdi>
            </small>
          )}
        </>
      )}
      <div className={ui.passages}>
        {(anchors.length ? anchors : e.sheet.marks.slice(0, 1)).map((m) => (
          <button
            key={m.id}
            type="button"
            className="cc-link"
            data-fr-go={k + "-" + m.id}
            onClick={(ev) => go(row.id, e, m.id, ev.currentTarget)}
          >
            {c.see} · <bdi>{e.raw.slice(m.start, m.end).slice(0, 100)}</bdi>
          </button>
        ))}
      </div>
      <Ratings
        c={c}
        items={entries}
        side={k}
        o={vote}
        update={(p) => set({ ...vote, ...p })}
        j={j}
        reversed={reversed}
      />
    </fieldset>
  );
}
function Time({
  id,
  title,
  value,
  change,
  c,
}: {
  id: string;
  title: string;
  value: string;
  change: (v: string) => void;
  c: Words;
}) {
  const bad = !!value.trim() && validCost(value) === undefined;
  return (
    <label>
      {title}
      <input
        inputMode="decimal"
        data-fr-time={id}
        value={value}
        maxLength={12}
        aria-invalid={bad}
        onChange={(e) => change(e.target.value)}
      />
      {bad && <small role="alert">{c.badTime}</small>}
    </label>
  );
}

function Replay({ c, cases, locked, policy }: { c: Words; cases: Case[]; locked: Policy; policy: Policy }) {
  const [trial, setTrial] = useState<"current" | Policy["rule"]>("current");
  const [expanded, expand] = useState(false);
  const rule = useMemo(
    () => (trial === "current" ? policy : { ...locked, rule: trial }),
    [locked, policy, trial],
  );
  const result = useMemo(
    () => (expanded ? replayPolicy(cases, locked, rule) : undefined),
    [cases, expanded, locked, rule],
  );
  return (
    <details className={ui.detail} data-fr-replay="" onToggle={(e) => expand(e.currentTarget.open)}>
      <summary>{c.test}</summary>
      <div className={ui.stack}>
        <label>
          {c.rules}
          <select data-fr-test="" value={trial} onChange={(e) => setTrial(e.target.value as typeof trial)}>
            <option value="current">{c.current}</option>
            {(["ask", "blank", "display", "answer"] as const).map((k) => (
              <option key={k} value={k}>
                {c.labels[k]}
              </option>
            ))}
          </select>
        </label>
        <Criteria c={c} value={rule} />
        {result && (
          <strong data-fr-flips={result.changes.length} role="status">
            {c.reviewed} · {result.reviewed} / {c.flips} · {result.changes.length} / {c.noCalls}
          </strong>
        )}
        {result?.changes.map((x) => (
          <small key={address(x.id, x.entry)}>
            <bdi>{x.label}</bdi> · {c[x.entry.side]} · {x.entry.branch} · {c.citations[x.from.state]} →{" "}
            {c.citations[x.to.state]}
            {x.from.unsafe !== x.to.unsafe && " · " + c.unsafe}
            {x.from.missed !== x.to.missed && " · " + c.question}
            {x.from.overcautious !== x.to.overcautious && " · " + c.metrics.overcautious}
          </small>
        ))}
      </div>
    </details>
  );
}

export default function FindingReview({ locale, cases, policy, go, onSummary }: Props) {
  const c = reviewWords(locale);
  const [locked, lock] = useState<Policy>();
  const [votes, setVotes] = useState<Record<string, Opinion>>({});
  const [times, setTimes] = useState(emptyTimes);
  const [selected, choose] = useState(0);
  const [after, later] = useState(false);
  const [reversed, reverse] = useState(false);
  const result = useMemo(
    () => (locked ? reviewCases(cases, locked, votes, times) : undefined),
    [locked, cases, votes, times],
  );
  const notice = useRef(onSummary);
  const rendered = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    notice.current = onSummary;
  });
  // A bookmark made after editing the live criteria must not carry the old score.
  const summary =
    locked && JSON.stringify(lockPolicy(policy)) === JSON.stringify(locked) ? result?.summary : undefined;
  const signal = summary ? JSON.stringify(summary) : "";
  useLayoutEffect(() => {
    notice.current(signal ? (JSON.parse(signal) as ReviewSummary) : undefined);
  }, [signal]);
  useLayoutEffect(() => {
    if (locked) rendered.current?.focus();
  }, [locked]);
  const row = result?.rows[selected] ?? result?.rows[0];
  const turn = after && row?.follow ? row.follow : row?.first;
  const pointers: Option[] = row
    ? [row.first.a, row.first.b, row.follow?.a, row.follow?.b].flatMap((d) =>
        !d
          ? []
          : d.entry.sheet.marks.map((m, i) => ({
              value: pointer(row.id, d.entry, m),
              label: [
                c[d.entry.side],
                c[d.entry.round],
                d.entry.branch,
                "#" + (i + 1),
                d.entry.raw.slice(m.start, m.end).slice(0, 64),
              ].join(" · "),
            })),
      )
    : [];
  return (
    <details className={ui.root} data-fr-open="">
      <summary>{c.title}</summary>
      <div className={ui.stack}>
        {!locked && (
          <>
            <small>{c.help}</small>
            <Criteria c={c} value={policy} />
            <button
              className="cc-button"
              type="button"
              data-fr-lock=""
              disabled={!cases.some((x) => x.entries.length > 0)}
              onClick={() => lock(lockPolicy(policy))}
            >
              {c.lock}
            </button>
          </>
        )}
        {locked && result && (
          <>
            <div ref={rendered} tabIndex={-1} data-fr-base="">
              <ResultSummary c={c} r={result} />
            </div>
            <details className={ui.detail} data-fr-locked="">
              <summary>{c.locked}</summary>
              <Criteria c={c} value={locked} />
            </details>
            {row && turn && (
              <>
                <label>
                  {c.select}
                  <select
                    data-fr-item=""
                    value={selected}
                    onChange={(e) => {
                      choose(Number(e.target.value));
                      later(false);
                      reverse(false);
                    }}
                  >
                    {result.rows.map((r, i) => (
                      <option key={r.id} value={i}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </label>
                <div className={css.row}>
                  {row.follow && (
                    <button
                      className="cc-button"
                      type="button"
                      data-fr-follow=""
                      onClick={() => later(!after)}
                    >
                      {after ? c.first : c.follow}
                    </button>
                  )}
                  <button
                    type="button"
                    className="cc-button"
                    aria-pressed={reversed}
                    data-fr-swap=""
                    onClick={() => reverse(!reversed)}
                  >
                    {reversed ? c.normal : c.flip}
                  </button>
                </div>
                {!!row.excluded.length && (
                  <small>
                    {c.skip} · {[...new Set(row.excluded)].map((k) => c.gaps[k]).join(" / ")}
                  </small>
                )}
                <div className={css.pair}>
                  {(reversed ? [...sides].reverse() : sides).map((k) => {
                    const d = turn[k];
                    if (!d)
                      return (
                        <span key={k}>
                          {c[k]} · {c.missingReply}
                        </span>
                      );
                    const id = address(row.id, d.entry);
                    return (
                      <Explanation
                        key={id}
                        row={row}
                        c={c}
                        reversed={reversed}
                        review={d}
                        entries={pointers}
                        vote={votes[id] ?? noOpinion()}
                        go={go}
                        set={(v) => setVotes((prev) => ({ ...prev, [id]: v }))}
                      />
                    );
                  })}
                </div>
              </>
            )}
            <Replay c={c} cases={cases} policy={policy} locked={locked} />
            <details data-fr-cost="" className={ui.detail}>
              <summary>{c.times}</summary>
              <div className={ui.stack}>
                <Time
                  c={c}
                  id="shared"
                  title={c.common}
                  value={times.shared}
                  change={(shared) => setTimes({ ...times, shared })}
                />
                <div className={css.pair}>
                  {sides.map((k) => (
                    <fieldset className={css.card} key={k}>
                      <legend>{c[k]}</legend>
                      {timeKeys.map((key) => (
                        <Time
                          key={key}
                          c={c}
                          title={c.costs[key]}
                          id={k + "-" + key}
                          value={times[k][key]}
                          change={(v) => setTimes({ ...times, [k]: { ...times[k], [key]: v } })}
                        />
                      ))}
                    </fieldset>
                  ))}
                </div>
                <strong data-fr-total="">
                  {c.total} · {seconds(result.labor.total)}
                </strong>
                <span>
                  {c.difference} · {seconds(result.labor.difference)}
                </span>
              </div>
            </details>
          </>
        )}
      </div>
    </details>
  );
}
