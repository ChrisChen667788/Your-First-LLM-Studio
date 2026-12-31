"use client";

import { useEffect, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { AssertionError } from "./portable-assertions";
import { assertionText } from "./portable-assertions-text";
import {
  changes,
  compareSnapshots,
  openSnapshot,
  reviewSnapshot,
  SnapshotConflict,
  type Snapshot,
  type SnapshotFile,
} from "./portable-snapshot-diff";
import { snapshotText } from "./portable-snapshot-text";
import type { PortablePlan } from "./portable-types";
import { useFocusAfterAction } from "./useFocusAfterAction";
import css from "./PortableReview.module.css";

type Slot = "before" | "after";
const action = "analysis-action";
const numbers = (lines: number[]) => lines.map((n) => "#" + n).join(" · ") || "—";
const ms = (v?: number) => (v === undefined ? "—" : Number(v.toFixed(3)) + " ms");

export function PortableSnapshotDiff({ plan }: { plan: PortablePlan }) {
  return <SnapshotPanel key={plan.batch} plan={plan} />;
}

function SnapshotPanel({ plan }: { plan: PortablePlan }) {
  const t = useInterfaceText(),
    c = snapshotText(t),
    a = assertionText(t);
  const [before, lock] = useState<Snapshot>(),
    [after, load] = useState<Snapshot>();
  const [state, update] = useState<"initial" | "merged" | "restored">("initial");
  const merged = state === "merged";
  const [pending, choose] = useState<SnapshotFile>(),
    [busy, wait] = useState(false);
  const [error, fail] = useState<AssertionError | SnapshotConflict>();
  const serial = useRef(0),
    first = useRef<HTMLButtonElement>(null),
    notice = useRef<HTMLDivElement>(null);
  const back = useFocusAfterAction(first),
    focus = useFocusAfterAction(notice);
  const inputBefore = useRef<HTMLInputElement>(null),
    inputAfter = useRef<HTMLInputElement>(null);
  useEffect(
    () => () => {
      serial.current++;
    },
    [],
  );
  function clear(all: boolean) {
    serial.current++;
    wait(false);
    choose(undefined);
    fail(undefined);
    if (all) {
      lock(undefined);
      load(undefined);
      update("initial");
    }
  }
  async function open(slot: Slot, item: Blob | number) {
    if (merged || (slot === "before" ? before : !before)) return;
    const token = ++serial.current;
    const current = () => token === serial.current;
    wait(true);
    fail(undefined);
    update("initial");
    load(undefined);
    try {
      if (typeof item !== "number") choose(undefined);
      const file = typeof item === "number" ? pending : await openSnapshot(plan, item, current);
      if (!file || !current()) return;
      if (typeof item !== "number" && file.columns.length > 1) {
        choose(file);
        return;
      }
      const data = await file.select(typeof item === "number" ? item : file.columns[0]);
      if (!current()) return;
      if (before && data.basis !== before.basis) throw new SnapshotConflict("plan");
      if (slot === "before") lock(data);
      else load(data);
      choose(undefined);
    } catch (e) {
      if (current())
        fail(e instanceof AssertionError || e instanceof SnapshotConflict ? e : new AssertionError("file"));
    } finally {
      if (current()) {
        wait(false);
        focus();
      }
    }
  }
  const diff = before && after ? compareSnapshots(before, after) : undefined;
  const active = before ? reviewSnapshot(before, merged ? after : undefined) : undefined;
  return (
    <details
      className={css.panel}
      data-snapshot=""
      onToggle={(e) => {
        if (e.currentTarget === e.target && !e.currentTarget.open) clear(true);
      }}
    >
      <summary>{c.title}</summary>
      <p>{c.intro}</p>
      {(["before", "after"] as const).map((slot) => (
        <input
          hidden
          key={slot}
          ref={slot === "before" ? inputBefore : inputAfter}
          type="file"
          accept=".json,application/json"
          data-snapshot-file={slot}
          onChange={(e) => {
            const f = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (f) void open(slot, f);
          }}
        />
      ))}
      <div className={css.actions}>
        <button
          type="button"
          className={action}
          data-snapshot-choose="before"
          ref={first}
          disabled={busy || !!before}
          onClick={() => inputBefore.current?.click()}
        >
          {c.openBefore}
        </button>
        {(busy || pending || before || error) && (
          <button
            className={action}
            type="button"
            data-snapshot-clear=""
            onClick={() => {
              const all = !busy && !pending;
              clear(all);
              if (all || !before) back();
              else focus();
            }}
          >
            {busy || pending ? a.cancel : c.clear}
          </button>
        )}
      </div>
      <div data-snapshot-status="" ref={notice} tabIndex={-1} aria-live="polite" aria-busy={busy}>
        {error && (
          <p role="alert" data-snapshot-error={error.issue}>
            {error.line ? "L" + error.line + " · " : ""}
            {error instanceof SnapshotConflict ? c.error[error.issue] : a.errors[error.issue]}
          </p>
        )}
        {before && (
          <span>
            {c.before} · promptIdx {before.column} · {before.rows.length}
          </span>
        )}
        {after && (
          <span>
            {" "}
            / {c.after} · promptIdx {after.column} · {after.rows.length}
          </span>
        )}
        {state !== "initial" && <p>{c[state]}</p>}
      </div>
      {pending && (
        <label>
          {before ? c.after : c.before} · {a.column}
          <select
            data-snapshot-column=""
            value=""
            disabled={busy}
            onChange={(e) => {
              if (e.target.value !== "") void open(before ? "after" : "before", Number(e.target.value));
            }}
          >
            <option value="">{a.none}</option>
            {pending.columns.map((column) => (
              <option value={column} key={column}>
                promptIdx {column}
              </option>
            ))}
          </select>
        </label>
      )}
      {before && !merged && (
        <div className={css.actions}>
          <button
            className={action}
            type="button"
            data-snapshot-choose="after"
            disabled={busy}
            onClick={() => inputAfter.current?.click()}
          >
            {c.openAfter}
          </button>
        </div>
      )}
      {active && (
        <section data-snapshot-current={state} className={css.card}>
          <strong>
            {c.todo} · {numbers(active.todo)}
          </strong>
          {active.rescored.length > 0 && (
            <p>
              {c.rescored} · {numbers(active.rescored)}
            </p>
          )}
          {active.judges.length > 0 && (
            <p>
              {c.judge} · {numbers(active.judges)}
            </p>
          )}
          <details>
            <summary>{c.current}</summary>
            {active.current.map(({ source, row, replaced }) => (
              <p key={row.line}>
                #{row.line} · {replaced ? c.after : c.before} · promptIdx {source.column} · L{row.source}
                <br />
                {a.upstream} · {a.state[row.upstream]} · {a.personal} · {a.state[row.local]} · {ms(row.duration)} ·{" "}
                {c.state[row.cache]}
              </p>
            ))}
          </details>
        </section>
      )}
      {diff && (
        <>
          <div className={css.scores}>
            {changes.map((change) => (
              <div className={css.tile} key={change}>
                {c[change]}
                <strong>{diff.summary[change]}</strong>
              </div>
            ))}
          </div>
          <p className={css.waitFacts}>
            {(["fixed", "slower", "regressed", "incomparable"] as const).map((key) => (
              <span key={key}>
                {c[key]} <b>{diff.summary[key]}</b>
              </span>
            ))}
            <span>
              {c.newCount} <b>{diff.summary.new}</b>
            </span>
            <span>
              {c.incomplete} <b>{diff.summary.missing}</b>
            </span>
          </p>
          <p className={css.note}>{c.policy}</p>
          {diff.rows.map(({ line, old, next, change, comparable, observed, fixed, regressed, delta }) => (
            <section className={css.card} key={line} data-snapshot-row={line}>
              <strong>
                #{line} · {c[change]}
                {fixed ? " · " + c.fixed : regressed ? " · " + c.regressed : ""}
              </strong>
              <div className={css.sourceGrid}>
                {(["before", "after"] as const).map((slot) => {
                  const row = slot === "before" ? old : next;
                  return (
                    <div key={slot}>
                      {c[slot]} · {row ? "L" + row.source : "—"}
                      {row && (
                        <>
                          <br />
                          {a.upstream} · {a.state[row.upstream]}
                          <br />
                          {a.personal} · {a.state[row.local]}
                          <br />
                          {ms(row.duration)} · {c.state[row.cache]}
                          {row.rescore && <p>{c.rescored}</p>}
                          {row.judge && <p>{c.judge}</p>}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
              {old && next && !comparable && <p>{c.incomparable}</p>}
              {next && (
                <p>
                  {c.observed} · {observed === "new" ? ms(next.duration) : c.state[observed]}
                </p>
              )}
              {fixed && (
                <p data-snapshot-delta="">
                  {c.delta} · {delta !== undefined && delta > 0 ? "+" : ""}
                  {ms(delta)}
                </p>
              )}
            </section>
          ))}
          <p>{c.unchanged}</p>
          {merged ? (
            <button
              type="button"
              className={action}
              data-snapshot-undo=""
              onClick={() => {
                update("restored");
                focus();
              }}
            >
              {c.undo}
            </button>
          ) : (
            <button
              type="button"
              className={action}
              data-snapshot-merge=""
              disabled={!diff.summary.added && !diff.summary.replaced}
              onClick={() => {
                update("merged");
                focus();
              }}
            >
              {c.merge}
            </button>
          )}
        </>
      )}
    </details>
  );
}
