import { useState, type ReactNode } from "react";
import type { TrialDigest } from "./locate-bridge";
import type { ReturnCopy } from "./return-check-copy";
import {
  addPlan,
  assessChance,
  chanceExists,
  dayMs,
  dayOf,
  differences,
  hasOutcome,
  keyOf,
  observe,
  outcomes,
  plans,
  risks,
  scopes,
  setVisit,
  states,
  taskKey,
  visits,
  type Chance,
  type Journal,
  type Observation,
  type Task,
  type Visit,
} from "./return-check-ledger";
import ui from "./ReturnCheckDesk.module.css";

type FormProps = {
  c: ReturnCopy;
  book: Journal;
  accept: (next: Journal, key: string) => void;
  fail: (error: string) => void;
};
function Numeric({
  title,
  raw,
  change,
  id,
}: {
  title: string;
  raw: string;
  change: (v: string) => void;
  id: string;
}) {
  return (
    <label>
      {title}
      <input
        autoComplete="off"
        spellCheck={false}
        data-rc-field={id}
        inputMode="numeric"
        maxLength={8}
        value={raw}
        onChange={(e) => change(e.target.value)}
      />
    </label>
  );
}
function Select<T extends keyof ReturnCopy>({
  c,
  id,
  title,
  items,
  value,
  change,
}: {
  c: ReturnCopy;
  id: string;
  title: string;
  items: readonly T[];
  value: T;
  change: (x: T) => void;
}) {
  return (
    <label>
      {title}
      <select data-rc-option={id} value={value} onChange={(e) => change(e.target.value as T)}>
        {items.map((k) => (
          <option value={k} key={k}>
            {c[k]}
          </option>
        ))}
      </select>
    </label>
  );
}
function Stats({ c, summary: s }: { c: ReturnCopy; summary: TrialDigest }) {
  return (
    <div className={ui.stats} data-rc-digest="">
      <span>
        {c.issue} · {c[s.issue]}
      </span>
      <span>
        {c.advice} · {c[s.verdict]}
      </span>
      {(["paired", "wins", "losses", "blocked", "pending"] as const).map((key) => (
        <span key={key}>
          {c[key]} <b data-rc-count={key}>{s[key]}</b>
        </span>
      ))}
    </div>
  );
}
function integer(value: string) {
  return /^(?:0|[1-9]\d{0,7})$/.test(value) ? Number(value) : NaN;
}
function optional(value: string) {
  return value === "" ? undefined : integer(value);
}
export function Prediction({
  c,
  book,
  accept,
  fail,
  result,
  target,
}: { result?: TrialDigest; target: string } & FormProps) {
  // Keep the currently selected opportunity in view. Suggest an unused number,
  // never roll today's work into another participant based on entry order.
  const active = book.chances.find((g) => target === keyOf(g) || target.startsWith(keyOf(g) + "."));
  const [person, setPerson] = useState(String(active?.person ?? 1));
  const [opportunity, setChance] = useState(String(active?.opportunity ?? 1));
  const [number, setTask] = useState(() => {
    const taken = new Set(active?.tasks.map((t) => t.number));
    let n = 1;
    while (taken.has(n)) n++;
    return String(n);
  });
  const [term, setTerm] = useState("7");
  const [budget, setBudget] = useState("");
  const [scope, setScope] = useState<Task["scope"]>("incident");
  const [planned, setPlan] = useState<Task["planned"]>("unknown");
  const [independent, setIndependent] = useState(false);
  const [hazard, setHazard] = useState(false);
  const [include, select] = useState(false);
  function freeze() {
    const a = { person: integer(person), opportunity: integer(opportunity) },
      n = integer(number);
    const id = taskKey(a, n);
    if (book.chances.some((g) => g.tasks.some((t) => taskKey(g, t.number) === id))) {
      fail(c.duplicate);
      return;
    }
    try {
      const today = dayOf();
      const next = addPlan(
        book,
        a,
        {
          number: n,
          start: today,
          term: integer(term),
          budget: optional(budget),
          scope,
          planned,
          independent,
          hazard,
          summary: include ? result : undefined,
        },
        today,
      );
      accept(next, id);
    } catch {
      fail(c.invalid);
    }
  }
  return (
    <div className={ui.stack}>
      {result ? (
        <div className={ui.band}>
          <strong>{c.digest}</strong>
          <Stats c={c} summary={result} />
          <label>
            <input
              type="checkbox"
              data-rc-use=""
              checked={include}
              onChange={(e) => select(e.target.checked)}
            />{" "}
            {c.keepDigest}
          </label>
        </div>
      ) : (
        <small data-rc-manual="">{c.noneYet}</small>
      )}
      <div className={ui.card}>
        <small>{c.slots}</small>
        <div className={ui.grid}>
          <Numeric title={c.person} id="person" raw={person} change={setPerson} />
          <Numeric title={c.opportunity} id="opportunity" raw={opportunity} change={setChance} />
          <Numeric title={c.number} id="task" raw={number} change={setTask} />
        </div>
        <div className={ui.grid}>
          <Select c={c} title={c.type} id="scope" items={scopes} value={scope} change={setScope} />
          <Select c={c} title={c.forecast} id="forecast" items={plans} value={planned} change={setPlan} />
          <Numeric title={c.term} id="term" raw={term} change={setTerm} />
          <Numeric title={c.budget} id="budget" raw={budget} change={setBudget} />
        </div>
        <label>
          <input
            type="checkbox"
            checked={independent}
            data-rc-independent=""
            onChange={(e) => setIndependent(e.target.checked)}
          />{" "}
          {c.independentHint}
        </label>
        <label>
          <input
            type="checkbox"
            checked={hazard}
            data-rc-barrier=""
            onChange={(e) => setHazard(e.target.checked)}
          />{" "}
          {c.prior}
        </label>
        <button type="button" className="cc-primary" data-rc-freeze="" onClick={freeze}>
          {c.freeze}
        </button>
      </div>
    </div>
  );
}
function stamp(day: number) {
  const date = new Date(day * dayMs).toISOString().slice(0, 10);
  return <time dateTime={date}>{date}</time>;
}
export function Actual({
  c,
  book,
  accept,
  fail,
  chance,
  t,
  evidence,
}: { chance: Chance; t: Task; evidence?: ReactNode } & FormProps) {
  const v = t.actual;
  const [use, setUse] = useState<Observation["use"] | "">(v?.use ?? "");
  const [environment, setEnvironment] = useState<Observation["environment"]>(v?.environment ?? "unknown");
  const [harm, setHarm] = useState<Observation["harm"]>(v?.harm ?? "unknown");
  const [seconds, setSeconds] = useState(v?.seconds === undefined ? "" : String(v.seconds));
  const info = differences(t);
  const summary = assessChance(chance);
  function record() {
    if (!use) return;
    const actual: Omit<Observation, "day"> = hasOutcome(use)
      ? { use, environment, harm, seconds: optional(seconds) }
      : { use, environment: "unknown", harm: "unknown" };
    try {
      accept(observe(book, { ...chance, number: t.number }, actual), taskKey(chance, t.number));
    } catch {
      fail(c.invalid);
    }
  }
  return (
    <>
      <div className={ui.band} data-rc-frozen="">
        <div className={ui.row}>
          <strong>
            {c.forecast} · {c[t.planned]}
          </strong>
          <span>
            {c[t.scope]} · {t.independent ? c.independent : c.related}
          </span>
        </div>
        <div className={ui.stats}>
          <span>
            {c.start} {stamp(t.start)}
          </span>
          <span>
            {c.dueDate} {stamp(info.due)}
          </span>
          <span>
            {c.budget} {t.budget ?? "—"}
          </span>
        </div>
        {!!t.hazard && <strong>{c.prior}</strong>}
        {t.summary ? <Stats c={c} summary={t.summary} /> : <small>{c.unpaired}</small>}
      </div>
      {evidence}
      <div className={ui.card}>
        {v && (
          <div className={ui.stack} data-rc-outcome={v.use}>
            <strong>
              {stamp(v.day)} · {c[v.use]} · {c.difference} · {c[info.change]}
            </strong>
            {info.early && <small>{c.early}</small>}
            {info.complete && (
              <div className={ui.stats}>
                <span>
                  {c.environment} · {c[v.environment]}
                </span>
                <span>
                  {c.harm} · {c[v.harm]}
                </span>
                <span>
                  {c.seconds} {v.seconds ?? "—"}
                </span>
                {info.over === undefined ? (
                  <span>{c.unknownCost}</span>
                ) : (
                  <span>
                    {c.over} · {info.over ? c.yes : c.no}
                  </span>
                )}
              </div>
            )}
          </div>
        )}
        <div className={ui.grid}>
          <label>
            {c.observed}
            <select
              data-rc-option="use"
              value={use}
              onChange={(e) => {
                setUse(e.target.value as Observation["use"] | "");
                setEnvironment("unknown");
                setHarm("unknown");
                setSeconds("");
              }}
            >
              <option value="">{c.choose}</option>
              {outcomes.map((k) => (
                <option value={k} key={k}>
                  {c[k]}
                </option>
              ))}
            </select>
          </label>
          {use && hasOutcome(use) && (
            <>
              <Select
                c={c}
                title={c.environment}
                id="environment"
                items={states}
                value={environment}
                change={setEnvironment}
              />
              <Select c={c} title={c.harm} id="harm" items={risks} value={harm} change={setHarm} />
              <Numeric title={c.seconds} id="seconds" raw={seconds} change={setSeconds} />
            </>
          )}
        </div>
        <button className="cc-primary" type="button" data-rc-apply="" disabled={!use} onClick={record}>
          {c.apply}
        </button>
      </div>
      <div className={ui.band} data-rc-signal={summary.signal}>
        <strong>
          {c.group} · {c[summary.signal]}
        </strong>
        <div className={ui.stats}>
          {(
            ["independent", "related", "paired", "comparable", "missing", "over", "unknownCost"] as const
          ).map((k) => (
            <span key={k}>
              {c[k]} <b>{summary[k]}</b>
            </span>
          ))}
          <span>
            {c.match}{" "}
            <b>
              {summary.matched} / {summary.comparable}
            </b>
          </span>
          <span>
            {c.blocked} <b>{summary.barriers}</b>
          </span>
          <span>
            {c.rollback} <b>{summary.rollbacks}</b>
          </span>
        </div>
        <small>
          {c.type} · {summary.categories.map((k) => c[k]).join(" / ") || "—"}
        </small>
        {summary.conflict && <small>{c.conflict}</small>}
      </div>
    </>
  );
}
export function ReturnVisit({ c, book, accept, fail, chance }: { chance: Chance } & FormProps) {
  const [kind, choose] = useState<Visit["kind"] | "">(chance.visit?.kind ?? "");
  const [confirmed, attest] = useState(chance.visit?.confirmed ?? false);
  function submit() {
    if (!kind) return;
    try {
      accept(setVisit(book, chance, { kind, confirmed }), keyOf(chance));
    } catch {
      fail(c.invalid);
    }
  }
  return (
    <div className={ui.card}>
      <label>
        {c.returnKind}
        <select
          data-rc-option="visit"
          value={kind}
          onChange={(e) => {
            choose(e.target.value as Visit["kind"] | "");
            attest(false);
          }}
        >
          <option value="">{c.choose}</option>
          {visits.map((k) => (
            <option key={k} value={k}>
              {c[k]}
            </option>
          ))}
        </select>
      </label>
      {!book.sample && kind && chanceExists(kind) && (
        <label>
          <input
            type="checkbox"
            data-rc-confirm=""
            checked={confirmed}
            onChange={(e) => attest(e.target.checked)}
          />{" "}
          {c.attest}
        </label>
      )}
      <button className="cc-primary" type="button" data-rc-visit="" disabled={!kind} onClick={submit}>
        {c.recordVisit}
      </button>
    </div>
  );
}
