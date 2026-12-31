import { useEffect, useMemo, useRef, useState } from "react";
import type { TriageProps } from "./TriageLauncher";
import type { AgentTurn } from "./session-model";
import { bind, branchOf, linesOf, workspaceKey, type Binding } from "./triage-anchor";
import { materialize, persist, readNotes, storageName, type Note } from "./triage-notes";
import { triageText } from "./triage-text";
import { demoLines, ticketWords } from "./triage-intent";
import { TriageIssue } from "./TriageIssue";
import css from "./Triage.module.css";

function sample(locale: string): AgentTurn[] {
  const words = ticketWords(locale);
  const line = demoLines(locale, "main");
  return Array.from({ length: 7 }, (_, i) => ({
    id: "turn-" + (i + 1),
    prompt: line.find((l) => l.turn === i + 1)?.text ?? "…",
    response: i === 6 ? words.goal + " · " + words.three : "…",
    providerLabel: "",
    targetId: "demo",
    targetLabel: "",
    resolvedModel: "",
    resolvedBaseUrl: "",
    toolRuns: i === 6 ? [{ name: "tickets", input: {}, output: "" }] : [],
  }));
}
const available = (t: AgentTurn) => t.kind !== "check" && t.completion !== "pending" && !!t.id;
type Picked = { id: string; demo: boolean; saved?: Note; epoch: number };
export default function TriageDesk(props: TriageProps & { initial?: AgentTurn }) {
  const { locale, sessionId, scope, turns, initial } = props;
  const c = triageText(locale);
  const [cases, setCases] = useState<Picked[]>(initial ? [{ id: initial.id, demo: false, epoch: 0 }] : []);
  const [selected, choose] = useState(0);
  const [notes, update] = useState<Note[]>([]);
  const [warning, say] = useState("");
  const [working, setWorkspace] = useState("");
  const next = useRef(1);
  const sampleTurns = useMemo(() => sample(locale), [locale]);
  const [at, select] = useState("");
  const positions = turns.flatMap((t, i) => (available(t) ? [i] : []));
  const chosen = positions.find((i) => turns[i].id === at) ?? positions.at(-1);
  const active = cases[selected];
  const page = useRef<HTMLDivElement>(null);
  const pending = useRef(false);
  function change(entries: Picked[], index = 0) {
    pending.current = true;
    setCases(entries);
    choose(index);
    say("");
  }
  useEffect(() => {
    if (pending.current) {
      pending.current = false;
      page.current?.focus();
    }
  }, [cases, selected]);
  useEffect(() => {
    let live = true;
    function refresh() {
      try {
        update(readNotes(localStorage.getItem(storageName)));
      } catch {
        say(c.unavailable);
      }
    }
    refresh();
    if (scope)
      void workspaceKey(scope)
        .then((v) => {
          if (live) setWorkspace(v);
        })
        .catch(() => {
          if (live) say(c.unavailable);
        });
    else say(c.unavailable);
    function sync(e: StorageEvent) {
      if (e.key === storageName || e.key === null) refresh();
    }
    window.addEventListener("storage", sync);
    return () => {
      live = false;
      window.removeEventListener("storage", sync);
    };
  }, [scope, c.unavailable]);
  const visible = notes.filter((n) => n.workspace === working);
  async function remove(n: Note) {
    try {
      const result = await persist(n);
      if (result.status === "saved") {
        update(result.notes);
        say(c.removed);
      } else say(c.other);
    } catch {
      say(c.unavailable);
    }
  }
  async function restore(n: Note) {
    const index = n.turn - 1,
      source = n.demo ? sampleTurns : turns;
    try {
      const b = scope && (await bind(scope, n.demo ? "example" : (sessionId ?? ""), source, index, n.step));
      if (
        !b ||
        b.anchor !== n.anchor ||
        b.version !== n.version ||
        b.workspace !== n.workspace ||
        b.session !== n.session ||
        !available(source[index]) ||
        !materialize(n, b, n.demo ? demoLines(locale, "main") : linesOf(source, branchOf(source, index) ?? []))
      ) {
        say(c.stale);
        return;
      }
      change([{ id: source[index].id, demo: n.demo, saved: n, epoch: next.current++ }]);
    } catch {
      say(c.unavailable);
    }
  }
  function open(id: string, demo = false) {
    change([{ id, demo, epoch: next.current++ }]);
  }
  const others = positions.filter((i) => !cases.some((v) => v.id === turns[i].id));
  const second = others.find((i) => turns[i].id === at) ?? others.at(-1);
  return (
    <div className={css.stack} data-triage-desk="">
      <div ref={page} tabIndex={-1}>
        {active ? (
          <div className={css.bar}>
            <button type="button" className="cc-link" data-triage-list="" onClick={() => change([])}>
              ‹ {c.back}
            </button>
            {active.demo && <span className={css.tag}>{c.synthetic}</span>}
          </div>
        ) : (
          <>
            <h2>{c.start}</h2>
            <p>{c.subtitle}</p>
          </>
        )}
      </div>
      {warning && (
        <p className={css.warn} role="alert" data-triage-warning="">
          {warning}
        </p>
      )}
      {!active ? (
        <>
          {chosen !== undefined && (
            <div className={css.card}>
              <label>
                {c.choose}
                <select data-triage-start="" value={turns[chosen].id} onChange={(e) => select(e.target.value)}>
                  {positions.map((i) => (
                    <option key={i} value={turns[i].id}>
                      {c.turn} {i + 1} · {(turns[i].displayPrompt || turns[i].prompt).slice(0, 52)}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="cc-button"
                data-triage-pick=""
                onClick={() => open(turns[chosen].id)}
              >
                {c.open}
              </button>
            </div>
          )}
          <div className={css.bar}>
            <button type="button" className="cc-button" data-triage-demo="" onClick={() => open("turn-7", true)}>
              {c.demo}
            </button>
          </div>
          <h3>
            {c.history} · {visible.length}
          </h3>
          {visible.length === 0 && <p>{c.empty}</p>}
          {visible.map((n) => (
            <div key={n.id} className={css.card}>
              <strong>
                {n.study && c.study + " · "}
                {n.demo && c.demo + " · "}
                {c.turn} {n.turn} · {n.step ? c.step + " " + n.step : c.whole} · {c[n.symptom]}
              </strong>
              <span>
                {!n.demo && n.closed && n.symptom === "revision" && c.annotated + " · "}
                {n.closed
                  ? c.resolved + " · " + c[n.closed]
                  : c.next + " · " + n.next.map((k) => c[k]).join(" / ")}
              </span>
              <div className={css.bar}>
                <button type="button" data-triage-restore="" className="cc-button" onClick={() => void restore(n)}>
                  {c.open}
                </button>
                <button className="cc-link" data-triage-delete="" type="button" onClick={() => void remove(n)}>
                  {c.delete}
                </button>
              </div>
            </div>
          ))}
        </>
      ) : (
        <>
          {cases.length > 1 && (
            <div className={css.bar}>
              {cases.map((v, i) => (
                <button
                  type="button"
                  key={v.epoch}
                  aria-pressed={selected === i}
                  className="cc-button"
                  onClick={() => choose(i)}
                >
                  {c.problem} {i + 1} · {c.turn} {turns.findIndex((t) => t.id === v.id) + 1}
                </button>
              ))}
              <button
                type="button"
                className="cc-link"
                data-triage-unsplit=""
                onClick={() => change(cases.slice(0, 1))}
              >
                {c.undo}
              </button>
            </div>
          )}
          {cases.map((v, i) => {
            const source = v.demo ? sampleTurns : turns;
            const index = source.findIndex((t) => t.id === v.id);
            const indices = branchOf(source, index);
            return (
              <div key={v.epoch} hidden={selected !== i}>
                {index < 0 || !indices || !available(source[index]) ? (
                  <p role="alert">{c.stale}</p>
                ) : (
                  <BoundIssue
                    {...props}
                    turns={source}
                    sessionId={v.demo ? "example" : sessionId}
                    index={index}
                    visible={selected === i}
                    demo={v.demo}
                    saved={v.saved}
                    refresh={() => update(readNotes(localStorage.getItem(storageName)))}
                  />
                )}
              </div>
            );
          })}
          {!active.demo && cases.length === 1 && second !== undefined && (
            <details data-triage-split-menu="">
              <summary>{c.split}</summary>
              <p>{c.question}</p>
              <label>
                {c.choose}
                <select value={turns[second].id} onChange={(e) => select(e.target.value)}>
                  {others.map((i) => (
                    <option key={i} value={turns[i].id}>
                      {c.turn} {i + 1} · {(turns[i].displayPrompt || turns[i].prompt).slice(0, 52)}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="cc-button"
                data-triage-split=""
                onClick={() => change([...cases, { id: turns[second].id, demo: false, epoch: next.current++ }], 1)}
              >
                {c.split}
              </button>
            </details>
          )}
          <small className={css.foot}>{c.unsaved}</small>
        </>
      )}
    </div>
  );
}

function BoundIssue(p: TriageProps & { visible: boolean; index: number; demo: boolean; saved?: Note; refresh: () => void }) {
  const { index, turns, saved } = p;
  const [step, setStep] = useState(saved?.step ?? (turns[index].toolRuns.length ? 1 : 0));
  const [visited, visit] = useState([step]);
  const c = triageText(p.locale);
  const turn = turns[index];
  return (
    <div className={css.stack}>
      <div className={css.fields}>
        <label>
          {c.turn} {index + 1} · {c.step}
          <select
            data-triage-step=""
            value={step}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (!visited.includes(n)) visit([...visited, n]);
              setStep(n);
            }}
          >
            <option value={0}>{c.whole}</option>
            {turn.toolRuns.map((_, i) => (
              <option key={i} value={i + 1}>
                {c.step} {i + 1}
              </option>
            ))}
          </select>
        </label>
      </div>
      {visited.map((n) => (
        <div key={n} hidden={step !== n}>
          <StepReview {...p} step={n} active={p.visible && n === step} />
        </div>
      ))}
    </div>
  );
}

function StepReview(p: Parameters<typeof BoundIssue>[0] & { step: number; active: boolean }) {
  const { index, demo, turns, sessionId, scope, saved, refresh, step, active } = p;
  const [binding, confirm] = useState<Binding>();
  const [fail, stop] = useState(false);
  const c = triageText(p.locale);
  const first = useRef<Binding>();
  useEffect(() => {
    let valid = true;
    if (scope && sessionId)
      void bind(scope, sessionId, turns, index, step)
        .then((b) => {
          if (!valid) return;
          if (
            !b ||
            (first.current && first.current.version !== b.version) ||
            (saved && saved.step === step && b.version !== saved.version)
          ) {
            stop(true);
            return;
          }
          first.current = b;
          confirm(b);
        })
        .catch(() => {
          if (valid) stop(true);
        });
    return () => {
      valid = false;
    };
  }, [scope, sessionId, turns, index, step, saved]);
  return (
    <div className={css.stack}>
      {fail && (
        <div role="alert" className={css.warn}>
          {c.stale}
        </div>
      )}
      <TriageIssue
        {...p}
        step={step}
        binding={fail ? undefined : binding}
        stale={fail}
        active={active}
        saved={saved?.step === step ? saved : undefined}
        refresh={refresh}
        demo={demo}
      />
    </div>
  );
}
