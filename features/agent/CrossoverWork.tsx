"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { readLocal } from "@/features/benchmark/reconcile-read";
import { crossCopy } from "./crossover-copy";
import {
  assessJob,
  dayCount,
  readWorkWeek,
  toDraft,
  validateWork,
  workDrafts,
  workExample,
  type WorkDay,
  type WorkDraft,
} from "./crossover-work";
import { workLabels } from "./crossover-work-text";
import type { Risk, WorkProps } from "./crossover-types";
import css from "./Continuation.module.css";

type Sheet = { drafts: WorkDraft[]; days: WorkDay[] };
type Labels = ReturnType<typeof workLabels>;

function Day({ day, labels: c, tasks }: { day: WorkDay; labels: Labels; tasks: WorkProps["tasks"] }) {
  return (
    <div>
      {tasks.map((t) => {
        const n = dayCount(day, t.id);
        return (
          <div key={t.id}>
            <bdi>{t.name}</bdi> · {typeof n === "number" ? n : c[n]}
          </div>
        );
      })}
      {!!day.copies && (
        <small>
          {c.copies} · {day.copies}
        </small>
      )}
      {!!day.jobs.length && (
        <details>
          <summary>
            {c.recorded} · {day.jobs.length}
          </summary>
          {day.jobs.map((j) => {
            const task = tasks.find((t) => t.id === j.task);
            if (!task) return null;
            const { missing } = assessJob(j, task.required);
            return (
              <div key={j.id} className={css.box}>
                <strong>
                  <bdi>{task.name}</bdi> · {j.id}
                </strong>
                <div dir="ltr">{j.attempts.join(" → ")}</div>
                <div>{j.confirmed ? c.confirmed + " · " + j.confirmed : c.pending}</div>
                {!!missing.length && (
                  <strong>
                    {c.absent} · {missing.join(" / ")}
                  </strong>
                )}
              </div>
            );
          })}
        </details>
      )}
    </div>
  );
}

