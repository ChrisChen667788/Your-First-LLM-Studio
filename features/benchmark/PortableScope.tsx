import { useMemo, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { scopeText } from "./portable-scope-text";
import { repairText } from "./portable-repair-text";
import { repairKinds, type RepairKind } from "./portable-repair";
import {
  freezeScope,
  makeBudget,
  readScope,
  scopeReview,
  scopedBatches,
  outstanding,
  reviewReturn,
  type Scope,
  type ScopeReturn,
  type ReturnIssue,
} from "./portable-scope";
import type { ScoredReply } from "./portable-review";
import type { PortableSide, PortablePlan, PortableStage } from "./portable-types";
import { saveLocal } from "./PortableQueue";
import { PortableDecision } from "./PortableDecision";
import { PortableIntake } from "./PortableIntake";
import { PortableTiming } from "./PortableTiming";
import { useFocusAfterAction } from "./useFocusAfterAction";
import css from "./PortableReview.module.css";

type Props = {
  plan: PortablePlan;
  rows: ScoredReply[];
  active?: Scope;
  lock: (s?: Scope) => void;
  accept: (side: PortableSide, stage: PortableStage) => boolean;
  visible: boolean;
  epoch: number;
};
const numbered = (lines: number[]) => lines.map((n) => "#" + n).join(" · ") || "—";
const action = "analysis-action";
async function read(file: File, max: number) {
  if (file.size > max) throw Error("size");
  return new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
}
function ReturnFile({ plan, rows, active, accept }: Pick<Props, "plan" | "rows" | "accept"> & { active: Scope }) {
  const c = scopeText(useInterfaceText());
  const [checked, confirm] = useState(false),
    [busy, wait] = useState(false),
    [done, finish] = useState(false);
  const [preview, show] = useState<ScopeReturn>();
  const picker = useRef<HTMLInputElement>(null),
    target = useRef<HTMLDivElement>(null);
  const focus = useFocusAfterAction(target);
  async function open(file: File) {
    wait(true);
    confirm(false);
    finish(false);
    show(undefined);
    try {
      show(reviewReturn(plan, active, rows, await read(file, 262144)));
    } catch {
      show({ issue: file.size > 262144 ? "size" : "file", line: 1 });
    } finally {
      wait(false);
      focus();
    }
  }
  const pending = outstanding(plan, active, rows);
  const side = pending.A.length ? "A" : "B";
  const task = plan.tasks.find((t) => pending[side].includes(t.line));
  return (
    <div className={css.card} data-scope-inbox="">
      {task ? (
        <details>
          <summary>{c.example}</summary>
          <p>{c.exampleNote}</p>
          <pre dir="auto">
            {JSON.stringify({
              scope: active.scope,
              side,
              custom_id: task.id,
              prompt: task.prompt,
              reply: { output: "…", status: "complete", studio: { round: active.round } },
            })}
          </pre>
        </details>
      ) : (
        <p role="status">{c.complete}</p>
      )}
      <input
        type="file"
        hidden
        ref={picker}
        data-scope-return=""
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (f) void open(f);
        }}
      />
      <button
        type="button"
        disabled={busy || !task}
        aria-busy={busy}
        className={action}
        onClick={() => picker.current?.click()}
        data-scope-choose=""
      >
        {preview ? c.retry : c.receive}
      </button>
      <div tabIndex={-1} ref={target} data-scope-feedback="">
        {done && (
          <p role="status" data-scope-done="">
            {c.accepted}
          </p>
        )}
        {preview &&
          ("issue" in preview ? (
            <div>
              <p role="alert" data-scope-error={preview.issue}>
                L{preview.line} · {c.issues[preview.issue]}
              </p>
              {preview.diff && (
                <details>
                  <summary>{c.details}</summary>
                  <pre dir="auto">{preview.diff.expected}</pre>
                  <hr />
                  <pre dir="auto">{preview.diff.actual}</pre>
                </details>
              )}
            </div>
          ) : (
            <>
              <p>
                {preview.side} · {numbered(preview.lines)}
              </p>
              {!!preview.manual.length && (
                <label className={css.confirm}>
                  <input
                    type="checkbox"
                    data-scope-manual=""
                    checked={checked}
                    onChange={(e) => confirm(e.currentTarget.checked)}
                  />
                  <span>
                    {preview.manual.map((n) => "L" + n).join(" · ")} · {c.manual}
                  </span>
                </label>
              )}
              <button
                type="button"
                className={action}
                data-scope-accept=""
                disabled={!!preview.manual.length && !checked}
                onClick={() => {
                  if (!accept(preview.side, preview.stage)) show({ issue: "size", line: 1 });
                  else {
                    finish(true);
                    show(undefined);
                  }
                  focus();
                }}
              >
                {c.accept}
              </button>
            </>
          ))}
      </div>
    </div>
  );
}

