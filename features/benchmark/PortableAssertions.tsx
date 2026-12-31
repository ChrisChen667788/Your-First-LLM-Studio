"use client";
import { useMemo, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { assertionText } from "./portable-assertions-text";
import {
  AssertionError,
  assertionBytes,
  assertionCounts,
  assertionMatch,
  assertionPreview,
  assertionDenominators,
  assertionRuleDiff,
  localAssertion,
  type AssertionFilter,
  pfStates,
  readAssertions,
  type AssertionColumns,
  type AssertionReport,
} from "./portable-assertions";
import { prepareIntake, type IntakeProps } from "./portable-intake";
import { outstanding, type ReturnIssue } from "./portable-scope";
import { scopeText } from "./portable-scope-text";
import { useFocusAfterAction } from "./useFocusAfterAction";
import type { PortableSide } from "./portable-types";
import { useInitialMaterial } from "./useInitialMaterial";
import css from "./PortableReview.module.css";

const action = "analysis-action";
const pageSize = 8;
const numbers = (lines: number[]) => lines.map((n) => "L" + n).join(" · ") || "—";

function CompareAssertions({ plan, active, rows, accept, data }: IntakeProps & { data: AssertionReport }) {
  const t = useInterfaceText(),
    c = assertionText(t);
  const [columns, setColumns] = useState<AssertionColumns>({});
  const [confirmed, confirm] = useState(false);
  const [page, paginate] = useState(0);
  const [links, map] = useState<Record<number, number>>({});
  const [held, hold] = useState(new Set<number>()),
    [filter, setFilter] = useState<AssertionFilter>("all");
  const [skip, updateSkip] = useState(new Set<number>());
  const [preview, show] = useState<{ source: number; rows: typeof rows } | null>(null);
  const [manual, agree] = useState(false);
  const [status, setStatus] = useState<ReturnIssue | "done">();
  const [inspect, view] = useState(false);
  const target = useRef<HTMLDivElement>(null),
    feedback = useRef<HTMLDivElement>(null),
    check = useRef<HTMLInputElement>(null),
    assign = useRef<HTMLButtonElement>(null);
  const focus = useFocusAfterAction(target),
    notify = useFocusAfterAction(feedback),
    review = useFocusAfterAction(check),
    back = useFocusAfterAction(assign);
  const pending = outstanding(plan, active, rows);
  const same = columns.A !== undefined && columns.A === columns.B;
  const stats = useMemo(
    () => (confirmed && !same ? assertionCounts(data, columns, skip) : undefined),
    [data, columns, confirmed, same, skip],
  );
  function resetPreview() {
    show(null);
    agree(false);
    setStatus(undefined);
  }
  function changeColumn(side: PortableSide, value: string) {
    resetPreview();
    confirm(false);
    map({});
    updateSkip(new Set());
    hold(new Set());
    setFilter("all");
    paginate(0);
    setColumns({ ...columns, [side]: value === "" ? undefined : Number(value) });
  }
  function next(n: number) {
    resetPreview();
    paginate(n);
    focus();
  }
  const matched = useMemo(() => {
    if (!confirmed || same) return [];
    return data.rows
      .filter((row) => row.column === columns.A || row.column === columns.B)
      .map((row) => {
        const side: PortableSide = columns.A === row.column ? "A" : "B";
        const n = row.source,
          tasks = assertionMatch(plan, active[side], row);
        const line =
          links[n] ?? ((row.prompt !== undefined || row.id !== undefined) && tasks.length === 1 ? tasks[0].line : 0);
        const trial = assertionPreview(plan, active[side], row, side, line);
        return { row, side, tasks, line, trial };
      });
  }, [confirmed, same, data, columns, plan, active, links]);
  const selected = matched.map((item) => ({
    ...item,
    local: localAssertion(item.row, item.trial, held.has(item.row.source), skip.has(item.row.source)),
  }));
  const denominator = assertionDenominators(data, columns, selected);
  const visible = selected.filter((item) => filter === "all" || item.local.category === filter);
  const pages = Math.ceil(visible.length / pageSize);
  const current = Math.min(page, Math.max(0, pages - 1));
  return (
    <>
      <p>
        {data.bytes} B · {data.rows.length} {t("条记录", "rows", "筆紀錄", "행", "件")}
      </p>
      {!!data.unknown.length && (
        <details>
          <summary data-pf-unknown="">{c.unknown}</summary>
          <p>{c.fields}</p>
          <code dir="auto">{data.unknown.join(" · ")}</code>
        </details>
      )}
      <div className={css.scores}>
        {(["A", "B"] as const).map((side) => (
          <label key={side}>
            {side} · {c.column}
            <select
              data-pf-column={side}
              value={columns[side] ?? ""}
              onChange={(e) => changeColumn(side, e.target.value)}
              aria-invalid={same}
            >
              <option value="">{c.none}</option>
              {data.columns.map((n) => (
                <option key={n} value={n}>
                  promptIdx {n}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      {same && (
        <p role="alert" data-pf-same="">
          {c.same}
        </p>
      )}
      <div className={css.actions}>
        <button
          type="button"
          className={action}
          data-pf-confirm=""
          ref={assign}
          disabled={same || (columns.A === undefined && columns.B === undefined)}
          onClick={() => {
            resetPreview();
            confirm(true);
            focus();
          }}
        >
          {c.confirm}
        </button>
        <button type="button" className={action} aria-pressed={inspect} onClick={() => view(!inspect)}>
          {c.inspect}
        </button>
      </div>
      {inspect && (
        <div className={css.note}>
          {data.columns.map((n) => {
            const first = data.rows.find((r) => r.column === n);
            return (
              <p key={n}>
                promptIdx {n} · <bdi>{first?.columnLabel || "—"}</bdi> ·{" "}
                <bdi>{first?.answer?.slice(0, 100) || "—"}</bdi>
              </p>
            );
          })}
        </div>
      )}
      <div tabIndex={-1} ref={feedback}>
        {status === "done" && (
          <p role="status" data-pf-done="">
            {c.done}
          </p>
        )}
        {status && status !== "done" && (
          <p role="alert" data-pf-issue={status}>
            {scopeText(t).issues[status]}
          </p>
        )}
      </div>
      {stats && (
        <>
          <div tabIndex={-1} ref={target} aria-live="polite">
            <p data-pf-total="">
              {c.total} · {selected.length} / {data.rows.length}
            </p>
            <div className={css.scores}>
              {pfStates.map((state) => (
                <div key={state} className={css.tile}>
                  {c.state[state]}
                  <strong data-pf-count={state}>{stats.counts[state]}</strong>
                </div>
              ))}
            </div>
            {!!stats.fix.length && (
              <p className={css.note} data-pf-fix="">
                {c.fix} · {numbers(stats.fix)}
              </p>
            )}
            <p data-pf-retry="">
              {c.retry} · {numbers(stats.retry)}
            </p>
          </div>
          <p>{c.advisory}</p>
          <div data-pf-denominator="" className={css.note}>
            {denominator.map((d) => (
              <div key={d.side}>
                <strong>
                  {d.side} · {c.denominator} {d.passed + d.failed} / {d.total}
                </strong>
                <div>
                  {c.personalCount} {d.localPassed + d.localFailed} / {d.total} · {c.state.pass} {d.localPassed} ·{" "}
                  {c.state.fail} {d.localFailed}
                </div>
                {!!d.missing.length && (
                  <p>
                    {c.lacks} · testIdx {d.missing.join(", ")}
                  </p>
                )}
                {!!d.repeat.length && (
                  <p>
                    {c.repeat} · testIdx {d.repeat.join(", ")}
                  </p>
                )}
              </div>
            ))}
          </div>
          <label>
            {c.filter}
            <select
              data-pf-filter=""
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value as AssertionFilter);
                paginate(0);
                resetPreview();
              }}
            >
              {(Object.keys(c.category) as AssertionFilter[]).map((key) => (
                <option key={key} value={key}>
                  {c.category[key]} ·{" "}
                  {key === "all" ? selected.length : selected.filter((s) => s.local.category === key).length}
                </option>
              ))}
            </select>
          </label>
          <p role="status">
            {c.category[filter]} · {visible.length}
          </p>
          {pages > 1 && (
            <div className={css.actions}>
              <button type="button" className={action} disabled={!current} onClick={() => next(current - 1)}>
                {c.prev}
              </button>
              <span>
                {current + 1} / {pages}
              </span>
              <button
                type="button"
                className={action}
                disabled={current + 1 >= pages}
                onClick={() => next(current + 1)}
              >
                {c.next}
              </button>
            </div>
          )}
          {visible
            .slice(current * pageSize, (current + 1) * pageSize)
            .map(({ row, side, tasks, line, trial, local }) => {
              const n = row.source;
              const paused = local.category === "held";
              const alternate =
                trial && !paused && !skip.has(n) ? assertionRuleDiff(plan, active[side], row, side, line) : undefined;
              const previewed = preview?.rows === rows && preview.source === n;
              const skipped = skip.has(n);
              const eligible = trial && !skipped && pending[side].includes(line);
              const getStage = () => trial && prepareIntake(plan, active, rows, side, [trial.entry]);
              return (
                <section key={n} data-pf-category={local.category} data-pf-row={n} className={css.card}>
                  <strong>
                    L{n} · {side} · testIdx {row.test} · promptIdx {row.column}
                  </strong>
                  <p>
                    {c.upstream} · {c.state[row.result]}
                    <br />
                    {c.checks} {row.checks.known} · {c.lacks} {row.checks.missing}
                  </p>
                  {inspect && (
                    <pre dir="auto">
                      {row.prompt}
                      {"\n"}
                      {row.answer}
                    </pre>
                  )}
                  <label className={css.confirm}>
                    <input
                      type="checkbox"
                      data-pf-skip={n}
                      checked={skipped}
                      onChange={() => {
                        resetPreview();
                        const changed = new Set(skip);
                        if (skipped) changed.delete(n);
                        else changed.add(n);
                        updateSkip(changed);
                        if (filter !== "all") focus();
                      }}
                    />
                    {c.skip} · L{n}
                  </label>
                  {!skipped && row.missingReference && (
                    <>
                      <button
                        className={action}
                        type="button"
                        data-pf-pause={n}
                        onClick={() => {
                          resetPreview();
                          const nextHeld = new Set(held);
                          if (paused) nextHeld.delete(n);
                          else nextHeld.add(n);
                          hold(nextHeld);
                          if (filter !== "all") focus();
                        }}
                      >
                        {paused ? c.resume : c.pause} · L{n}
                      </button>
                      {paused && (
                        <p role="status" data-pf-held={n}>
                          {c.heldReason}
                        </p>
                      )}
                    </>
                  )}
                  {!skipped && !paused && (
                    <>
                      {row.missingReference && <p>{c.fix}</p>}
                      {!row.answer ? (
                        <p>{c.stripped}</p>
                      ) : !tasks.length ? (
                        <p>{c.mismatch}</p>
                      ) : (
                        <>
                          {row.prompt === undefined && <p>{c.unverified}</p>}
                          <label>
                            {c.original} · L{n}
                            <select
                              data-pf-line={n}
                              value={line || ""}
                              onChange={(e) => {
                                resetPreview();
                                map({ ...links, [n]: Number(e.target.value) });
                              }}
                            >
                              <option value="">{c.select}</option>
                              {tasks.map((task) => (
                                <option key={task.line} value={task.line} disabled={!pending[side].includes(task.line)}>
                                  #{task.line}
                                </option>
                              ))}
                            </select>
                          </label>
                          {trial && (
                            <p data-pf-personal={n}>
                              {c.personal} · {c.state[trial.verdict]}
                            </p>
                          )}
                          {trial?.conflict && (
                            <p className={css.note} data-pf-conflict={n}>
                              {c.conflict}
                            </p>
                          )}
                          {trial && alternate && (
                            <details data-pf-rules={n}>
                              <summary>
                                {c.alternate} · L{n}
                              </summary>
                              <p>
                                {c.originalRule} · v{trial.version} · {trial.exact ? c.exact : c.allow} ·{" "}
                                {c.state[trial.verdict]}
                                {trial.conflict ? " · " + c.conflict : ""}
                              </p>
                              <p>
                                {c.alternate} · v{alternate.version} · {alternate.exact ? c.exact : c.allow} ·{" "}
                                {c.state[alternate.verdict]}
                                {alternate.conflict ? " · " + c.conflict : ""}
                              </p>
                              <p>{c.unchanged}</p>
                            </details>
                          )}
                          {eligible &&
                            (!previewed ? (
                              <button
                                type="button"
                                className={action}
                                data-pf-import={n}
                                onClick={() => {
                                  resetPreview();
                                  const result = getStage();
                                  if (!result || "issue" in result) {
                                    setStatus(result?.issue ?? "file");
                                    notify();
                                    return;
                                  }
                                  show({ source: n, rows });
                                  review();
                                }}
                              >
                                {c.preview} · {side} #{line}
                              </button>
                            ) : (
                              <>
                                <label className={css.confirm}>
                                  <input
                                    ref={check}
                                    type="checkbox"
                                    data-pf-manual=""
                                    checked={manual}
                                    onChange={(e) => agree(e.target.checked)}
                                  />
                                  {c.manual}
                                </label>
                                <div className={css.actions}>
                                  <button
                                    type="button"
                                    className={action}
                                    data-pf-accept=""
                                    disabled={!manual}
                                    onClick={() => {
                                      const result = getStage();
                                      resetPreview();
                                      if (!result || "issue" in result) setStatus(result?.issue ?? "file");
                                      else setStatus(accept(result.side, result.stage) ? "done" : "size");
                                      notify();
                                    }}
                                  >
                                    {c.accept}
                                  </button>
                                  <button
                                    type="button"
                                    className={action}
                                    onClick={() => {
                                      resetPreview();
                                      back();
                                    }}
                                  >
                                    {c.cancel}
                                  </button>
                                </div>
                              </>
                            ))}
                        </>
                      )}
                    </>
                  )}
                </section>
              );
            })}
        </>
      )}
    </>
  );
}

export function PortableAssertions(props: IntakeProps) {
  const c = assertionText(useInterfaceText());
  const [data, setData] = useState<AssertionReport & { revision: number }>(),
    [error, fail] = useState<AssertionError>(),
    [busy, wait] = useState(false);
  const panel = useRef<HTMLDetailsElement>(null);
  const serial = useRef(0),
    file = useRef<HTMLInputElement>(null),
    notice = useRef<HTMLDivElement>(null),
    choose = useRef<HTMLButtonElement>(null);
  const finish = useFocusAfterAction(notice),
    back = useFocusAfterAction(choose);
  function clear() {
    serial.current++;
    wait(false);
    fail(undefined);
    setData(undefined);
  }
  async function open(f: File) {
    clear();
    const turn = serial.current;
    wait(true);
    try {
      if (f.size > assertionBytes) throw new AssertionError("size");
      const raw = await f.arrayBuffer();
      if (serial.current === turn)
        setData({ ...readAssertions(new TextDecoder("utf-8", { fatal: true }).decode(raw)), revision: turn });
    } catch (e) {
      if (serial.current === turn) fail(e instanceof AssertionError ? e : new AssertionError("file"));
    } finally {
      if (serial.current === turn) {
        wait(false);
        finish();
      }
    }
  }
  useInitialMaterial((files) => {
    if (files[0]) {
      if (panel.current) panel.current.open = true;
      void open(files[0]);
    }
  });
  return (
    <details
      ref={panel}
      className={css.panel}
      data-assertions=""
      onToggle={(e) => {
        if (e.currentTarget === e.target && !e.currentTarget.open) clear();
      }}
    >
      <summary>{c.title}</summary>
      <p>{c.intro}</p>
      <input
        hidden
        ref={file}
        type="file"
        accept=".json,application/json"
        data-pf-file=""
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (f) void open(f);
        }}
      />
      <div className={css.actions}>
        <button
          type="button"
          className={action}
          data-pf-choose=""
          ref={choose}
          aria-busy={busy}
          onClick={() => file.current?.click()}
        >
          {c.choose}
        </button>
        {(data || busy || error) && (
          <button
            type="button"
            className={action}
            data-pf-clear=""
            onClick={() => {
              clear();
              back();
            }}
          >
            {busy ? c.cancel : c.clear}
          </button>
        )}
      </div>
      <div ref={notice} tabIndex={-1} aria-live="polite">
        {error && (
          <p role="alert" data-pf-error={error.issue}>
            {error.line ? "L" + error.line + " · " : ""}
            {c.errors[error.issue]}
          </p>
        )}
        {data && <span>Promptfoo · v3</span>}
      </div>
      {data && <CompareAssertions key={props.active.scope + ":" + data.revision} {...props} data={data} />}
    </details>
  );
}
