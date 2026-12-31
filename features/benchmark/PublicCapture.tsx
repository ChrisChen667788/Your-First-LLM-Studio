"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { ObservationSave } from "./ObservationSave";
import { CaptureTrace } from "./CaptureTrace";
import { CapturePauses } from "./CapturePauses";
import { publicWaitPlan } from "./capture-sample";
import { saveLocal } from "./PortableQueue";
import { waitText } from "./portable-wait-text";
import { captureText } from "./public-capture-text";
import {
  captureOnce,
  captureRefusal,
  captureRequest,
  completed,
  firstRecovery,
  readPublicList,
  type PublicReceipt,
} from "./public-capture";
import { contextLimit, maxDuration, outputLimit } from "./public-capture-contract";
import { useFocusAfterAction } from "./useFocusAfterAction";
import css from "./PortableReview.module.css";

const action = "analysis-action";
const sample = publicWaitPlan().tasks[0];
type State = keyof ReturnType<typeof captureText>["state"];
type Job = { abort: AbortController; token?: string };
type Reading = { id: string; now: () => number; paint?: number; observed?: boolean };

function stop(job: Job) {
  if (job.abort.signal.aborted) return;
  job.abort.abort();
  if (job.token) void captureRequest("stop", AbortSignal.timeout(3000), job.token).catch(() => {});
}
function saveBytes(bytes: PublicReceipt["bytes"]) {
  const href = URL.createObjectURL(new Blob([bytes], { type: "application/x-ndjson" }));
  try {
    const a = document.createElement("a");
    a.download = "response.ndjson";
    a.href = href;
    a.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(href), 4000);
  }
}
function visible(node: HTMLElement) {
  const rect = node.getBoundingClientRect();
  return (
    document.visibilityState === "visible" &&
    rect.width > 0 &&
    rect.height > 0 &&
    rect.bottom > 0 &&
    rect.top < window.innerHeight &&
    rect.right > 0 &&
    rect.left < window.innerWidth &&
    getComputedStyle(node).visibility === "visible"
  );
}

