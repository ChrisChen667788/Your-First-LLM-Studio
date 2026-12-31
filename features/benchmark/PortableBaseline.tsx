"use client";

import { useEffect, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { baselineBytes, baselineReview, makeBaseline, openBaseline, type Baseline } from "./portable-baseline";
import { baselineText } from "./portable-baseline-text";
import type { PortablePlan, PortableSide } from "./portable-types";
import type { ScoredReply } from "./portable-review";
import { saveLocal } from "./PortableQueue";
import { useFocusAfterAction } from "./useFocusAfterAction";
import css from "./PortableReview.module.css";

type Props = { plan: PortablePlan; rows: ScoredReply[]; onPick: (lines: number[]) => void; locked: boolean };
const action = "analysis-action";
type Notice = "busy" | "invalid" | "empty" | "failed" | "saved" | "imported" | "undone";
type Preview = { raw: string; rows: ScoredReply[]; plan: PortablePlan; side: PortableSide };

export function PortableBaseline({ plan, rows, onPick, locked }: Props) {
  const c = baselineText(useInterfaceText());
  const [side, choose] = useState<PortableSide>("A");
  const [files, setFiles] = useState<Baseline[]>([]);
  const [draft, show] = useState<Preview>();
  const [notice, setNotice] = useState<Notice>();
  const input = useRef<HTMLInputElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const feedback = useFocusAfterAction(status);
  const focusBack = useFocusAfterAction(back);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [plan],
  );
  const busy = notice === "busy";
  const preview = draft?.side === side && draft.plan === plan && draft.rows === rows ? draft.raw : undefined;
  const active = files[0]?.plan === plan ? files[0] : undefined;
  const report = active && baselineReview(active, rows);
  function note(value: Notice | undefined) {
    setNotice(value);
    feedback();
  }
  async function read(file?: File) {
    const seq = ++generation.current;
    show(undefined);
    setNotice("busy");
    try {
      if (file) {
        if (file.size > baselineBytes) throw Error("size");
        const raw = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
        const data = await openBaseline(plan, raw);
        if (seq !== generation.current) return;
        setFiles(active ? [data, active] : [data]);
        note("imported");
      } else {
        const raw = await makeBaseline(plan, rows, side);
        if (seq !== generation.current) return;
        show({ raw, plan, side, rows });
        note(undefined);
      }
    } catch (e) {
      if (seq === generation.current)
        note(file ? "invalid" : e instanceof Error && e.message === "missing" ? "empty" : "failed");
    }
  }
  function reset(undo: boolean) {
    generation.current++;
    show(undefined);
    setFiles(undo ? files.slice(1) : []);
    setNotice(undo ? "undone" : undefined);
    focusBack();
  }
  return (
    <details className={css.panel} data-baseline="">
      <summary>{c.title}</summary>
      <p>{c.note}</p>
      <label>
        {c.side}
        <select
          value={side}
          disabled={busy}
          data-baseline-side=""
          onChange={(event) => {
            choose(event.currentTarget.value as PortableSide);
            show(undefined);
            setNotice(undefined);
          }}
        >
          <option>A</option>
          <option>B</option>
        </select>
      </label>
      <div className={css.actions}>
        <button
          className={action}
          type="button"
          disabled={busy}
          data-baseline-preview=""
          aria-expanded={!!preview}
          onClick={() => {
            if (preview) {
              show(undefined);
              setNotice(undefined);
            } else void read();
          }}
        >
          {preview ? c.hide : c.preview}
        </button>
        <button
          ref={back}
          className={action}
          type="button"
          disabled={busy}
          data-baseline-open=""
          onClick={() => input.current?.click()}
        >
          {c.open}
        </button>
        <input
          type="file"
          hidden
          ref={input}
          data-baseline-file=""
          accept=".json,application/json"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (file) void read(file);
          }}
        />
      </div>
      <p ref={status} tabIndex={-1} role="status" data-baseline-status="">
        {notice ? c[notice] : preview ? c.privacy : ""}
      </p>
      {preview && (
        <div className={css.card}>
          {notice && <p>{c.privacy}</p>}
          <pre dir="ltr" className="max-h-52 overflow-auto" tabIndex={0} data-baseline-raw="">
            {preview}
          </pre>
          <button
            type="button"
            className={action}
            data-baseline-save=""
            onClick={() => {
              try {
                saveLocal(preview, "private-baseline-" + side + ".json");
                note("saved");
              } catch {
                note("failed");
              }
            }}
          >
            {c.save}
          </button>
        </div>
      )}
      {active && report && (
        <>
          <p className={css.note}>{c.trend}</p>
          <div className={css.actions}>
            <button type="button" className={action} data-baseline-undo="" onClick={() => reset(true)}>
              {c.undo}
            </button>
            <button type="button" className={action} data-baseline-clear="" onClick={() => reset(false)}>
              {c.clear}
            </button>
          </div>
          {report.tasks.map(({ line, status, before, after, rule, critical }) => (
            <div className={css.card} key={line} data-baseline-line={line} data-baseline-trend={status}>
              <strong>
                #{line} · {c.status[status]}
              </strong>
              {rule && <p>{c.rule}</p>}
              {critical && <p>{c.required}</p>}
              {before && (
                <p>
                  {c.old} {active.prior.side} #{before.line} · {c.grade[before.verdict]}
                  {before.round && " · " + c.round + " " + before.round}
                </p>
              )}
              <p>
                {c.current} B #{line} · {c.grade[after.verdict]}
                {after.round && " · " + c.round + " " + after.round}
              </p>
            </div>
          ))}
          {!!report.removed.length && (
            <p>
              {c.removed} · {report.removed.map((n) => "#" + n).join(" · ")}
            </p>
          )}
          {locked && <p>{c.locked}</p>}
          <button
            type="button"
            className={action}
            data-baseline-pick=""
            disabled={busy || locked || !report.review.length}
            onClick={() => onPick(report.review)}
          >
            {c.pick} · {report.review.length}
          </button>
        </>
      )}
    </details>
  );
}
