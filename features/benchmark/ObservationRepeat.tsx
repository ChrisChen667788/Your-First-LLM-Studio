"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { AssertionError } from "./portable-assertions";
import { assertionText } from "./portable-assertions-text";
import { snapshotText } from "./portable-snapshot-text";
import { useFocusAfterAction } from "./useFocusAfterAction";
import { countRepeats, openRepeats, repeatStates, type RepeatFile } from "./observation-repeat";
import { repeatText } from "./observation-repeat-text";
import type { PortablePlan } from "./portable-types";
import css from "./PortableReview.module.css";

const action = "analysis-action",
  size = 10;
export function ObservationRepeat({ plan }: { plan: PortablePlan }) {
  return <RepeatPanel key={plan.batch} plan={plan} />;
}
function RepeatPanel({ plan }: { plan: PortablePlan }) {
  const t = useInterfaceText(),
    c = repeatText(t),
    a = assertionText(t);
  const [files, show] = useState<RepeatFile[]>([]),
    [page, go] = useState(0),
    [revised, revise] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState<AssertionError>(),
    [notice, notify] = useState<"cleared" | "stop">();
  const input = useRef<HTMLInputElement>(null),
    status = useRef<HTMLDivElement>(null),
    version = useRef(0);
  const focus = useFocusAfterAction(status);
  const ledger = useMemo(() => countRepeats(files, revised), [files, revised]);
  const pages = Math.ceil(ledger.rows.length / size);
  useEffect(
    () => () => {
      version.current++;
    },
    [],
  );
  async function read(incoming: File[]) {
    if (!incoming.length) return;
    const ticket = ++version.current;
    const current = () => ticket === version.current;
    wait(true);
    fail(undefined);
    notify(undefined);
    try {
      const result = await openRepeats(plan, incoming, current);
      if (result && current()) {
        show(result);
        go(0);
        revise(false);
      }
    } catch (e) {
      if (current()) fail(e instanceof AssertionError ? e : new AssertionError("file"));
    } finally {
      if (current()) {
        wait(false);
        focus();
      }
    }
  }
  function clear() {
    version.current++;
    fail(undefined);
    if (busy) {
      wait(false);
      notify("stop");
    } else {
      show([]);
      go(0);
      revise(false);
      notify("cleared");
    }
    focus();
  }
  const at = ({ file, source }: { file: number; source: number }) =>
    c.file + " " + file + " · " + c.row + " " + source;
  return (
    <details data-repeat="" className={css.panel}>
      <summary>{c.title}</summary>
      <p>{c.intro}</p>
      <p>{c.limits}</p>
      <div className={css.actions}>
        <button type="button" data-repeat-open="" className={action} onClick={() => input.current?.click()}>
          {a.choose}
        </button>
        <input
          type="file"
          hidden
          multiple
          data-repeat-file=""
          accept=".json,application/json"
          ref={input}
          onChange={(e) => {
            const picked = Array.from(e.currentTarget.files ?? []);
            e.currentTarget.value = "";
            void read(picked);
          }}
        />
        {!!(files.length || busy || error) && (
          <button type="button" data-repeat-clear="" className={action} onClick={clear}>
            {busy ? c.cancel : a.clear}
          </button>
        )}
      </div>
      <div tabIndex={-1} ref={status} role="status" aria-busy={busy} data-repeat-status="">
        {error && (
          <p role="alert">
            {a.errors[error.issue]} {error.line && c.row + " " + error.line} {files.length > 0 && c.keep}
          </p>
        )}
        {notice && <p>{c[notice]}</p>}
        {!!files.length && (
          <p>
            {c.file} {files.length} · {c.row} {ledger.rows.length} · {c.state.fresh} {ledger.counts.fresh} ·{" "}
            {c.state.conflict} {ledger.counts.conflict}
          </p>
        )}
      </div>
      {!!files.length && (
        <>
          <div className={css.sourceGrid}>
            {repeatStates.map((key) => (
              <div key={key} className={css.tile}>
                {c.state[key]}
                <strong data-repeat-count={key}>{ledger.counts[key]}</strong>
              </div>
            ))}
          </div>
          <p>
            {c.duration} ·{" "}
            <strong data-repeat-ms="">{ledger.timed ? Number(ledger.freshMs.toFixed(3)) + " ms" : "—"}</strong> (
            {ledger.timed} / {ledger.counts.fresh})
          </p>
          <p className={css.note}>{c.rules}</p>
          {ledger.rows.some((r) => r.judge) && <p data-repeat-judge="">{snapshotText(t).judge}</p>}
          <p>{c.unchanged}</p>
          <button
            className={action}
            type="button"
            data-repeat-toggle=""
            aria-pressed={revised}
            disabled={busy}
            onClick={() => revise((v) => !v)}
          >
            {revised ? a.originalRule : c.toggle}
          </button>
          <div aria-live="polite">
            {revised && (
              <p data-repeat-changed="">
                {c.changed} · {ledger.changed} / {ledger.rescored}
              </p>
            )}
          </div>
          {pages > 1 && (
            <div className={css.actions}>
              <button
                className={action}
                type="button"
                data-repeat-prev=""
                disabled={!page}
                onClick={() => go(page - 1)}
              >
                {c.previous}
              </button>
              <span role="status">
                {page + 1} / {pages}
              </span>
              <button
                className={action}
                data-repeat-next=""
                type="button"
                disabled={page + 1 >= pages}
                onClick={() => go(page + 1)}
              >
                {c.next}
              </button>
            </div>
          )}
          {ledger.rows.slice(page * size, (page + 1) * size).map((r) => (
            <div className={css.card} key={r.file + "-" + r.source} data-repeat-row={r.state}>
              <strong>
                {at(r)} · {c.state[r.state]}
              </strong>
              <p>
                {c.task} {r.line ?? "—"} · {a.column} {r.column} · {c.repeat} {r.repeat ?? "—"} ·{" "}
                {r.ms === undefined ? "—" : r.ms + " ms"}
              </p>
              {r.from && (
                <p data-repeat-source="">
                  {c.source} · {at(r.from)}
                </p>
              )}
              {r.state !== "conflict" && r.state !== "duplicate" && r.state !== "regraded" && (
                <p>
                  {a.personal} · {r.verdict !== "pending" && (r.exact ? a.exact : a.allow)} {a.state[r.verdict]}{" "}
                  {revised && r.alternative !== "pending" && (
                    <>
                      → {r.exact ? a.allow : a.exact} {a.state[r.alternative]}
                    </>
                  )}
                </p>
              )}
            </div>
          ))}
        </>
      )}
    </details>
  );
}
