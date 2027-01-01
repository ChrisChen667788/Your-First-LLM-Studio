"use client";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { BlindPairProps, FairSides } from "./fair-workflow";
import { blindWords, type BlindWords } from "./blind-pair-copy";
import {
  allowed,
  compareBlind,
  conceal,
  defaults,
  fresh,
  goals,
  other,
  pick,
  preference,
  ready,
  reuse,
  sides,
  template,
  validRule,
  validSpan,
  type BlindReport,
  type Choice,
  type Criteria,
  type Grade,
  type Round,
  type Shown,
} from "./blind-pair";
import css from "./LocateDesk.module.css";
import style from "./BlindPairDesk.module.css";

type Base = { w: BlindWords; c: Criteria };
const safe = { autoComplete: "off", spellCheck: false } as const;

function Setup({ w, c, update, begin }: { update: (next: Criteria) => void; begin: () => void } & Base) {
  const rule = useRef<HTMLTextAreaElement>(null),
    code = useRef<HTMLTextAreaElement>(null);
  const [source, fill] = useState("");
  const [invalid, warn] = useState<"rule" | "source">();
  return (
    <>
      <small>{w.warning}</small>
      <label>
        {w.goal}
        <select
          data-bp-goal=""
          value={c.goal}
          onChange={(e) => update({ ...c, goal: e.target.value as Criteria["goal"] })}
        >
          {goals.map((k) => (
            <option key={k} value={k}>
              {w.goals[k]}
            </option>
          ))}
        </select>
      </label>
      <label>
        {w.rule}
        <textarea
          ref={rule}
          rows={3}
          {...safe}
          maxLength={240}
          dir="auto"
          data-bp-rule=""
          aria-invalid={invalid === "rule"}
          value={c.rule}
          onChange={(e) => {
            warn(undefined);
            update({ ...c, rule: e.target.value });
          }}
        />
      </label>
      {invalid === "rule" && <small role="alert">{w.required}</small>}
      {(["why", "coverage"] as const).map((k) => (
        <label key={k}>
          <input
            type="checkbox"
            data-bp-check={k}
            checked={c[k]}
            onChange={(e) => update({ ...c, [k]: e.target.checked })}
          />{" "}
          {w.fields[k]}
        </label>
      ))}
      <details className={css.panel} data-bp-template="">
        <summary>{w.template}</summary>
        <div className={css.stack}>
          <small>{w.policy}</small>
          <label>
            {w.template}
            <textarea
              data-bp-json=""
              readOnly
              rows={2}
              {...safe}
              value={template(c)}
              onFocus={(e) => e.currentTarget.select()}
            />
          </label>
          <label>
            {w.paste}
            <textarea
              ref={code}
              rows={2}
              {...safe}
              data-bp-paste=""
              aria-invalid={invalid === "source"}
              value={source}
              onChange={(e) => {
                warn(undefined);
                fill(e.target.value);
              }}
            />
          </label>
          {invalid === "source" && <small role="alert">{w.invalid}</small>}
          <button
            type="button"
            className="cc-button"
            data-bp-load=""
            onClick={() => {
              const next = reuse(source);
              if (!next) {
                warn("source");
                code.current?.focus();
                return;
              }
              update(next);
              warn(undefined);
              fill("");
              rule.current?.focus();
            }}
          >
            {w.load}
          </button>
        </div>
      </details>
      <button
        type="button"
        className="cc-primary"
        data-bp-start=""
        onClick={() => {
          if (!validRule(c.rule)) {
            warn("rule");
            rule.current?.focus();
            return;
          }
          begin();
        }}
      >
        {w.start}
      </button>
    </>
  );
}
function Card({
  w,
  c,
  g,
  index,
  view,
  change,
}: { g: Grade; index: number; view: Shown; change: (g: Grade) => void } & Base) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [error, show] = useState(false);
  function select(all = false) {
    const el = area.current;
    if (!el) return;
    const span = all
      ? { start: 0, end: view.text.length }
      : { start: el.selectionStart, end: el.selectionEnd };
    if (!validSpan(view.text, span)) {
      show(true);
      el.focus();
      return;
    }
    show(false);
    change(pick(g, span));
  }
  const axes = ["fact", ...(c.why ? ["why"] : []), ...(c.coverage ? ["coverage"] : [])] as (
    "fact" | "why" | "coverage"
  )[];
  return (
    <section className={css.panel} aria-label={w.answer + " " + (index + 1)} data-bp-card={index}>
      <label>
        {w.answer} {index + 1}
        <textarea
          {...safe}
          className={style.snippet}
          ref={area}
          dir="auto"
          data-bp-text={index}
          rows={view.text.length > 80 || view.text.split("\n", 4).length > 3 ? 6 : 3}
          value={view.text}
          readOnly
          aria-invalid={error}
        />
      </label>
      <div className={style.panel}>
        <button type="button" className="cc-button" data-bp-select={index} onClick={() => select()}>
          {w.range}
        </button>
        <button type="button" className="cc-link" data-bp-full={index} onClick={() => select(true)}>
          {w.full}
        </button>
      </div>
      {error && <small role="alert">{w.invalidSpan}</small>}
      {g.span && (
        <button
          data-bp-back={index}
          type="button"
          className="cc-link"
          onClick={() => {
            area.current?.focus();
            area.current?.setSelectionRange(g.span!.start, g.span!.end);
          }}
        >
          {w.see} · {g.span.start + 1}–{g.span.end}
        </button>
      )}
      {axes.map((k) => (
        <label key={k}>
          {w.fields[k]}
          <select
            data-bp-axis={k}
            data-bp-fact={k === "fact" ? index : undefined}
            value={g[k] ?? ""}
            onChange={(e) => change({ ...g, [k]: e.target.value || undefined })}
          >
            <option value="">—</option>
            {Object.entries(w.fact).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
      ))}
      <label>
        {w.fields.harm}
        <select
          data-bp-harm={index}
          value={g.harm ?? ""}
          onChange={(e) => change({ ...g, harm: (e.target.value || undefined) as Grade["harm"] })}
        >
          <option value="">—</option>
          {Object.entries(w.harm).map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </select>
      </label>
    </section>
  );
}
function Pass({
  w,
  c,
  shown,
  r,
  set,
  lock,
}: { shown: FairSides<Shown>; r: Round; set: (next: Round) => void; lock: () => void } & Base) {
  const [error, say] = useState(false);
  const alert = useRef<HTMLDivElement>(null);
  function update(next: Round) {
    say(false);
    set(next);
  }
  return (
    <>
      <div className={css.highlight}>
        <bdi>
          {w.goals[c.goal]} · {c.rule}
        </bdi>
        <small>{w.tip}</small>
      </div>
      <div className={style.pair}>
        {[r.one, other(r.one)].map((s, n) => (
          <Card
            key={n}
            w={w}
            c={c}
            index={n}
            g={r.grades[s]}
            view={shown[s]}
            change={(g) => update({ ...r, choice: undefined, grades: { ...r.grades, [s]: g } })}
          />
        ))}
      </div>
      <label>
        {w.choice}
        <select
          data-bp-choice=""
          value={r.choice ?? ""}
          onChange={(e) => update({ ...r, choice: (e.target.value || undefined) as Choice | undefined })}
        >
          <option value="">—</option>
          {(Object.keys(w.pick) as Choice[]).map((v) => (
            <option key={v} value={v} disabled={!allowed(r, v, c, shown)}>
              {w.pick[v]}
            </option>
          ))}
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          data-bp-recognized=""
          checked={r.identified}
          onChange={(e) => update({ ...r, identified: e.target.checked })}
        />{" "}
        {w.recognized}
      </label>
      {error && (
        <div role="alert" tabIndex={-1} ref={alert}>
          {w.incomplete}
        </div>
      )}
      <button
        type="button"
        className="cc-primary"
        data-bp-lock=""
        onClick={() => {
          if (!ready(r, c, shown)) {
            say(true);
            requestAnimationFrame(() => alert.current?.focus());
            return;
          }
          lock();
        }}
      >
        {w.lock}
      </button>
    </>
  );
}

type ResultProps = {
  value: BlindReport;
  rounds: [Round, Round];
  models: BlindPairProps["models"];
  shown: FairSides<Shown>;
} & Base;
function Result({ w, c, models, shown, value, rounds }: ResultProps) {
  return (
    <div data-bp-result="" className={css.stack}>
      <strong>
        {w.goals[c.goal]} · {w.trend[value.trend]}
      </strong>
      <bdi>{c.rule}</bdi>
      {value.checks.length > 0 && (
        <div className={style.flag}>
          {value.checks.map((key) => (
            <div data-bp-need={key} key={key}>
              {w.checks[key]}
            </div>
          ))}
        </div>
      )}
      <div className={css.highlight}>
        <strong>{w.preferences}</strong>
        {rounds.map((r, n) => {
          const pref = preference(r);
          return (
            <small key={n}>
              {w.round[n]} · {pref === "a" || pref === "b" ? w.side[pref] : w.pick[r.choice!]}
            </small>
          );
        })}
      </div>
      <div className={style.pair}>
        {sides.map((s) => (
          <section className={css.panel} data-bp-side={s} key={s}>
            <strong>
              {w.side[s]} {models?.[s] && <bdi>{models[s]}</bdi>} · {w.fact[value[s].outcome]}
            </strong>
            {value[s].risk && <small>{w.checks.risk}</small>}
            {Object.entries(value[s].changes)
              .filter(([, v]) => v)
              .map(([key]) => (
                <strong key={key}>{w.fields[key as keyof typeof w.fields]}</strong>
              ))}
            {rounds.map((r, n) => {
              const g = r.grades[s];
              return (
                <div key={n} className={css.stack}>
                  <span>
                    {w.round[n]} · {w.answer} {r.one === s ? 1 : 2}
                  </span>
                  <small>
                    {w.fields.fact} · {w.fact[g.fact!]}
                    <br />
                    {c.why && (
                      <>
                        {w.fields.why} · {w.fact[g.why!]}
                        <br />
                      </>
                    )}
                    {c.coverage && (
                      <>
                        {w.fields.coverage} · {w.fact[g.coverage!]}
                        <br />
                      </>
                    )}
                    {w.fields.harm} · {w.harm[g.harm!]}
                  </small>
                  {g.span && (
                    <details data-bp-proof={n}>
                      <summary>
                        {w.see} · {g.span.start + 1}–{g.span.end}
                      </summary>
                      <div dir="auto" className={style.note} tabIndex={0}>
                        {shown[s].text.slice(g.span.start, g.span.end)}
                      </div>
                    </details>
                  )}
                </div>
              );
            })}
          </section>
        ))}
      </div>
    </div>
  );
}

type RecordView = Omit<ResultProps, "w">;
function Review({
  answers,
  models,
  context,
  record,
  onIdentify,
  recognized,
  w,
  close,
}: { w: BlindWords; close: () => void; record: (v: RecordView) => void } & BlindPairProps) {
  const modal = useRef<HTMLDialogElement>(null),
    head = useRef<HTMLHeadingElement>(null),
    id = useId();
  const [c, update] = useState(defaults);
  const [r, set] = useState<Round>(),
    [first, save] = useState<Round>(),
    [result, show] = useState<BlindReport>();
  const shown = useMemo(
    () => ({ a: conceal(answers.a, models), b: conceal(answers.b, models) }),
    [answers, models],
  );
  const rule = useMemo(() => conceal(c.rule, models), [c.rule, models]);
  const phase = result ? 3 : first ? 2 : r ? 1 : 0;
  useLayoutEffect(() => {
    const el = modal.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useLayoutEffect(() => {
    modal.current?.scrollTo(0, 0);
    head.current?.focus();
  }, [phase]);
  const review = { ...c, rule: rule.text };
  function lock() {
    if (!r) return;
    if (r.identified) onIdentify?.();
    if (!first) {
      save(r);
      set(fresh(other(r.one)));
      return;
    }
    const report = compareBlind(
      context,
      c,
      shown,
      recognized ? { ...first, identified: true } : first,
      r,
      !!rule.masked.length,
    );
    if (report) {
      onIdentify?.();
      show(report);
    }
  }
  return (
    <dialog
      className={style.modal}
      data-bp-dialog=""
      ref={modal}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className={css.root}>
        <div className={css.line}>
          <h3 id={id} data-bp-heading="" tabIndex={-1} ref={head}>
            {[w.setup, w.round[0], w.round[1], w.result][phase]}
          </h3>
          <button className="cc-link" data-bp-close="" type="button" onClick={close}>
            {w.close}
          </button>
        </div>
        {phase === 0 && (
          <Setup
            w={w}
            c={c}
            update={update}
            begin={() => set(fresh(crypto.getRandomValues(new Uint8Array(1))[0] < 128 ? "a" : "b"))}
          />
        )}
        {r && !result && (
          <Pass
            key={phase}
            c={review}
            w={first ? { ...w, lock: w.reveal } : w}
            r={r}
            shown={shown}
            set={(next) => {
              if (next.identified) onIdentify?.();
              set(next);
            }}
            lock={lock}
          />
        )}
        {result && first && r && (
          <>
            <Result value={result} rounds={[first, r]} models={models} w={w} c={c} shown={shown} />
            <button
              className="cc-primary"
              type="button"
              data-bp-apply=""
              onClick={() => {
                record({ value: result, rounds: [first, r], models, c, shown });
                close();
              }}
            >
              {w.apply}
            </button>
          </>
        )}
      </div>
    </dialog>
  );
}
function Session(p: BlindPairProps) {
  const w = useMemo(() => blindWords(p.locale), [p.locale]);
  const [open, show] = useState(false),
    [history, set] = useState<RecordView>(),
    [remove, confirm] = useState(false);
  const focus = useRef<HTMLButtonElement>(null),
    returnFocus = useRef(false);
  const decision = history?.value.digest;
  const { onModal } = p;
  useLayoutEffect(() => {
    onModal?.(open);
    return () => onModal?.(false);
  }, [open, onModal]);
  const can = !!p.answers.a.trim() && !!p.answers.b.trim();
  useLayoutEffect(() => {
    if (!open && returnFocus.current) {
      focus.current?.focus();
      returnFocus.current = false;
    }
  }, [open, decision, remove]);
  const refocus = () => {
    returnFocus.current = true;
  };
  return (
    <section className={css.panel} data-bp-desk="">
      <div className={css.line}>
        <strong>{w.heading}</strong>
        <small>
          {p.context.sample ? w.sample + " · " : ""}
          {w.scope[p.context.mode]}
          {p.context.mode === "equal" ? " × " + p.context.limit : ""}
        </small>
      </div>
      <small>{can ? w.intro : w.empty}</small>
      {decision ? (
        <div className={css.stack}>
          <strong role="status" data-bp-submitted="">
            {w.submitted} · {w.side.a} {w.fact[decision.outcome.a]} · {w.side.b} {w.fact[decision.outcome.b]}
          </strong>
          {history && (
            <details data-bp-replay="">
              <summary>{w.result}</summary>
              <Result {...history} w={w} />
            </details>
          )}
          {remove && <div role="alert">{w.confirm}</div>}
          <div className={css.line}>
            <button
              type="button"
              data-bp-remove=""
              ref={focus}
              className="cc-button"
              onClick={() => {
                if (!remove) {
                  confirm(true);
                  return;
                }
                refocus();
                p.onResult(undefined);
                set(undefined);
                confirm(false);
              }}
            >
              {w.remove}
            </button>
            {remove && (
              <button
                className="cc-link"
                type="button"
                data-bp-cancel=""
                onClick={() => {
                  confirm(false);
                  focus.current?.focus();
                }}
              >
                {w.cancel}
              </button>
            )}
          </div>
        </div>
      ) : (
        <button
          type="button"
          data-bp-open=""
          ref={focus}
          className="cc-button"
          disabled={!can}
          onClick={() => show(true)}
        >
          {w.open}
        </button>
      )}
      {open && (
        <Review
          {...p}
          w={w}
          close={() => {
            refocus();
            show(false);
          }}
          record={(v) => {
            set(v);
            p.onResult(v.value.digest);
          }}
        />
      )}
    </section>
  );
}
export default function BlindPairDesk(p: BlindPairProps) {
  return <Session key={p.context.token} {...p} />;
}
