import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { TriageProps } from "./TriageLauncher";
import { branchOf, linesOf, stepId, dependents, type Binding } from "./triage-anchor";
import { materialize, type Note } from "./triage-notes";
import { triageText } from "./triage-text";
import { demoLines } from "./triage-intent";
import type { TriageContext, IntentReview, CauseReview, Symptom } from "./triage-types";
import { TriageIntent } from "./TriageIntent";
import { TriageCause } from "./TriageCause";
import { TriageDraft } from "./TriageDraft";
import { TriageBookmarks } from "./TriageBookmarks";
import { deferredPanel } from "./continuation-panel";
import css from "./Triage.module.css";

type Props = TriageProps & {
  demo: boolean;
  stale: boolean;
  active: boolean;
  index: number;
  step: number;
  binding?: Binding;
  saved?: Note;
  refresh: () => void;
};
const { Panel: Study, prepare: prepareStudy } = deferredPanel(() => import("./ContinuationStudy"));
const pages = ["intent", "cause", "study", "draft", "history"] as const;
type Page = (typeof pages)[number];
const issues: Symptom[] = ["revision", "missing", "execution"];
export function TriageIssue(p: Props) {
  const { index, demo, locale, step, turns, binding, saved } = p;
  const c = triageText(locale);
  const current = turns[index];
  const [page, select] = useState<Page>(saved?.study ? "study" : "intent");
  const [studying, startStudy] = useState(!!saved?.study);
  const [stored, remember] = useState<Partial<Record<Symptom, Note>>>({});
  const [stamp, remount] = useState<Partial<Record<Symptom, string>>>({});
  const [branch, switchTo] = useState<TriageContext["branch"]>("main");
  const [symptom, ask] = useState<Symptom>(
    saved?.symptom ?? (!current.response ? "missing" : step && !demo ? "execution" : "revision"),
  );
  const [intent, review] = useState<IntentReview>({ accepted: [], uncertain: true, compression: "unknown" });
  const [evidence, check] = useState<CauseReview>({ result: "unknown", incomplete: true, missing: [] });
  const [merged, reload] = useState<Note>();
  const [visited, visit] = useState<Symptom[]>([symptom]);
  const lines = useMemo(
    () => (demo ? demoLines(locale, branch) : linesOf(turns, branchOf(turns, index) ?? [])),
    [demo, locale, branch, turns, index],
  );
  const context: TriageContext = {
    locale,
    turn: index + 1,
    step,
    branch: p.stale ? "unknown" : branch,
    demo,
    symptom,
  };
  const related = useMemo(() => dependents(turns, index, step), [turns, index, step]);
  const source = useRef<HTMLDivElement>(null);
  const [jump, locate] = useState<number>();
  const note = merged ?? saved;
  const restored = note ? materialize(note, note, lines) : undefined;
  function goto(origin: number | "query") {
    select(origin === "query" ? "cause" : "intent");
    locate(origin === "query" ? undefined : origin);
    destination.current = origin;
  }
  const destination = useRef<number | "query">();
  useLayoutEffect(() => {
    if (destination.current === undefined) return;
    source.current
      ?.querySelector<HTMLElement>(destination.current === "query" ? "[data-triage-query]" : "[data-triage-quote]")
      ?.focus();
    destination.current = undefined;
  }, [page, jump]);
  const quote = lines.find((l) => l.turn === jump);
  return (
    <div className={css.stack} ref={source} data-triage-issue="">
      <div className={css.fields}>
        <label>
          {c.problem}
          <select
            data-triage-symptom=""
            value={symptom}
            onChange={(e) => {
              const next = e.target.value as Symptom;
              ask(next);
              if (!visited.includes(next)) visit([...visited, next]);
            }}
          >
            {issues.map((k) => (
              <option key={k} value={k}>
                {c[k]}
              </option>
            ))}
          </select>
        </label>
        {demo && (
          <label>
            {c.branch}
            <select
              data-triage-branch=""
              value={branch}
              onChange={(e) => {
                switchTo(e.target.value as TriageContext["branch"]);
                locate(undefined);
              }}
            >
              {(["main", "alternate", "unknown"] as const).map((k) => (
                <option key={k} value={k}>
                  {c[k]}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {note && note.symptom === symptom && branch === "main" && (
        <div className={css.card} data-triage-resumed="">
          <strong>
            {c.next} · {note.next.map((k) => c[k]).join(" / ")}
          </strong>
          <small>{c.privacy}</small>
        </div>
      )}
      <details data-triage-origin="">
        <summary>
          {c.source} · {c.turn} {demo && branch === "alternate" ? 2 : index + 1}
        </summary>
        <div className={css.card}>
          {demo ? (
            lines.map((line) => (
              <p key={line.turn}>
                {c.turn} {line.turn} · {line.text}
              </p>
            ))
          ) : (
            <p dir="auto">{current.displayPrompt || current.prompt}</p>
          )}
          {(!demo || branch === "main") && <p dir="auto">{current.response || c.missing}</p>}
          {!demo && (
            <>
              <strong>
                {c.links} · {related.length}
              </strong>
              {related.length === 0 ? (
                <small>{c.none}</small>
              ) : (
                related.map((i) => (
                  <p key={i}>
                    {c.turn} {i + 1} · {turns[i].response}
                  </p>
                ))
              )}
            </>
          )}
        </div>
      </details>
      <div className={css.tabs} role="group" aria-label={c.title}>
        {pages.map((k) => (
          <button
            type="button"
            key={k}
            data-triage-page={k}
            onFocus={k === "study" ? prepareStudy : undefined}
            onPointerEnter={k === "study" ? prepareStudy : undefined}
            aria-pressed={k === page}
            onClick={() => {
              if (k === "study") startStudy(true);
              select(k);
              locate(undefined);
            }}
          >
            {c[k]}
          </button>
        ))}
      </div>
      <div hidden={page !== "intent"}>
        {quote && (
          <div className={css.card} tabIndex={-1} data-triage-quote="">
            {c.turn} {quote.turn} · {quote.text}
          </div>
        )}
        <TriageIntent
          key={merged?.edit ?? "initial"}
          {...context}
          lines={lines}
          onReview={review}
          restored={restored}
          restoredUncertain={note?.uncertain}
        />
      </div>
      <div hidden={page !== "cause"}>
        <TriageCause
          {...context}
          sessionId={p.sessionId ?? ""}
          turnId={current.id}
          operationId={stepId(current, step)}
          lines={lines}
          accepted={intent.accepted}
          compression={demo ? intent.compression : "unknown"}
          onReview={check}
        />
      </div>
      {studying && (
        <div hidden={page !== "study"}>
          <Study
            key={JSON.stringify([p.sessionId, current.id, step, context.branch, symptom, p.demo])}
            {...context}
            sessionId={p.sessionId ?? ""}
            turnId={current.id}
            active={page === "study" && p.active}
            lines={lines}
            intent={intent}
            evidence={evidence}
            canPropose={!!current.toolRuns[step - 1]}
            priorReply={current.response}
            priorProposal={current.toolRuns[step - 1]?.name}
            binding={binding}
            note={stored[symptom] ?? (saved?.symptom === symptom ? saved : undefined)}
            onSave={(n) => {
              remember((s) => ({ ...s, [n.symptom]: n }));
              remount((m) => ({ ...m, [n.symptom]: n.edit }));
              p.refresh();
            }}
            onSource={goto}
          />
        </div>
      )}
      <div hidden={page !== "draft"}>
        <TriageDraft
          {...context}
          originalInput={demo ? "" : p.originalInput}
          intent={intent}
          evidence={evidence}
          revision={(binding?.version ?? "temporary") + "-" + context.branch + (p.active ? "" : "-paused")}
          onSource={goto}
        />
      </div>
      <div hidden={page !== "history"}>
        {branch !== "main" && <p className={css.warn}>{c.unknown}</p>}
        {visited.map((k) => (
          <div key={k} hidden={k !== symptom}>
            <TriageBookmarks
              {...context}
              symptom={k}
              key={stamp[k] ?? k}
              saved={stored[k] ?? (saved?.symptom === k ? saved : undefined)}
              lines={lines}
              evidence={evidence}
              intent={intent}
              binding={branch === "main" ? binding : undefined}
              onSave={(fresh, apply) => {
                p.refresh();
                remember((s) => ({ ...s, [fresh.symptom]: fresh }));
                if (apply) reload(fresh);
              }}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
