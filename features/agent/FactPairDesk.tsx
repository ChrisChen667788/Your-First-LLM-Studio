"use client";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FactRule, FactRules, FactDigest } from "./resolve-contract";
import type { FairSide, FairSides } from "./fair-workflow";
import { factWords, type FactWords } from "./fact-pair-copy";
import {
  type Issue,
  type Entry,
  type Evidence,
  type Book,
  marks,
  kinds,
  sides,
  problem,
  scan,
  around,
  createBook,
  updateRule,
  decide,
  digest,
  rulesOf,
} from "./fact-pair";
import style from "./FactPairDesk.module.css";
import css from "./LocateDesk.module.css";

type Props = {
  locale: string;
  sample: boolean;
  answers: FairSides<string>;
  rules: FactRules;
  onRules: (r: FactRules) => void;
  onResult: (v: FactDigest | undefined, rules?: FactRules) => void;
  close: () => void;
};
const safe = {
  autoComplete: "off",
  spellCheck: false,
  autoCorrect: "off",
  autoCapitalize: "off",
  dir: "auto",
} as const;
const blank: FactRule = { kind: "exact", value: "", unit: "", required: false };
function Card({
  text,
  item,
  w,
  side,
  submit,
}: {
  text: string;
  item: Entry;
  w: FactWords;
  side: FairSide;
  submit: (e: Evidence) => void;
}) {
  const { rule } = item;
  const [pos, setPos] = useState(0);
  const [open, show] = useState(false);
  const source = useRef<HTMLTextAreaElement>(null);
  const info = useMemo(() => scan(text, rule), [rule, text]);
  const hit = info.hits[pos],
    prior = item.marks[side],
    quote = hit && around(info.text, hit);
  const focus = useRef(false);
  useLayoutEffect(() => {
    if (!focus.current || !source.current || !open) return;
    const el = source.current;
    el.focus();
    el.setSelectionRange(hit?.start ?? 0, hit?.end ?? 0);
    focus.current = false;
  }, [open, hit]);
  function toggle() {
    if (open) {
      show(false);
      return;
    }
    focus.current = true;
    show(true);
  }
  return (
    <article data-fp-side={side} aria-label={w.side[side]} className={css.panel}>
      <div className={css.line}>
        <h6>{w.side[side]}</h6>
        <strong data-fp-status={side} data-state={prior?.result ?? "pending"}>
          {prior ? w.marks[prior.result] : w.pending}
        </strong>
      </div>
      <div aria-live="polite" className={css.stack}>
        {hit && quote ? (
          <>
            <div className={css.line}>
              <small>
                {w.labels[hit.kind]} · {w.line} {hit.line}
              </small>
              <small>
                {pos + 1} / {info.count}
              </small>
            </div>
            <div className={css.quote} dir="auto" data-fp-passage={side}>
              {quote.before}
              <mark data-fp-match={side}>{quote.match}</mark>
              {quote.after}
            </div>
            {hit.caution && <small>{w.caution}</small>}
          </>
        ) : (
          <p className={css.quote}>{w.noHit}</p>
        )}
        {info.count > info.hits.length && <small>{w.more}</small>}
        {info.suspicious && <small>{w.suspect}</small>}
      </div>
      <div className={css.line}>
        {info.hits.length > 1 && (
          <>
            <button
              type="button"
              className="cc-link"
              data-fp-prev={side}
              disabled={pos === 0}
              onClick={() => {
                setPos(pos - 1);
                show(false);
              }}
            >
              {w.previous}
            </button>
            <button
              type="button"
              className="cc-link"
              data-fp-next={side}
              disabled={pos === info.hits.length - 1}
              onClick={() => {
                setPos(pos + 1);
                show(false);
              }}
            >
              {w.next}
            </button>
          </>
        )}
        <button type="button" className="cc-link" data-fp-full={side} aria-expanded={open} onClick={toggle}>
          {open ? w.close : hit ? w.locate : w.full}
        </button>
      </div>
      {open && (
        <label>
          {w.full}
          <textarea data-fp-text={side} ref={source} {...safe} readOnly rows={6} value={info.text} />
        </label>
      )}
      <div className={style.actions} role="group" aria-label={w.side[side]}>
        {marks.map((r) => (
          <button
            type="button"
            className="cc-button"
            data-fp-mark={side + "-" + r}
            key={r}
            aria-pressed={prior?.result === r && prior.at === hit?.start}
            onClick={() => submit({ result: r, at: hit?.start })}
          >
            {w.marks[r]}
          </button>
        ))}
      </div>
      {prior?.at !== undefined && (
        <button
          type="button"
          className="cc-link"
          data-fp-anchor={side}
          onClick={() => {
            const index = info.hits.findIndex((x) => x.start === prior.at);
            if (index !== -1) {
              setPos(index);
              show(false);
            }
          }}
        >
          {w.anchor} · #{1 + info.hits.findIndex((x) => x.start === prior.at)}
        </button>
      )}
    </article>
  );
}
function Review({ locale, sample, answers, rules, onRules, onResult, close }: Props) {
  const w = factWords(locale);
  const [book, save] = useState(() => createBook(rules)),
    [index, pick] = useState(0);
  const [undo, remember] = useState<{ book: Book; index: number }>();
  const [edit, start] = useState<number>(),
    [draft, change] = useState<FactRule>(blank),
    [error, warn] = useState<Issue>(),
    [removing, remove] = useState(false);
  const pendingRule = useRef<FactRule>(blank);
  const heading = useRef<HTMLHeadingElement>(null),
    value = useRef<HTMLInputElement>(null),
    unit = useRef<HTMLInputElement>(null),
    confirmation = useRef<HTMLButtonElement>(null),
    editButton = useRef<HTMLButtonElement>(null);
  const [focus, request] = useState<{ to: "value" | "unit" | "heading" | "confirm" | "edit" }>();
  useLayoutEffect(() => {
    if (focus)
      (
        ({ heading, value, unit, confirm: confirmation, edit: editButton })[focus.to].current ?? value.current
      )?.focus();
  }, [focus]);
  const row = book[index],
    status = digest(book),
    quantity = draft.kind === "quantity";
  function update(patch: Partial<FactRule>) {
    warn(undefined);
    change({ ...draft, ...patch });
  }
  function commit(next: Book, i: number, history = true) {
    if (history && next !== book) remember({ book, index });
    if (!history) remember(undefined);
    pick(i);
    save(next);
    if (next.length !== book.length || next.some((x, n) => x.rule !== book[n].rule)) onRules(rulesOf(next));
    if (next !== book) onResult(digest(next), rulesOf(next));
  }
  function reset() {
    change(edit === undefined ? blank : pendingRule.current);
    start(undefined);
    warn(undefined);
    remove(false);
  }
  function add() {
    const candidate = { ...draft, value: draft.value.trim(), unit: draft.unit.trim() };
    const issue = problem(
      candidate,
      rulesOf(book).filter((_, i) => i !== edit),
    );
    if (issue) {
      warn(issue);
      request({ to: issue === "unit" ? "unit" : "value" });
      return;
    }
    const i = edit ?? book.length;
    commit(updateRule(book, i, candidate), i);
    reset();
    request({ to: "heading" });
  }
  return (
    <section className={css.root + " " + style.desk} data-fp-desk="">
      <div className={css.line}>
        <h5>
          {w.title}
          {sample ? " · " + w.demo : ""}
        </h5>
        <button className="cc-link" type="button" data-fp-close="" onClick={close}>
          {w.close}
        </button>
      </div>
      <small>{w.intro}</small>
      <div className={css.highlight}>
        <div className={style.fields}>
          <label>
            {w.kind}
            <select
              data-fp-kind=""
              value={draft.kind}
              disabled={removing}
              onChange={(e) =>
                update({
                  kind: e.target.value as FactRule["kind"],
                  unit: "",
                  required: e.target.value === "forbid",
                })
              }
            >
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {w.kinds[k]}
                </option>
              ))}
            </select>
          </label>
          <label>
            {quantity ? w.num : w.value}
            <input
              data-fp-value=""
              {...safe}
              disabled={removing}
              ref={value}
              value={draft.value}
              aria-invalid={!!error && error !== "unit"}
              onChange={(e) => update({ value: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  add();
                }
              }}
            />
          </label>
          {quantity && (
            <label>
              {w.unit}
              <input
                data-fp-unit=""
                {...safe}
                disabled={removing}
                ref={unit}
                value={draft.unit}
                aria-invalid={error === "unit"}
                onChange={(e) => update({ unit: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    add();
                  }
                }}
              />
            </label>
          )}
        </div>
        {quantity && <small>{w.hint}</small>}
        {edit !== undefined && <small>{w.discard}</small>}
        {error && <strong role="alert">{w.issue[error]}</strong>}
        <div className={css.line}>
          <label>
            <input
              type="checkbox"
              data-fp-required=""
              disabled={removing || draft.kind === "forbid"}
              checked={draft.kind === "forbid" || draft.required}
              onChange={(e) => update({ required: e.target.checked })}
            />{" "}
            {w.required}
          </label>
          {edit !== undefined && (
            <button
              className="cc-link"
              data-fp-cancel=""
              type="button"
              onClick={() => {
                reset();
                request({ to: "edit" });
              }}
            >
              {w.cancel}
            </button>
          )}
          <button type="button" disabled={removing} className="cc-primary" data-fp-add="" onClick={add}>
            {edit !== undefined ? w.save : w.add}
          </button>
        </div>
      </div>
      <div className={css.line}>
        {status ? (
          <div className={css.stack} role="status" data-fp-count="">
            {w.counted} {status.confirmed} / {status.total} · {w.unknown} {status.unknown}
            {sides
              .filter((k) => status.risk[k])
              .map((k) => (
                <strong key={k} data-fp-risk={k}>
                  {w.side[k]} · {w.risk}
                </strong>
              ))}
          </div>
        ) : (
          <small>{w.empty}</small>
        )}
        {undo && (
          <button
            type="button"
            className="cc-link"
            disabled={removing || edit !== undefined}
            data-fp-undo=""
            onClick={() => {
              commit(undo.book, undo.index, false);
              request({ to: "heading" });
            }}
          >
            {w.undo}
          </button>
        )}
      </div>
      {row && (
        <>
          <div className={css.line + " " + style.toolbar}>
            <label>
              {w.kind} · {book.length}/8
              <select
                data-fp-list=""
                value={index}
                disabled={removing || edit !== undefined}
                onChange={(e) => {
                  pick(Number(e.target.value));
                  request({ to: "heading" });
                }}
              >
                {book.map((entry, i) => (
                  <option key={i} value={i}>
                    #{i + 1} · {entry.rule.value} {entry.rule.unit} ·{" "}
                    {sides
                      .map(
                        (k) =>
                          w.side[k] + " " + (entry.marks[k] ? w.marks[entry.marks[k].result] : w.pending),
                      )
                      .join(" / ")}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="cc-link"
              data-fp-edit=""
              ref={editButton}
              disabled={removing || edit !== undefined}
              onClick={() => {
                warn(undefined);
                pendingRule.current = draft;
                start(index);
                change(row.rule);
                request({ to: "value" });
              }}
            >
              {w.edit}
            </button>
            <button
              type="button"
              className="cc-link"
              data-fp-remove=""
              disabled={removing || edit !== undefined}
              onClick={() => {
                remove(true);
                request({ to: "confirm" });
              }}
            >
              {w.remove}
            </button>
          </div>
          <h5 data-fp-heading="" tabIndex={-1} ref={heading}>
            {w.kinds[row.rule.kind]} ·{" "}
            <bdi>
              {row.rule.value} {row.rule.unit}
            </bdi>
            {row.rule.required || row.rule.kind === "forbid" ? " · " + w.required : ""}
          </h5>
          {removing && (
            <div className={css.highlight}>
              <small>{w.discard}</small>
              <div className={css.line}>
                <button
                  type="button"
                  className="cc-button"
                  data-fp-keep=""
                  onClick={() => {
                    remove(false);
                    request({ to: "edit" });
                  }}
                >
                  {w.cancel}
                </button>
                <button
                  type="button"
                  className="cc-button"
                  ref={confirmation}
                  data-fp-delete=""
                  onClick={() => {
                    commit(
                      book.filter((_, i) => i !== index),
                      Math.max(0, index - 1),
                    );
                    remove(false);
                    request({ to: "heading" });
                  }}
                >
                  {w.confirm}
                </button>
              </div>
            </div>
          )}
          {edit === undefined && !removing && (
            <div className={style.pair}>
              {sides.map((k) => (
                <Card
                  key={JSON.stringify([index, k, row.rule])}
                  text={answers[k]}
                  w={w}
                  item={row}
                  side={k}
                  submit={(mark) => commit(decide(book, index, k, mark), index)}
                />
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
// No previous acknowledgement survives a replacement. The parent additionally
// keys this component by the authorization revision, even for identical text.
export default function FactPairDesk(p: Props) {
  const key = JSON.stringify([p.sample, p.answers.a, p.answers.b]);
  const prior = useRef(key);
  useLayoutEffect(() => {
    if (prior.current !== key) {
      prior.current = key;
      p.onResult(undefined);
    }
  }, [key, p]);
  return <Review key={key} {...p} />;
}
