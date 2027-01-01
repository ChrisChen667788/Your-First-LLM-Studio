"use client";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { LocateSeed, TrialDigest } from "./locate-bridge";
import {
  alias,
  blankForm,
  exercise,
  grades,
  header,
  line,
  makePlan,
  maxLength,
  rehearsal,
  seedBlock,
  sides,
  sources,
  template,
  type Form,
  type Plan,
  type Scenario,
  type Source,
  type Grade,
} from "./trial-pair-plan";
import { inspect, type Inspection } from "./trial-pair-review";
import { trialWords, type TrialWords } from "./trial-pair-copy";
import { trialReasons } from "./trial-pair-reasons";
import TrialPairReport from "./TrialPairReport";
import css from "./TrialPairDesk.module.css";

const plain = { autoComplete: "off", autoCorrect: "off", spellCheck: false, autoCapitalize: "off" } as const;
type Props = { locale: string; seed: LocateSeed; onResult: (value: TrialDigest | undefined) => void };

function Preview({ c, plan }: { c: TrialWords; plan: Plan }) {
  return (
    <div className={css.card} data-tp-preview="">
      <span>
        {c.plan} · <b data-tp-size="">{plan.slots.length}</b> ({plan.layouts.length} × 2 × {plan.rounds})
      </span>
      {plan.layouts.map((x) => (
        <div className={css.line} key={x.place}>
          <small>
            {c.position[x.place]} · #{x.position}
            {x.original && x.place !== "original" ? " · " + c.position.original : ""}
          </small>
          <div className={css.order}>
            {x.rows.map((r, i) =>
              i + 1 === x.position ? (
                <strong key={r}>
                  <bdi>{r}</bdi>
                </strong>
              ) : (
                <bdi key={r}>{r}</bdi>
              ),
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
function Key({ c }: { c: TrialWords }) {
  const explanations = [c.order, c.model, c.evidence, c.settings, c.actual, c.request, c.source, c.grade];
  return (
    <details>
      <summary>{c.columns}</summary>
      <div className={css.stack}>
        {header.split("\t").map((col, i) => (
          <small key={col}>
            <code>{col}</code> · {explanations[i]}
          </small>
        ))}
        <strong>{c.source}</strong>
        {sources.map((s) => (
          <small key={s}>
            <code>{s}</code> · {c.values[s]}
          </small>
        ))}
        <strong>{c.grade}</strong>
        {grades.map((g) => (
          <small key={g}>
            <code>{g}</code> · {c.values[g]}
          </small>
        ))}
        <small>{c.precedence}</small>
      </div>
    </details>
  );
}
function Add({
  c,
  plan,
  text,
  append,
}: {
  c: TrialWords;
  plan: Plan;
  text: string;
  append: (s: string) => void;
}) {
  const [index, pick] = useState(0);
  const [req, identify] = useState("");
  const [source, markSource] = useState<Source | "">("");
  const [grade, markGrade] = useState<Grade | "">("");
  const [known, check] = useState(false);
  const slot = plan.slots[index];
  const approved = !!source && !!grade && known && alias(req);
  return (
    <details data-tp-add="">
      <summary>{c.add}</summary>
      <div className={css.stack}>
        <label>
          {c.order}
          <select
            data-tp-slot=""
            value={index}
            onChange={(e) => {
              pick(Number(e.target.value));
              check(false);
              identify("");
              markGrade("");
              markSource("");
            }}
          >
            {plan.slots.map((s, i) => (
              <option value={i} key={s.id}>
                {c.position[s.place]} · {s.round} · {s.side}
              </option>
            ))}
          </select>
        </label>
        <div className={css.note}>
          <span>
            {c[slot.side]} · <bdi>{slot.model}</bdi>
          </span>
          <span>
            {c.evidence} · <bdi>{slot.evidence}</bdi>
          </span>
          <span>
            {c.settings} · <bdi>{slot.settings}</bdi>
          </span>
          <span>
            {c.actual} · <bdi>{slot.order}</bdi>
          </span>
        </div>
        <label>
          {c.request}
          <input
            {...plain}
            data-tp-request=""
            value={req}
            maxLength={32}
            aria-invalid={!!req && !alias(req)}
            onChange={(e) => identify(e.target.value)}
          />
        </label>
        <div className={css.grid}>
          <label>
            {c.source}
            <select data-tp-source="" value={source} onChange={(e) => markSource(e.target.value as Source)}>
              <option value="">—</option>
              {sources.map((s) => (
                <option key={s} value={s}>
                  {c.values[s]}
                </option>
              ))}
            </select>
          </label>
          <label>
            {c.grade}
            <select data-tp-grade="" value={grade} onChange={(e) => markGrade(e.target.value as Grade)}>
              <option value="">—</option>
              {grades.map((g) => (
                <option key={g} value={g}>
                  {c.values[g]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <small>{c.precedence}</small>
        <label className={css.check}>
          <input data-tp-known="" type="checkbox" checked={known} onChange={(e) => check(e.target.checked)} />
          {c.run}
        </label>
        <button
          type="button"
          className="cc-button"
          data-tp-append=""
          disabled={!approved}
          onClick={() => {
            if (!approved) return;
            append(
              (text.trim() ? text.replace(/[\r\n]+$/u, "") : header) + "\n" + line(slot, req, source, grade),
            );
            check(false);
            identify("");
            markGrade("");
            markSource("");
            pick((index + 1) % plan.slots.length);
          }}
        >
          {c.append}
        </button>
      </div>
    </details>
  );
}
function Work({ locale, seed, onResult }: Props) {
  const c = useMemo(() => trialWords(locale), [locale]);
  const why = trialReasons(locale);
  const [form, update] = useState<Form>(blankForm);
  const [scenario, pick] = useState<Scenario>("fixed");
  const [plan, freeze] = useState<Plan>();
  const [text, write] = useState("");
  const [report, record] = useState<Inspection>();
  const [reset, ask] = useState(false);
  const head = useRef<HTMLHeadingElement>(null);
  const start = useRef<HTMLHeadingElement>(null);
  const records = useRef<HTMLTextAreaElement>(null);
  const blank = useRef<HTMLTextAreaElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const clear = useRef<HTMLButtonElement>(null);
  const block = seedBlock(seed);
  const problem = makePlan({ ...form, reorderable: true });
  const state = makePlan(form);
  useLayoutEffect(() => {
    (plan ? start : head).current?.focus();
  }, [plan]);
  useLayoutEffect(() => {
    if (reset) cancel.current?.focus();
  }, [reset]);
  function open(value: Form, mode?: Scenario) {
    const p = makePlan(value);
    if (block || typeof p === "string" || plan) return;
    update(value);
    freeze(p);
    write(mode ? rehearsal(seed, p, mode) : "");
  }
  function edit(next: string) {
    write(next);
    record(undefined);
    onResult(undefined);
  }
  function focusLine(row?: number) {
    const area = records.current;
    if (!area) return;
    area.focus();
    if (row !== undefined) {
      const lines = area.value.split("\n");
      const start = lines.slice(0, row - 1).reduce((n, l) => n + l.length + 1, 0);
      area.setSelectionRange(start, start + (lines[row - 1]?.length ?? 0));
    }
  }
  return (
    <section className={css.root} data-tp-desk="">
      <h4 ref={head} tabIndex={-1} data-tp-heading="">
        {c.title}
      </h4>
      <small>{c.intro}</small>
      <div className={css.note}>
        <strong>
          {seed.sample ? c.sample : c.personal} · {c.issue[seed.issue]}
        </strong>
        <div className={css.row}>
          {(["accepted", "pending", "unmatched", "missingAnswers"] as const).map((k) => (
            <span key={k}>
              {c[k]} · {seed[k]}
            </span>
          ))}
          <span>
            {c.risk} · {seed.highRisk}
          </span>
        </div>
        <small>{c.offline}</small>
        {block && <strong role="status">{why.decisions[block]}</strong>}
      </div>
      {!block && !plan && (
        <>
          {seed.sample && (
            <div className={css.grid}>
              <label>
                {c.scenario}
                <select
                  data-tp-scenario=""
                  value={scenario}
                  onChange={(e) => pick(e.target.value as Scenario)}
                >
                  {(Object.keys(c.scenarios) as Scenario[]).map((k) => (
                    <option value={k} key={k}>
                      {c.scenarios[k]}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="cc-button"
                data-tp-demo=""
                onClick={() => open(exercise(), scenario)}
              >
                {c.demo}
              </button>
            </div>
          )}
          <small>
            {c.aliases} {why.form.alias}
          </small>
          <label>
            {c.rows}
            <textarea
              {...plain}
              rows={3}
              maxLength={4000}
              value={form.rows}
              data-tp-rows=""
              onChange={(e) => update({ ...form, rows: e.target.value })}
            />
          </label>
          <div className={css.grid}>
            <label>
              {c.target}
              <select
                data-tp-target=""
                value={form.target}
                onChange={(e) => update({ ...form, target: e.target.value })}
              >
                <option value="">—</option>
                {[...new Set(form.rows.trim().split(/\s+/u).filter(alias))].slice(0, 60).map((x) => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {c.rounds}
              <select
                data-tp-repeats=""
                value={form.rounds}
                onChange={(e) => update({ ...form, rounds: e.target.value })}
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            {([...sides, "evidence", "settings"] as const).map((k) => (
              <label key={k}>
                {c[k]}
                <input
                  {...plain}
                  data-tp-field={k}
                  value={form[k]}
                  maxLength={32}
                  onChange={(e) => update({ ...form, [k]: e.target.value, reorderable: false })}
                />
              </label>
            ))}
          </div>
          <small>{c.omit}</small>
          <label className={css.check}>
            <input
              data-tp-confirm=""
              type="checkbox"
              checked={form.reorderable}
              onChange={(e) => update({ ...form, reorderable: e.target.checked })}
            />
            {c.allow}
          </label>
          {typeof problem !== "string" && <Preview c={c} plan={problem} />}
          {typeof state === "string" && !!form.rows && <small role="status">{why.form[state]}</small>}
          <button
            type="button"
            className="cc-primary"
            data-tp-lock=""
            disabled={typeof state === "string"}
            onClick={() => open(form)}
          >
            {c.freeze}
          </button>
        </>
      )}
      {plan && (
        <>
          <h4 tabIndex={-1} ref={start} data-tp-locked="">
            {c.execution} · {c.plan} {plan.slots.length}
          </h4>
          <details>
            <summary>{c.freeze}</summary>
            <div className={css.grid}>
              {([...sides, "evidence", "settings"] as const).map((k) => (
                <span key={k}>
                  {c[k]} · <bdi>{form[k]}</bdi>
                </span>
              ))}
            </div>
            <Preview c={c} plan={plan} />
          </details>
          <Add c={c} plan={plan} text={text} append={edit} />
          <details data-tp-blank="">
            <summary>{c.template}</summary>
            <div className={css.stack}>
              <label>
                {c.template}
                <textarea
                  {...plain}
                  data-tp-template=""
                  ref={blank}
                  dir="ltr"
                  rows={5}
                  readOnly
                  value={template(plan)}
                />
              </label>
              <button
                type="button"
                className="cc-link"
                onClick={() => {
                  blank.current?.focus();
                  blank.current?.select();
                }}
              >
                {c.select}
              </button>
            </div>
          </details>
          <Key c={c} />
          <small>{c.guide}</small>
          <label>
            {c.paste}
            <textarea
              {...plain}
              data-tp-data=""
              ref={records}
              dir="ltr"
              rows={5}
              value={text}
              onChange={(e) => edit(e.target.value)}
              aria-invalid={text.length > maxLength}
            />
          </label>
          {text.length > maxLength && <small role="alert">{why.errors.tooLong}</small>}
          <div className={css.row}>
            <button
              type="button"
              className="cc-primary"
              data-tp-analyze=""
              onClick={() => {
                const next = inspect(seed, plan, text);
                record(next);
                onResult(next.errors.length ? undefined : next.digest);
              }}
            >
              {c.analyze}
            </button>
            <button type="button" className="cc-link" data-tp-reset="" ref={clear} onClick={() => ask(true)}>
              {c.reset}
            </button>
          </div>
          {reset && (
            <div className={css.note}>
              <span>{c.resetHint}</span>
              <div className={css.row}>
                <button
                  type="button"
                  ref={cancel}
                  className="cc-button"
                  data-tp-cancel=""
                  onClick={() => {
                    ask(false);
                    clear.current?.focus();
                  }}
                >
                  {c.cancel}
                </button>
                <button
                  type="button"
                  className="cc-link"
                  data-tp-erase=""
                  onClick={() => {
                    ask(false);
                    edit("");
                    update(blankForm());
                    pick("fixed");
                    freeze(undefined);
                  }}
                >
                  {c.reset}
                </button>
              </div>
            </div>
          )}
          {report && <TrialPairReport locale={locale} c={c} report={report} edit={focusLine} />}
        </>
      )}
    </section>
  );
}
export default function TrialPairDesk(props: Props) {
  const s = props.seed;
  return (
    <Work
      key={JSON.stringify([
        s.sample,
        s.issue,
        s.accepted,
        s.highRisk,
        s.pending,
        s.changedSource,
        s.unmatched,
        s.missingAnswers,
      ])}
      {...props}
    />
  );
}
