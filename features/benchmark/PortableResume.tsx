"use client";
import { useEffect, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { saveLocal } from "./PortableQueue";
import {
  actions,
  makeTicket,
  priorise,
  readTicket,
  recoveryBudget,
  resumeBytes,
  resumeStatus,
  retryPayload,
  type ResumeInput,
  type Ticket,
} from "./portable-resume";
import { resumeText } from "./portable-resume-text";
import { useFocusAfterAction } from "./useFocusAfterAction";
import css from "./PortableReview.module.css";

type Props = ResumeInput & { onLocate: (key: string) => void };
type Copy = ReturnType<typeof resumeText>;
const action = "analysis-action";
function BudgetDesk({ onLocate, c, ...input }: Props & { c: Copy }) {
  const { side, basis } = input;
  const budget = recoveryBudget(input);
  const { counts, balance, tasks, observed } = budget;
  const [cap, setCap] = useState<number>();
  const limit = Math.min(cap ?? counts.infer, counts.infer);
  const { now, later } = priorise(budget, limit);
  const [ticket, setTicket] = useState<Ticket>();
  const [preview, show] = useState<string>();
  const [reading, setReading] = useState(false);
  const [note, setNote] = useState<"failed" | "invalid" | "saved">();
  const generation = useRef(0);
  const picker = useRef<HTMLInputElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const focus = useFocusAfterAction(feedback);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  const raw = makeTicket(budget, basis);
  const restored = ticket && resumeStatus(ticket, budget, basis);

  function exit() {
    generation.current++;
    setReading(false);
    setTicket(undefined);
    setNote(undefined);
    focus();
  }
  async function open(file: File) {
    const seq = ++generation.current;
    setNote(undefined);
    setTicket(undefined);
    setReading(true);
    try {
      if (file.size > resumeBytes) throw Error("size");
      const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      if (generation.current === seq) setTicket(readTicket(text));
    } catch {
      if (generation.current === seq) setNote("invalid");
    } finally {
      if (generation.current === seq) {
        setReading(false);
        focus();
      }
    }
  }
  function download(data: () => string, name: string) {
    try {
      saveLocal(data(), name);
      setNote("saved");
    } catch {
      setNote("failed");
    }
    focus();
  }
  return (
    <>
      <p className={css.note}>{c.note}</p>
      <p aria-live="polite">
        {side} · {c.pending} <strong data-resume-pending="">{balance[side].length}</strong> · {c.total} {balance.total}
      </p>
      <div className={css.scores}>
        {actions.map((a) => (
          <div className={css.tile} key={a}>
            {c.action[a]}
            <strong data-resume-count={a}>{counts[a]}</strong>
          </div>
        ))}
      </div>
      {!!counts.infer && (
        <div className={css.card}>
          <label>
            {c.limit}
            <select value={limit} data-resume-limit="" onChange={(event) => setCap(Number(event.target.value))}>
              {Array.from({ length: counts.infer + 1 }, (_, i) => (
                <option key={i} value={i}>
                  {i}
                </option>
              ))}
            </select>
          </label>
          <p data-resume-now="">
            {c.now} · {now.map((n) => "#" + n).join(" · ") || "—"}
          </p>
          {!!later.length && (
            <p data-resume-later="">
              {c.later} · {later.map((n) => "#" + n).join(" · ")}
            </p>
          )}
          <button
            className={action}
            type="button"
            data-resume-retry=""
            disabled={!now.length}
            onClick={() => download(() => retryPayload(input, limit), "priority-" + side + ".jsonl")}
          >
            {c.export}
          </button>
        </div>
      )}
      {tasks.map((item) => (
        <div key={item.line} className={css.card} data-resume-line={item.line}>
          <strong>
            {side} · #{item.line} · {c.action[item.action]}
          </strong>
          {item.critical && <> · {c.must}</>}
          {item.old && <> · {c.old}</>}
          <p>{c.reason[item.reason]}</p>
          {item.estimate && (
            <p data-resume-estimate="">
              {c.estimated} · {item.estimate.min}–{item.estimate.max} ms × 1
            </p>
          )}
          {item.key && (
            <button
              type="button"
              data-resume-locate={item.line}
              className={action}
              aria-label={c.locate + " #" + item.line}
              onClick={() => onLocate(item.key!)}
            >
              {c.locate}
            </button>
          )}
        </div>
      ))}
      {!!observed.length && (
        <p data-resume-observed="">
          {c.actual} · {observed.map(({ line, ms }) => "#" + line + " · " + ms + " ms").join(" / ")}
        </p>
      )}
      <div className={css.actions}>
        {raw && (
          <button
            type="button"
            data-resume-preview=""
            aria-expanded={preview === raw}
            className={action}
            onClick={() => show(preview === raw ? undefined : raw)}
          >
            {c.preview}
          </button>
        )}
        <input
          hidden
          type="file"
          accept=".json,application/json"
          ref={picker}
          data-resume-file=""
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void open(file);
          }}
        />
        <button type="button" className={action} data-resume-choose="" onClick={() => picker.current?.click()}>
          {c.choose}
        </button>
      </div>
      {raw && preview === raw && (
        <div className={css.card}>
          <p>{c.private}</p>
          <pre dir="ltr" data-resume-content="">
            {raw}
          </pre>
          <button
            type="button"
            data-resume-save=""
            className={action}
            onClick={() => download(() => raw, "resume.json")}
          >
            {c.save}
          </button>
        </div>
      )}
      <div tabIndex={-1} ref={feedback} aria-live="polite" aria-busy={reading}>
        {note && <p role={note === "saved" ? "status" : "alert"}>{c[note]}</p>}
        {restored && (
          <div className={css.note} data-resume-status={restored.status}>
            <p>
              {c.status[restored.status]}
              {restored.status === "side" ? " · " + ticket?.side : ""}
            </p>
            {!!restored.matched.length && (
              <div className={css.actions}>
                {restored.matched.map(({ line, key }) => (
                  <button
                    type="button"
                    key={line}
                    className={action}
                    data-resume-point={line}
                    onClick={() => onLocate(key)}
                  >
                    {c.locate} #{line}
                  </button>
                ))}
                {!!restored.missed && (
                  <span>
                    {c.omitted} · {restored.missed}
                  </span>
                )}
              </div>
            )}
          </div>
        )}
        {(reading || restored || note === "invalid") && (
          <button type="button" className={action} data-resume-exit="" onClick={exit}>
            {c.exit}
          </button>
        )}
      </div>
    </>
  );
}

export function PortableResume(props: Props) {
  const c = resumeText(useInterfaceText());
  const [open, toggle] = useState(false);
  return (
    <details className={css.panel} data-resume="" onToggle={(event) => toggle(event.currentTarget.open)}>
      <summary>{c.title}</summary>
      {open && <BudgetDesk {...props} c={c} />}
    </details>
  );
}
