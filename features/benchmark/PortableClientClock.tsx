"use client";
import { useRef, useState, useEffect } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { IntakeProps } from "./portable-intake";
import type { PortableSide } from "./portable-types";
import type { StreamPreview } from "./portable-stream";
import { maxTimingBytes, parseTiming, TimingFault, type Timing } from "./portable-client-clock";
import { attemptProblem, bindWait, type TimedAttempt } from "./portable-wait-binding";
import { waitText } from "./portable-wait-text";
import { useFocusAfterAction } from "./useFocusAfterAction";
import css from "./PortableReview.module.css";

export const ms = (n: number | null | undefined) => (n == null ? "—" : Math.round(n * 10) / 10 + " ms");
const after = (start: number, at?: number | null) => (at == null ? null : at - start);
const action = "analysis-action";
export function ClientReadings({ run: r }: { run: TimedAttempt }) {
  const c = waitText(useInterfaceText());
  const fields = [
    [c.sent, after(r.started, r.sent)],
    [c.byte, after(r.started, r.firstByte)],
    [c.thinking, after(r.started, r.reasoning), r.reasoningLine],
    [c.text, after(r.started, r.visible), r.visibleLine],
    [c.end, after(r.started, r.ended)],
    [c.usable, r.pass ? after(r.started, r.ended) : null],
    ...(r.repaired
      ? [[c.fixed, r.manual != null && r.ended != null ? r.ended - r.started + r.manual : null]]
      : []),
    ...(
      [
        [c.queue, r.queue],
        [c.upstream, r.upstream],
        [c.manual, r.manual],
      ] as const
    ).filter(([, v]) => v != null),
  ] as Array<[string, number | null | undefined, number?]>;
  return (
    <>
      <p>
        <strong>{c.status[r.status]}</strong>
        {r.issueLine && " · L" + r.issueLine} · {c.cache[r.cache]}
      </p>
      <dl className={css.sourceGrid}>
        {fields.map(([label, value, line], index) => (
          <div key={label} className={css.tile}>
            <dt>
              {label}
              {line != null && " · L" + line}
            </dt>
            <dd style={{ margin: 0 }} data-clock-metric={index}>
              <strong>{ms(value)}</strong>
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

type Options = {
  preview?: StreamPreview;
  parse?: (src: string) => Timing;
  unavailable?: TimingFault;
  input: number | null;
  slot: string;
  intake: IntakeProps;
  runs: TimedAttempt[];
  add: (r: TimedAttempt) => void;
};

export function PortableClientClock({ preview, parse, unavailable, input, slot, intake, runs, add }: Options) {
  const t = useInterfaceText(),
    c = waitText(t);
  const [timing, set] = useState<Timing>(),
    [issue, fail] = useState<TimingFault>(),
    [busy, loading] = useState(false);
  const [selection, pick] = useState(""),
    [consent, approve] = useState(""),
    [done, report] = useState(false);
  const picker = useRef<HTMLInputElement>(null),
    notice = useRef<HTMLDivElement>(null),
    version = useRef(0);
  const focus = useFocusAfterAction(notice);
  useEffect(
    () => () => {
      version.current++;
    },
    [],
  );
  function clear() {
    version.current++;
    set(undefined);
    fail(undefined);
    loading(false);
    approve("");
    report(false);
    pick("");
  }
  async function read(file: File) {
    clear();
    loading(true);
    const id = version.current;
    try {
      if (preview && !parse) throw new TimingFault(1, "stream");
      if (file.size > maxTimingBytes) throw new TimingFault(1, "size");
      const raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
      if (id !== version.current) return;
      const record = parse ? parse(raw) : await parseTiming("", raw);
      if (id === version.current) set(record);
    } catch (e) {
      if (id === version.current) fail(e instanceof TimingFault ? e : new TimingFault(1));
    } finally {
      if (id === version.current) {
        loading(false);
        focus();
      }
    }
  }
  const choice = preview ? slot : selection;
  // Changing the destination invalidates a previous confirmation, even on A → B → A.
  const [lastSlot, remember] = useState(slot);
  if (lastSlot !== slot) {
    remember(slot);
    approve("");
  }
  const run =
    timing && choice
      ? bindWait(intake, preview, timing, choice[0] as PortableSide, Number(choice.slice(1)), input)
      : undefined;
  const problem = run ? attemptProblem(runs, run) : choice && timing ? "binding" : undefined;
  const error = unavailable ?? issue;
  return (
    <details className={css.panel} data-clock="">
      <summary>{c.title}</summary>
      <p>{preview ? c.guide : c.empty}</p>
      <div className={css.actions}>
        <button type="button" className={action} disabled={!!unavailable} onClick={() => picker.current?.click()}>
          {c.choose}
        </button>
        <input
          data-clock-file=""
          hidden
          type="file"
          ref={picker}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void read(f);
          }}
        />
        {(busy || issue || timing) && (
          <button
            type="button"
            data-clock-remove=""
            className={action}
            onClick={() => {
              clear();
              focus();
            }}
          >
            {c.drop}
          </button>
        )}
      </div>
      <div data-clock-feedback="" ref={notice} tabIndex={-1} aria-busy={busy} role="status">
        {error && (
          <p role="alert" data-clock-error={error.issue}>
            L{error.line} · {c.issue[error.issue]}
          </p>
        )}
        {done && <p data-clock-added="">{c.added}</p>}
        {timing && <p>{c.scale}</p>}
      </div>
      {timing && (
        <>
          {preview ? (
            slot ? (
              <strong>
                {slot[0]} · #{slot.slice(1)}
              </strong>
            ) : (
              <p>
                {t(
                  "请先选择上方的侧别与题号。",
                  "Choose a side and task above.",
                  "請先選擇上方的側別和題號。",
                  "위에서 대상과 문항을 선택하세요.",
                  "上で対象と設問を選択してください。",
                )}
              </p>
            )
          ) : (
            <label>
              {t(
                "计时对应的题目",
                "Task for this timing",
                "計時對應的題目",
                "시간을 연결할 문항",
                "計測対象の設問",
              )}
              <select
                data-clock-slot=""
                value={selection}
                onChange={(e) => {
                  pick(e.target.value);
                  approve("");
                }}
              >
                <option value="">—</option>
                {(["A", "B"] as const).flatMap((side) =>
                  intake.active[side].map((n) => (
                    <option key={side + n} value={side + n}>
                      {side} · #{n}
                    </option>
                  )),
                )}
              </select>
            </label>
          )}
          {problem && (
            <p role="alert" data-clock-problem={problem}>
              {c.issue[problem]}
            </p>
          )}
          {run && (
            <>
              <pre className={css.logBody} dir="auto" tabIndex={0}>
                {intake.plan.tasks.find((v) => v.line === run.line)?.prompt}
              </pre>
              <ClientReadings run={run} />
              {!problem && (
                <>
                  <label className={css.confirm}>
                    <input
                      type="checkbox"
                      data-clock-confirm=""
                      checked={choice === consent}
                      onChange={(e) => approve(e.target.checked ? choice : "")}
                    />
                    {c.check}
                  </label>
                  <button
                    type="button"
                    className={action}
                    data-clock-add=""
                    disabled={choice !== consent}
                    onClick={() => {
                      if (choice !== consent) return;
                      add(run);
                      clear();
                      report(true);
                      focus();
                    }}
                  >
                    {c.add}
                  </button>
                </>
              )}
            </>
          )}
        </>
      )}
    </details>
  );
}
