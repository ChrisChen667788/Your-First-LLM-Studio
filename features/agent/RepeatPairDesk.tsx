"use client";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Selection } from "./fair-bridge";
import {
  type Goal,
  type Bookmark,
  type PairIdentity,
  pin,
  changed,
  sameRules,
  progress,
  identityProblem,
  fingerprint,
} from "./repeat-pair";
import type { FactDigest, FactRules } from "./resolve-contract";
import { parseFactRules } from "./fact-pair";
import { Criteria } from "./RepeatPairCriteria";
import { repeatWords, type RepeatWords } from "./repeat-pair-copy";
import RepeatPairArchive from "./RepeatPairArchive";
import css from "./LocateDesk.module.css";
import style from "./RepeatPairDesk.module.css";

type Props = {
  locale: string;
  sample: boolean;
  selection: Selection;
  result?: FactDigest;
  rules: FactRules;
  onReuse: (rules: FactRules) => void;
  onReplace: () => void;
  close: () => void;
};

function Score({ data, w, title }: { data?: FactDigest | null; w: RepeatWords; title: string }) {
  return (
    <div className={style.tile} data-risk={!!(data?.risk.a || data?.risk.b)}>
      <strong>{title}</strong>
      {data ? (
        <>
          {(["a", "b"] as const).map((side) => (
            <span key={side}>
              {side === "a" ? w.original : w.candidate} · {w.fails} {data.failed[side]}{" "}
              {data.risk[side] && <b>{w.risk}</b>}
            </span>
          ))}
          <small>
            {w.unknown} {data.unknown} / {data.total}
          </small>
        </>
      ) : (
        <small>{w.unknown}</small>
      )}
    </div>
  );
}

type CompareProps = Props & { w: RepeatWords; book: Bookmark; pair: PairIdentity; forget: () => void };
function Compare({ w, book, pair, result, rules, onReplace, onReuse, forget }: CompareProps) {
  const state = changed(book, pair);
  const [agreed, agree] = useState(false),
    [verified, verify] = useState(false),
    [overwrite, allow] = useState(false),
    [clearing, ask] = useState(false);
  const yes = agreed && verified,
    same = sameRules(book.rules, rules),
    reason = progress(book, pair, rules, yes, result);

  const clear = useRef<HTMLButtonElement>(null);
  const changedRules = JSON.stringify([rules, result]);
  useLayoutEffect(() => {
    allow(false);
  }, [changedRules]);
  const replaces = (!same && rules.length > 0) || !!result;
  return (
    <div className={css.stack}>
      <div className={css.line}>
        <strong>
          {w.goals[book.goal]} · {w.active} {book.rules.length}
        </strong>
        <button
          ref={clear}
          className="cc-link"
          data-rp-clear=""
          type="button"
          onClick={() => ask(!clearing)}
          aria-expanded={clearing}
        >
          {w.clear}
        </button>
      </div>
      {clearing && (
        <div className={css.highlight}>
          <small>{w.clearNote}</small>
          <div className={css.line}>
            <button
              className="cc-button"
              type="button"
              data-rp-keep=""
              onClick={() => {
                ask(false);
                clear.current?.focus();
              }}
            >
              {w.cancel}
            </button>
            <button className="cc-button" type="button" data-rp-forget="" onClick={forget}>
              {w.confirm} · {w.clear}
            </button>
          </div>
        </div>
      )}
      <div className={css.line}>
        <strong data-rp-change={state}>{w.state[state]}</strong>
        <button type="button" className="cc-button" data-rp-replace="" onClick={onReplace}>
          {w.replace}
        </button>
      </div>
      <details className={css.panel} data-rp-rules="" open={state !== "previous"}>
        <summary>
          {w.requirements} · {book.rules.length}
        </summary>
        <Criteria w={w} book={book} />
      </details>
      {state !== "previous" && (
        <>
          <label>
            <input
              type="checkbox"
              data-rp-agree=""
              checked={agreed}
              onChange={(e) => {
                allow(false);
                agree(e.target.checked);
              }}
            />{" "}
            {w.agree}
          </label>
          <label>
            <input
              type="checkbox"
              data-rp-verify=""
              checked={verified}
              onChange={(e) => {
                allow(false);
                verify(e.target.checked);
              }}
            />{" "}
            {w.match}
          </label>
          {yes && replaces && (
            <label>
              <input
                type="checkbox"
                data-rp-overwrite=""
                checked={overwrite}
                onChange={(e) => allow(e.target.checked)}
              />{" "}
              {w.reset}
            </label>
          )}
          <div className={css.line}>
            <button
              type="button"
              data-rp-reuse=""
              className="cc-primary"
              disabled={!yes || (replaces && !overwrite)}
              onClick={() => {
                allow(false);
                onReuse(parseFactRules(book.rules));
              }}
            >
              {w.reuse}
            </button>
          </div>
        </>
      )}
      <div className={style.numbers}>
        <Score data={book.result} title={w.last} w={w} />
        {state !== "previous" && yes && same && reason !== "invalid" && (
          <Score data={result} title={w.now} w={w} />
        )}
      </div>
      {state !== "previous" && (
        <div className={style.callout} data-rp-progress={reason} role="status">
          {w.state[reason]}
        </div>
      )}
      <small>{w.guard}</small>
    </div>
  );
}