export function PortableScope({ plan, rows, active, lock, accept, visible, epoch }: Props) {
  const t = useInterfaceText(),
    c = scopeText(t),
    fix = repairText(t);
  const [kinds, setKinds] = useState<RepairKind[]>([]);
  const [manual, pick] = useState<number[]>(),
    [side, choose] = useState<"A" | "B" | "both">("both");
  const [cap, setCap] = useState(4),
    [limit, setLimit] = useState(plan.tasks.length * 2);
  const [view, setView] = useState<Scope>(),
    [busy, wait] = useState(false),
    [error, fail] = useState<ReturnIssue>();
  const [status, notify] = useState(false),
    [allow, consent] = useState(false),
    [expanded, expand] = useState(false);
  const [inbox, resetInbox] = useState(0);
  const chooser = useRef<HTMLInputElement>(null),
    header = useRef<HTMLElement>(null),
    notice = useRef<HTMLDivElement>(null),
    serial = useRef(0);
  const focus = useFocusAfterAction(notice),
    back = useFocusAfterAction(header);
  const frozen = active ?? view;
  const steps = frozen?.kinds ?? kinds;
  const result = useMemo(() => scopeReview(plan, rows, steps), [plan, rows, steps]);
  const needed = result.tasks.filter((t) => t.needed).map((t) => t.line);
  const selected = frozen ? [...new Set([...frozen.A, ...frozen.B])] : (manual ?? needed);
  const budget = frozen ?? makeBudget(plan, selected, side);
  const pending = active ? outstanding(plan, active, rows) : budget;
  const skipped = plan.tasks.filter((t) => !selected.includes(t.line));
  const parts = scopedBatches(plan, budget, cap);
  const remaining = active ? scopedBatches(plan, pending, cap) : parts;
  const excess = budget.total - (frozen?.limit ?? limit);
  const handoff = !!active && visible && expanded;
  if (!handoff && allow) consent(false);
  function clear() {
    serial.current++;
    setView(undefined);
    notify(false);
    fail(undefined);
    consent(false);
    wait(false);
  }
  function restore() {
    clear();
    pick(undefined);
    choose("both");
    setKinds([]);
    setLimit(plan.tasks.length * 2);
    setCap(4);
    lock(undefined);
    back();
  }
  async function prepare(file?: File) {
    clear();
    const turn = serial.current;
    wait(true);
    try {
      const scoped = file
        ? await readScope(plan, await read(file, 4096))
        : await freezeScope(plan, rows, budget, limit, kinds);
      if (turn !== serial.current) return;
      if (file) setView(scoped);
      else lock(scoped);
    } catch {
      if (turn === serial.current) fail(file ? "scope" : "round");
    } finally {
      if (turn === serial.current) {
        wait(false);
        focus();
      }
    }
  }
  function save(data: string, name: string) {
    if (!handoff || !allow) return;
    try {
      saveLocal(data, name);
      notify(true);
      fail(undefined);
    } catch {
      fail("file");
      notify(false);
    }
  }
  const label = (s: typeof result.original) => (s.checked ? s.passed + " / " + s.checked : "—");
  const savedSide = budget.A.length && budget.B.length ? "both" : budget.A.length ? "A" : "B";
  const showSide = frozen ? savedSide : side;
  const ready = !busy && budget.total > 0 && excess <= 0;
  return (
    <details
      className={css.panel}
      data-scope=""
      onToggle={(e) => {
        if (e.target !== e.currentTarget) return;
        expand(e.currentTarget.open);
        if (!e.currentTarget.open) {
          clear();
          resetInbox((x) => x + 1);
        }
      }}
    >
      <summary ref={header}>
        {c.title} · {active ? `${c.pending} ${pending.total} / ${budget.total}` : `${budget.total} ${c.cost}`}
      </summary>
      {visible && expanded && <PortableDecision key={epoch} plan={plan} rows={rows} selected={selected} manual={manual} side={showSide} limit={limit} locked={!!frozen || busy} onApply={pick} />}
      <p>{c.intro}</p>
      <div className={css.scores}>
        <div className={css.tile}>
          {c.raw}
          <strong data-scope-raw="">{label(result.original)}</strong>
        </div>
        <div className={css.tile}>
          {c.after}
          <strong data-scope-after="">{label(result.possible)}</strong>
        </div>
        <div className={css.tile}>
          {c.official}
          <strong data-scope-official="">{result.tasks.filter((t) => t.unresolved).length}</strong>
        </div>
        <div className={css.tile}>
          {c.pending}
          <strong data-scope-left="">{pending.total}</strong>
        </div>
      </div>
      <fieldset className="min-w-0" disabled={!!frozen || busy}>
        <legend className="pt-3 font-medium">{c.delivery}</legend>
        <div className={css.actions}>
          {repairKinds.map((k) => (
            <label key={k} className={css.confirm}>
              <input
                type="checkbox"
                data-scope-kind={k}
                checked={steps.includes(k)}
                onChange={(e) => {
                  setKinds(e.currentTarget.checked ? [...kinds, k] : kinds.filter((x) => x !== k));
                  fail(undefined);
                }}
              />
              {fix.kinds[k]}
            </label>
          ))}
        </div>
        {!frozen && (
          <div className={css.actions}>
            <button type="button" className={action} data-scope-suggest="" onClick={() => pick(undefined)}>
              {c.suggest}
            </button>
            <button type="button" className={action} data-scope-reset="" onClick={restore}>
              {c.reset}
            </button>
          </div>
        )}
        {result.tasks.map((task) => (
          <div key={task.line} className={css.scopeLine} data-scope-row={task.line}>
            <label className={css.confirm}>
              <input
                type="checkbox"
                data-scope-pick={task.line}
                checked={selected.includes(task.line)}
                onChange={(e) =>
                  pick(e.currentTarget.checked ? [...selected, task.line] : selected.filter((n) => n !== task.line))
                }
              />
              <strong>
                #{task.line}
                {task.critical ? " · " + c.required : ""}
              </strong>
            </label>
            {task.sides.map((s, i) => (
              <span key={i} data-scope-outcome={s}>
                {i === 0 ? "A" : "B"} · {c.status[s]}
              </span>
            ))}
            {["drift", "history"].includes(task.reason) && <span className={css.note}>{c.check}</span>}
          </div>
        ))}
        <div className={css.scopeControls}>
          <label>
            {c.sides}
            <select data-scope-side="" value={showSide} onChange={(e) => choose(e.target.value as typeof side)}>
              <option value="both">{c.both}</option>
              <option>A</option>
              <option>B</option>
            </select>
          </label>
          <label>
            {c.limit}
            <select
              data-scope-limit=""
              value={frozen?.limit ?? limit}
              onChange={(e) => setLimit(Number(e.target.value))}
            >
              {Array.from({ length: plan.tasks.length * 2 }, (_, i) => (
                <option key={i}>{i + 1}</option>
              ))}
            </select>
          </label>
          <label>
            {c.cap}
            <select data-scope-cap="" value={cap} onChange={(e) => setCap(Number(e.target.value))}>
              {[1, 2, 4, 6, 12].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        </div>
      </fieldset>
      <div aria-live="polite" aria-atomic="true" className={css.card}>
        <strong data-scope-budget="">
          A × {budget.A.length} + B × {budget.B.length} = {budget.total} {c.cost} ·{" "}
          {parts.reduce((n, b) => n + b.bytes, 0)} B
        </strong>
        {showSide !== "both" && <p className={css.note}>{c.single}</p>}
        <p data-scope-skipped="">
          {c.skip} ·{" "}
          {skipped.map((task) => "#" + task.line + (task.draft.critical ? " (" + c.required + ")" : "")).join(" · ") ||
            "—"}
        </p>
        {excess > 0 && (
          <p role="alert" data-scope-over="">
            {c.over} · {excess}
          </p>
        )}
        {!budget.total && <p>{c.none}</p>}
        {active && (
          <p data-scope-remaining="">
            {c.pending} · A × {pending.A.length} + B × {pending.B.length} ·{" "}
            {remaining.reduce((sum, part) => sum + part.bytes, 0)} B
          </p>
        )}
        {remaining.map((part) => (
          <div key={`${part.side}-${part.lines.join("-")}`}>
            {part.side} · {numbered(part.lines)} · {part.bytes} B
          </div>
        ))}
      </div>
      <div tabIndex={-1} ref={notice} data-scope-notice="">
        {error && <p role="alert">{c.issues[error]}</p>}
        {view && <p role="status">{c.preview}</p>}
        {active && (
          <p role="status">
            {c.active} · {active.issued}
          </p>
        )}
      </div>
      {!active ? (
        <div className={css.actions}>
          <button
            type="button"
            data-scope-lock=""
            className={action}
            disabled={!ready}
            onClick={() => {
              if (view) {
                lock(view);
                clear();
                focus();
              } else void prepare();
            }}
          >
            {c.lock}
          </button>
          {view ? (
            <button
              type="button"
              className={action}
              data-scope-cancel=""
              onClick={() => {
                clear();
                back();
              }}
            >
              {c.cancel}
            </button>
          ) : (
            <>
              <input
                hidden
                type="file"
                data-scope-file=""
                ref={chooser}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void prepare(f);
                }}
              />
              <button
                type="button"
                disabled={busy}
                className={action}
                onClick={() => chooser.current?.click()}
                data-scope-load=""
              >
                {c.load}
              </button>
            </>
          )}
        </div>
      ) : (
        <>
          <label className={css.confirm}>
            <input
              type="checkbox"
              checked={allow}
              data-scope-allow=""
              onChange={(e) => {
                consent(e.currentTarget.checked);
                notify(false);
              }}
            />
            {c.allow}
          </label>
          <div className={css.actions}>
            <button
              type="button"
              className={action}
              disabled={!allow}
              data-scope-save=""
              onClick={() => save(JSON.stringify(active), "retest-scope.json")}
            >
              {c.save}
            </button>
            {remaining.map((part, i) => (
              <button
                className={action}
                key={`${part.side}-${part.lines.join("-")}`}
                data-scope-task={i + 1}
                type="button"
                disabled={!allow}
                onClick={() => save(part.data, "tasks-" + part.side + "-" + part.lines.join("-") + ".jsonl")}
              >
                {c.file} · {part.side} · {numbered(part.lines)}
              </button>
            ))}
          </div>
          {status && <p role="status">{c.saved}</p>}
          {handoff && (
            <PortableIntake key={active.scope + ":" + epoch} plan={plan} rows={rows} active={active} accept={accept} />
          )}
          {handoff && <ReturnFile key={inbox} plan={plan} rows={rows} active={active} accept={accept} />}
          <button className={action} data-scope-end="" type="button" onClick={restore}>
            {c.unlock}
          </button>
        </>
      )}
      <PortableTiming key={epoch} plan={plan} budget={budget} />
    </details>
  );
}