export function CrossoverWork({ locale, tasks, locked, onChange }: WorkProps) {
  const c = workLabels(locale),
    common = crossCopy(locale);
  const [sheet, set] = useState<Sheet>(() => ({ drafts: tasks.map(toDraft), days: [] }));
  const [before, remember] = useState<Sheet>();
  const [file, preview] = useState<WorkDay[]>();
  const [selected, choose] = useState<string[]>([]);
  const [error, warn] = useState(false),
    [busy, wait] = useState(false);
  const control = useRef<AbortController>();
  const region = useRef<HTMLElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const count = useRef(tasks.length);
  const nextFocus = useRef<string>();
  useLayoutEffect(() => {
    if (!nextFocus.current) return;
    const control = region.current?.querySelector<HTMLElement>(nextFocus.current);
    nextFocus.current = undefined;
    if (control) {
      const details = control.closest("details");
      if (details) details.open = true;
      control.focus();
    }
  }, [sheet, file]);
  useEffect(() => () => control.current?.abort(), []);
  const { drafts, days } = sheet;
  const { errors, valid, tasks: rows } = validateWork(drafts, days);
  const pending = busy || !!file;
  const focusFile = () => {
    nextFocus.current = "[data-work-import]";
  };
  function commit(next: Sheet, prior?: Sheet) {
    if (locked) return;
    set(next);
    remember(prior ?? before);
    const v = validateWork(next.drafts, next.days);
    onChange(v.valid ? v.tasks : tasks, v.valid);
  }
  function edit(i: number, d: WorkDraft) {
    commit({ ...sheet, drafts: drafts.map((r, k) => (i === k ? d : r)) });
  }
  async function load(f: File) {
    control.current?.abort();
    const controller = new AbortController();
    control.current = controller;
    wait(true);
    preview(undefined);
    choose([]);
    warn(false);
    onChange(tasks, false);
    try {
      const raw = await readLocal(f, controller.signal);
      if (controller.signal.aborted) return;
      const opened = readWorkWeek(raw, tasks);
      preview(opened);
    } catch {
      if (!controller.signal.aborted) {
        warn(true);
        onChange(tasks, valid);
      }
    } finally {
      if (!controller.signal.aborted) wait(false);
    }
  }
  function apply() {
    if (!file || !selected.length) return;
    const chosen = file.filter((day) => selected.includes(day.date));
    commit({ drafts: workDrafts(drafts, file, selected), days: chosen }, sheet);
    choose([]);
    preview(undefined);
    focusFile();
  }
  function add() {
    let id: string;
    do {
      id = "task-" + ++count.current;
    } while (rows.some((t) => t.id === id));
    const item = toDraft({
      id,
      name: "",
      baseline: rows[0]?.baseline ?? "A",
      frequency: [0, 0],
      observed: 0,
      days: {},
      coverage: "missing",
      required: [common.body],
      fixed: false,
      critical: false,
      forbidden: [],
    });
    commit({ ...sheet, drafts: [...drafts, item] });
    nextFocus.current = '[data-work-name="' + id + '"]';
  }
  return (
    <section ref={region} className={css.study} data-cross-work="">
      <div>
        <h3>{c.title}</h3>
        <p>{c.hint}</p>
      </div>
      <div role="status" className="cc-notice">
        {c.tasks} · {rows.length}　{c.observed} · {rows.reduce((s, t) => s + t.observed, 0)}
        {rows.some((t) => t.coverage === "missing") && (
          <div>
            {c.missing} ·{" "}
            {rows
              .filter((t) => t.coverage === "missing")
              .map((t) => t.name || t.id)
              .join(" / ")}
          </div>
        )}
      </div>
      {!locked && (
        <details data-work-load="">
          <summary>{c.read}</summary>
          <div className={css.study}>
            <label data-triage-picker="">
              {c.file}
              <input
                type="file"
                data-work-import=""
                accept=".json"
                disabled={!valid || busy}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void load(f);
                }}
              />
            </label>
            {busy && <div role="status">…</div>}
            {error && <div role="alert">{c.invalid}</div>}
            {before && !pending && (
              <button
                type="button"
                className="cc-link"
                data-work-undo=""
                onClick={() => {
                  commit(before);
                  remember(undefined);
                  focusFile();
                }}
              >
                {c.undo}
              </button>
            )}
            {file && (
              <div className={css.study}>
                <p>
                  {file[0].sample && <strong>{common.sample} · </strong>}
                  {c.change}
                </p>
                {file.map((day) => (
                  <div key={day.date} className={css.box}>
                    <label>
                      <input
                        type="checkbox"
                        data-work-day={day.date}
                        checked={selected.includes(day.date)}
                        disabled={!day.authorized}
                        onChange={(e) =>
                          choose(
                            e.target.checked ? [...selected, day.date] : selected.filter((d) => d !== day.date),
                          )
                        }
                      />
                      {day.date}
                      {!day.authorized && " · " + c.private}
                    </label>
                    {day.authorized && <Day day={day} labels={c} tasks={rows} />}
                  </div>
                ))}
                <div className={css.row}>
                  <button
                    type="button"
                    className="cc-button"
                    data-work-apply=""
                    disabled={!selected.length}
                    onClick={apply}
                  >
                    {c.apply}
                  </button>
                  <button
                    type="button"
                    className="cc-link"
                    data-work-cancel=""
                    onClick={() => {
                      preview(undefined);
                      choose([]);
                      onChange(tasks, valid);
                      focusFile();
                    }}
                  >
                    {c.cancel}
                  </button>
                </div>
              </div>
            )}
            <details>
              <summary>{c.details} · JSON · 2 MiB</summary>
              <p>
                {c.fileHint} {c.only}
              </p>
              <pre dir="ltr" data-work-format="">
                {workExample(rows)}
              </pre>
            </details>
          </div>
        </details>
      )}
      {!!days.length && (
        <details data-work-log="">
          <summary>
            {c.recorded} · {days.length}
          </summary>
          {days.map((day) => (
            <div key={day.date} className={css.box}>
              <strong>
                {day.date}
                {day.sample && " · " + common.sample}
              </strong>
              <Day day={day} tasks={rows} labels={c} />
            </div>
          ))}
        </details>
      )}
      {drafts.map((d, i) => {
        const { task } = d,
          id = task.id,
          e = errors[i],
          row = rows[i];
        const update = (patch: Partial<typeof task>) => edit(i, { ...d, task: { ...task, ...patch } });
        const changeRange = (field: "low" | "high", value: string) =>
          edit(i, { ...d, [field]: value, covered: d.covered || (!days.length && !task.observed) });
        const total = e.frequency
          ? "—"
          : row.frequency[0] === row.frequency[1]
            ? row.frequency[0]
            : row.frequency.join("–");
        const invalid = Object.values(e).some(Boolean);
        return (
          <details className={css.box} key={id} data-work-task={id}>
            <summary>
              <bdi>{task.name || id}</bdi> ·{" "}
              <span data-work-total={id}>
                {c.weekly} {total}
              </span>
              <div>
                <small>
                  {c[row.coverage]} · {c.observed} {task.observed} · {c.extra} {d.low || "—"}–{d.high || "—"}
                </small>
              </div>
              {task.fixed && (
                <div>
                  <small>{c.fixed}</small>
                </div>
              )}
              {!!row.recordedMissing?.length && (
                <div className="cc-notice">
                  {c.absent} · {row.recordedMissing.join(" / ")}
                </div>
              )}
              <small>{invalid ? c.check : locked ? c.view : c.edit}</small>
            </summary>
            <fieldset className={css.box} disabled={locked || pending}>
              <legend>
                {i + 1} · <bdi>{task.name || id}</bdi>
                {task.incident && " · " + common.incident}
              </legend>
              <div>
                <small>{id}</small>
              </div>
              <div className={css.columns}>
                <label>
                  {c.name}
                  <input
                    data-work-name={id}
                    readOnly={task.observed > 0}
                    autoComplete="off"
                    maxLength={140}
                    value={task.name}
                    aria-invalid={e.name}
                    onChange={(ev) => update({ name: ev.target.value })}
                  />
                </label>
                <label>
                  {c.config}
                  <input
                    data-work-baseline={id}
                    readOnly={task.observed > 0}
                    autoComplete="off"
                    value={task.baseline}
                    aria-invalid={e.baseline}
                    onChange={(ev) => update({ baseline: ev.target.value })}
                  />
                </label>
              </div>
              {(e.name || e.baseline) && <small role="alert">{c.badLabel}</small>}
              <div className={css.columns}>
                {(["low", "high"] as const).map((k) => (
                  <label key={k}>
                    {task.observed > 0 && c.extra + " · "}
                    {c[k]}
                    <input
                      data-work-low={k === "low" ? id : undefined}
                      data-work-high={k === "high" ? id : undefined}
                      inputMode="numeric"
                      autoComplete="off"
                      aria-invalid={e.frequency}
                      value={d[k]}
                      onChange={(ev) => changeRange(k, ev.target.value)}
                    />
                  </label>
                ))}
              </div>
              {e.frequency && <small role="alert">{c.badRange}</small>}
              {task.coverage === "missing" && (
                <label>
                  <input
                    type="checkbox"
                    data-work-estimated={id}
                    checked={d.covered}
                    onChange={(ev) => edit(i, { ...d, covered: ev.target.checked })}
                  />
                  {c.covered}
                </label>
              )}
              <label>
                {c.requirement}
                <textarea
                  data-work-required={id}
                  rows={2}
                  value={d.required}
                  aria-invalid={e.required}
                  onChange={(ev) => edit(i, { ...d, required: ev.target.value })}
                />
              </label>
              {e.required && <small role="alert">{c.badRequired}</small>}
              <label>
                <input
                  type="checkbox"
                  data-work-fixed={id}
                  checked={task.fixed}
                  onChange={(ev) => update({ fixed: ev.target.checked })}
                />
                {c.fixed}
              </label>
              <label>
                <input
                  type="checkbox"
                  data-work-critical={id}
                  checked={task.critical}
                  onChange={(ev) => update({ critical: ev.target.checked })}
                />
                {c.critical}
              </label>
              <details>
                <summary>
                  {c.risks} · {task.forbidden.length}
                </summary>
                {(Object.keys(common.risk) as Risk[]).map((k) => (
                  <label key={k}>
                    <input
                      type="checkbox"
                      data-work-forbid={id + "-" + k}
                      checked={task.forbidden.includes(k)}
                      onChange={(ev) =>
                        update({
                          forbidden: ev.target.checked
                            ? [...task.forbidden, k]
                            : task.forbidden.filter((x) => x !== k),
                        })
                      }
                    />
                    {common.risk[k]}
                  </label>
                ))}
              </details>
              {!task.incident && !task.observed && drafts.filter((d) => !d.task.incident).length > 1 && (
                <button
                  type="button"
                  className="cc-link"
                  data-work-remove={id}
                  onClick={() => {
                    commit({ ...sheet, drafts: drafts.filter((_, k) => i !== k) });
                    addButton.current?.focus();
                  }}
                >
                  {c.remove}
                </button>
              )}
            </fieldset>
          </details>
        );
      })}
      {!locked && (
        <button
          ref={addButton}
          type="button"
          className="cc-button"
          data-work-add=""
          disabled={pending || drafts.length >= 64}
          onClick={add}
        >
          {c.add}
        </button>
      )}
    </section>
  );
}