function Desk(props: Props) {
  const { locale, selection, sample, rules, result, close } = props;
  const w = useMemo(() => repeatWords(locale), [locale]);
  const a = selection.a.selection,
    b = selection.b.selection;
  const [ready, set] = useState<{ a: typeof a; b: typeof b; pair?: PairIdentity }>();
  const [goal, choose] = useState<Goal>("incident"),
    [book, keep] = useState<Bookmark>(),
    [error, say] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const issue = identityProblem(selection);
  useLayoutEffect(() => {
    let live = true;
    say(false);
    if (!issue)
      void fingerprint(selection)
        .then((pair) => {
          if (live) set({ a, b, pair });
        })
        .catch(() => {
          if (live) set({ a, b });
        });
    return () => {
      live = false;
    };
  }, [issue, selection, a, b]);
  useLayoutEffect(() => {
    heading.current?.focus();
  }, [book]);
  const snapshot = ready?.a === a && ready.b === b ? ready : undefined;
  const pair = (!issue && snapshot?.pair) || undefined;
  const mismatch = pair && book && pair.anchor !== book.anchor;
  function forget() {
    keep(undefined);
    choose("incident");
    say(false);
  }
  function hold() {
    if (!pair) return;
    try {
      keep(pin(pair, goal, rules, result));
      say(false);
    } catch {
      say(true);
    }
  }
  return (
    <section className={css.root + " " + style.desk} data-rp-desk="">
      <div className={css.line}>
        <h4 data-rp-heading="" ref={heading} tabIndex={-1}>
          {w.title}
        </h4>
        <button type="button" className="cc-link" data-rp-close="" onClick={close}>
          {w.close}
        </button>
      </div>
      <small>{sample ? w.sample : w.intro}</small>
      {issue ? (
        <strong role="alert">{w[issue]}</strong>
      ) : !pair ? (
        <span role="status">{snapshot ? w.stale : "…"}</span>
      ) : mismatch ? (
        <div className={css.line}>
          <strong role="status" data-rp-mismatch="">
            {w.state.mismatch}
          </strong>
          <button type="button" className="cc-button" data-rp-forget="" onClick={forget}>
            {w.clear}
          </button>
        </div>
      ) : (
        <>
          {book ? (
            <Compare key={JSON.stringify(pair)} {...props} w={w} book={book} pair={pair} forget={forget} />
          ) : (
            <>
              <div className={css.columns}>
                <label>
                  {w.goal}
                  <select data-rp-goal="" value={goal} onChange={(e) => choose(e.target.value as Goal)}>
                    {(["incident", "routine"] as const).map((item) => (
                      <option key={item} value={item}>
                        {w.goals[item]}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="cc-primary"
                  data-rp-pin=""
                  disabled={!rules.length}
                  onClick={hold}
                >
                  {w.pin} · {rules.length}
                </button>
              </div>
              {!rules.length && <small>{w.add}</small>}
              {error && <strong role="alert">{w.state.invalid}</strong>}
            </>
          )}
          {!sample && (
            <RepeatPairArchive
              key={JSON.stringify(pair) + String(!!book)}
              anchor={pair.anchor}
              w={w}
              book={book}
              onLoad={keep}
            />
          )}
        </>
      )}
    </section>
  );
}
export default function RepeatPairDesk(props: Props) {
  return <Desk key={String(props.sample)} {...props} />;
}