export function PublicCapture({ review = 0 }: { review?: number } = {}) {
  const t = useInterfaceText(),
    c = captureText(t),
    wait = waitText(t);
  const [scanned, setList] = useState<ReturnType<typeof readPublicList> & { review: number }>(),
    [choice, pick] = useState(""),
    [confirm, approve] = useState(""),
    [paused, pause] = useState<string[]>([]),
    [history, replace] = useState<PublicReceipt[]>([]),
    [index, select] = useState(0),
    [text, show] = useState(""),
    [status, report] = useState<State>();
  const list = scanned?.review === review ? scanned : undefined;
  const active = useRef<Job | undefined>(undefined),
    reading = useRef<Reading | undefined>(undefined),
    display = useRef<HTMLPreElement>(null),
    notice = useRef<HTMLDivElement>(null),
    selector = useRef<HTMLSelectElement>(null),
    cancel = useRef<HTMLButtonElement>(null);
  const focusNotice = useFocusAfterAction(notice),
    focusSelector = useFocusAfterAction(selector),
    focusCancel = useFocusAfterAction(cancel);
  const busy = status === "running" || status === "scanning";
  const selected = list?.options.find((m) => m.label === choice);
  const suspended = paused.includes(choice);
  const receipt = history[index];
  const newest = history[0];
  function togglePaused(name: string) {
    approve("");
    pause((names) => (names.includes(name) ? names.filter((n) => n !== name) : [...names, name]));
  }

  useEffect(
    () => () => {
      const job = active.current;
      active.current = undefined;
      reading.current = undefined;
      if (job) stop(job);
    },
    [],
  );
  useEffect(() => {
    if (!list) return;
    const id = setTimeout(() => {
      setList(undefined);
      approve("");
      report("expired");
    }, list.ttlMs);
    return () => clearTimeout(id);
  }, [list]);
  // Observe the first paint opportunity only. Never credit a later tab switch.
  useLayoutEffect(() => {
    const target = reading.current,
      node = display.current;
    if (!target || target.observed || !node?.textContent?.trim()) return;
    target.observed = true;
    if (!visible(node)) return;
    requestAnimationFrame(() => {
      if (reading.current !== target || display.current !== node || !visible(node)) return;
      target.paint = target.now();
      replace((rows) =>
        rows.map((r) => (r.model.id === target.id ? { ...r, times: { ...r.times, render: target.paint } } : r)),
      );
    });
  }, [text, receipt]);
  useLayoutEffect(() => {
    const target = reading.current;
    if (!target || target.id !== newest?.model.id || newest.times.ready !== undefined) return;
    const ready = target.now();
    queueMicrotask(() => {
      if (reading.current === target)
        replace((rows) =>
          rows.map((r) => (r.model.id === target.id ? { ...r, times: { ...r.times, ready } } : r)),
        );
    });
  }, [newest]);
  async function scan() {
    if (active.current) return;
    const job = { abort: new AbortController() };
    active.current = job;
    reading.current = undefined;
    report("scanning");
    setList(undefined);
    approve("");
    pick("");
    const signal = AbortSignal.any([job.abort.signal, AbortSignal.timeout(9500)]);
    try {
      const result = await captureRequest("catalog", signal);
      const data = result.ok ? readPublicList(await result.json()) : undefined;
      signal.throwIfAborted();
      if (active.current !== job) return;
      if (data?.options.length) {
        setList({ ...data, review });
        report("listed");
        focusSelector();
      } else {
        report(data ? "empty" : captureRefusal(result));
        focusNotice();
      }
    } catch {
      if (active.current === job) {
        report(signal.aborted ? "timeout" : "blocked");
        focusNotice();
      }
    } finally {
      if (active.current === job) active.current = undefined;
    }
  }
  async function run() {
    const origin = performance.now(),
      now = () => Math.floor(performance.now() - origin);
    if (active.current || !selected || confirm !== selected.id || suspended || history.length >= 16) return;
    const job = { abort: new AbortController(), token: selected.id };
    const clock: Reading = { id: selected.id, now };
    active.current = job;
    reading.current = clock;
    setList(undefined);
    approve("");
    report("running");
    show("");
    focusCancel();
    const signal = AbortSignal.any([job.abort.signal, AbortSignal.timeout(maxDuration)]);
    try {
      const result = await captureOnce({
        model: selected,
        signal,
        now,
        progress: (value) => {
          if (active.current === job && !signal.aborted) show(value);
        },
      });
      if (active.current !== job) return;
      result.times.render = clock.paint;
      replace((rows) => [result, ...rows]);
      select(0);
      report(result.status);
    } catch {
      if (active.current === job) report("interrupted");
    } finally {
      if (active.current === job) {
        active.current = undefined;
        if (document.activeElement === cancel.current || document.activeElement === document.body) focusNotice();
      }
    }
  }

  return (
    <details data-capture="" className={css.panel}>
      <summary>
        <strong>{c.title}</strong>
      </summary>
      <p>{c.boundary}</p>
      <div className={css.card}>
        <pre lang="zh-CN">{sample.prompt}</pre>
        <p>
          {c.expected} · <code>{'{"left":5}'}</code>
        </p>
        <code>http://127.0.0.1:11434/api/generate</code>
        <p>{c.cap}</p>
        <p>
          JSON · num_predict {outputLimit} · num_ctx {contextLimit} · temperature 0 · think false
        </p>
        <p>{c.files} · response.ndjson + client.json</p>
      </div>
      <p>{c.noInference}</p>
      <div className={css.actions}>
        <button type="button" className={action} data-capture-scan="" onClick={scan} disabled={busy}>
          {c.scan}
        </button>
      </div>
      <div ref={notice} data-capture-status={status ?? ""} role="status" aria-atomic="true" tabIndex={-1}>
        {status && c.state[status]}
        {status === "disabled" && (
          <p>
            <code>FIRST_LLM_WEB_HOST=127.0.0.1 FIRST_LLM_DEVICE_CHECK=1</code>
          </p>
        )}
      </div>
      {list && (
        <>
          <label>
            {c.choose}
            <select
              ref={selector}
              data-capture-model=""
              value={choice}
              onChange={(e) => {
                pick(e.target.value);
                approve("");
              }}
            >
              <option value="">{c.choose}</option>
              {list.options.map((m) => (
                <option key={m.id} value={m.label}>
                  {m.label} · {m.quantization} · {Math.ceil(m.bytes / 1e6)} MB
                  {paused.includes(m.label) ? " · " + c.pause : ""}
                </option>
              ))}
            </select>
          </label>
          {selected && (
            <>
              <p>
                <bdi>{selected.label}</bdi> · Ollama {selected.version} · SHA-256 {selected.digest.slice(0, 12)}…
              </p>
              <button
                type="button"
                className={action}
                data-capture-pause=""
                aria-pressed={suspended}
                onClick={() => togglePaused(choice)}
              >
                {suspended ? c.resume : c.pause}
              </button>
              <label className={css.confirm}>
                <input
                  type="checkbox"
                  data-capture-confirm=""
                  checked={confirm === selected.id}
                  disabled={suspended || history.length >= 16}
                  onChange={(e) => approve(e.target.checked ? selected.id : "")}
                />
                {c.confirm}
              </label>
              <button
                type="button"
                className={action}
                data-capture-run=""
                disabled={suspended || confirm !== selected.id || history.length >= 16}
                onClick={run}
              >
                {c.run}
              </button>
              {history.length >= 16 && (
                <p>
                  {t(
                    "已存 16 份，请先保存并撤销最近一次。",
                    "16 receipts stored. Save and undo the latest first.",
                    "已存 16 份，請先儲存並還原最近一次。",
                    "기록 16개 저장됨. 최근 결과를 저장한 뒤 취소하세요.",
                    "16 件あります。直近の結果を保存して取り消してください。",
                  )}
                </p>
              )}
            </>
          )}
        </>
      )}
      {status === "running" && (
        <button
          type="button"
          className={action}
          data-capture-cancel=""
          ref={cancel}
          onClick={() => {
            if (active.current) stop(active.current);
          }}
        >
          {c.cancel}
        </button>
      )}
      <pre
        className={css.logBody}
        hidden={status === "running" ? !text : !receipt?.answer}
        ref={display}
        data-capture-answer=""
      >
        {status === "running" ? text : receipt?.answer}
      </pre>
      {receipt && status !== "running" && (
        <div data-capture-result={receipt.status} className={css.panel}>
          <label>
            {c.history}
            <select
              data-capture-history=""
              value={index}
              onChange={(e) => {
                reading.current = undefined;
                select(Number(e.target.value));
              }}
            >
              {history.map((r, i) => (
                <option key={r.model.id} value={i}>
                  #{history.length - i} · {r.model.label} · {c.state[r.status]}
                </option>
              ))}
            </select>
          </label>
          <p>
            <strong>{c.state[receipt.status]}</strong> · {receipt.model.label} · Ollama {receipt.model.version} ·{" "}
            {receipt.model.quantization} · SHA-256 {receipt.model.digest.slice(0, 12)}…
          </p>
          {receipt.resident && <p data-capture-resident={receipt.resident}>{c[receipt.resident]}</p>}
          {completed(receipt) && receipt.timing && <ObservationSave key={receipt.model.id} receipt={receipt} />}
          {firstRecovery(receipt, history.slice(index + 1)) && <p data-capture-recovered="">{c.recovery}</p>}
          {!completed(receipt) && (
            <div className={css.note}>
              {["cancelled", "timeout", "interrupted"].includes(receipt.status) && <p>{c.unknownStop}</p>}
              <p>{c.again}</p>
              {!list && (
                <button
                  type="button"
                  data-capture-pause=""
                  disabled={busy}
                  className={action}
                  aria-pressed={paused.includes(receipt.model.label)}
                  onClick={() => togglePaused(receipt.model.label)}
                >
                  {paused.includes(receipt.model.label) ? c.resume : c.pause}
                </button>
              )}
            </div>
          )}
          <p>{c.origin}</p>
          {completed(receipt) && (
            <CaptureTrace
              rows={history
                .flatMap((r, i) =>
                  r.times.end != null &&
                  r.model.digest === receipt.model.digest &&
                  r.model.version === receipt.model.version &&
                  r.model.label === receipt.model.label &&
                  completed(r)
                    ? [
                        {
                          label:
                            "#" +
                            (history.length - i) +
                            " · " +
                            (r.resident ? c[r.resident] + " · " : "") +
                            c.state[r.status],
                          first: r.run?.visible,
                          end: r.times.end,
                          ready: r.times.ready,
                        },
                      ]
                    : [],
                )
                .reverse()}
            />
          )}
          <dl className={css.sourceGrid}>
            {(
              [
                ["click", c.click, 0],
                ["sent", wait.sent, receipt.times.sent],
                ["headers", c.headers, receipt.times.headers],
                ["firstByte", wait.byte, receipt.times.firstByte],
                ["text", wait.text, receipt.run?.visible],
                ["render", c.render, receipt.times.render],
                ["end", c.end, receipt.times.end],
                ["graded", c.graded, receipt.times.graded],
                ["ready", c.ready, receipt.times.ready],
                ["cancelled", c.cancelled, receipt.times.cancelled],
              ] as const
            ).map(([key, label, v]) => (
              <div key={key} className={css.tile}>
                <dt>{label}</dt>
                <dd style={{ margin: 0 }} data-capture-point={key}>
                  {v == null ? "—" : v + " ms"}
                </dd>
              </div>
            ))}
          </dl>
          <p>{c.stages}</p>
          <div className={css.waitFacts}>
            {(["directory", "device", "artifact"] as const).map((key) => (
              <span key={key}>
                {c[key]} <b>{receipt.times[key] == null ? "—" : receipt.times[key] + " ms"}</b>
              </span>
            ))}
          </div>
          {receipt.run && <CapturePauses run={receipt.run} />}
          {!!receipt.bytes.length && (
            <p>
              {c.raw} · {receipt.bytes.length} B
            </p>
          )}
          <div className={css.actions}>
            {!!receipt.bytes.length && (
              <button
                type="button"
                data-capture-log=""
                className={action}
                onClick={() => {
                  try {
                    saveBytes(receipt.bytes);
                  } catch {
                    report("save");
                  }
                }}
              >
                response.ndjson
              </button>
            )}
            {receipt.timing && (
              <button
                type="button"
                data-capture-timing=""
                className={action}
                onClick={() => {
                  try {
                    saveLocal(receipt.timing!, "client.json");
                  } catch {
                    report("save");
                  }
                }}
              >
                client.json
              </button>
            )}
            <button
              type="button"
              className={action}
              data-capture-undo=""
              disabled={busy}
              onClick={() => {
                reading.current = undefined;
                replace((rows) => rows.slice(1));
                select(0);
                show("");
                approve("");
                report("removed");
                focusNotice();
              }}
            >
              {c.undo}
            </button>
          </div>
        </div>
      )}
    </details>
  );
}
