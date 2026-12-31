import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ConfigReview, InputPair } from "./continuation-types";
import { column, side, type Round, type Bound, type Entry } from "./continuation-matrix";
import { runLocal } from "./continuation-config-client";
import { studyText } from "./continuation-text";
import css from "./Continuation.module.css";

export function ContinuationRun({
  config,
  pair,
  plan,
  active,
  locale,
  keys,
  group,
  entries,
  onDone,
  onBusy,
}: {
  config: ConfigReview;
  pair: InputPair;
  plan: Round[];
  active: boolean;
  locale: string;
  keys: Bound;
  group: string;
  entries: Entry[];
  onDone: (rows: Entry[]) => void;
  onBusy: (run: boolean) => void;
}) {
  const c = studyText(locale),
    t = c.t;
  const [preview, show] = useState<string>(),
    [running, progress] = useState(0),
    [result, set] = useState("");
  const trigger = useRef<HTMLButtonElement>(null),
    confirm = useRef<HTMLButtonElement>(null);
  const control = useRef<AbortController>(),
    mounted = useRef(false);
  const revision = JSON.stringify([keys, group, plan, entries.map((e) => e.id)]);
  const last = useRef(revision);
  const armed = active && preview === revision;
  const valid =
    !!plan.length && config.runnable && !pair.blocked && pair.controlled && entries.length + plan.length <= 128;
  useLayoutEffect(() => {
    last.current = revision;
    mounted.current = active;
    return () => {
      mounted.current = false;
      control.current?.abort();
    };
  }, [active, revision]);
  useEffect(() => {
    if (armed) confirm.current?.focus();
    else if (preview) show(undefined);
  }, [armed, preview]);
  function dismiss() {
    show(undefined);
    trigger.current?.focus();
  }
  async function run() {
    if (!valid || !armed || control.current) return;
    const controller = new AbortController();
    control.current = controller;
    const rows: Entry[] = [];
    onBusy(true);
    set("");
    show(undefined);
    let ended = false;
    try {
      for (const target of plan) {
        controller.signal.throwIfAborted();
        progress(rows.length + 1);
        const cfg = config.sides[side(target.cell)];
        const answer = await runLocal(
          column(target.cell) ? pair.variant : pair.original,
          cfg.model,
          cfg.reserve,
          controller.signal,
          cfg.fingerprint,
        );
        controller.signal.throwIfAborted();
        rows.push({
          ...target,
          key: keys[target.cell],
          id: crypto.randomUUID(),
          answerId: crypto.randomUUID(),
          at: Date.now(),
          group,
          kind: "generation",
          source: "local",
          warm: "unknown",
          prefix: "unknown",
          parallel: "unknown",
          answer,
        });
        if (answer.truncated || answer.proposal) {
          ended = true;
          break;
        }
      }
    } catch {
      ended = true;
    } finally {
      const connected = mounted.current || trigger.current?.isConnected;
      control.current = undefined;
      if (connected) {
        onBusy(false);
        progress(0);
        set((ended ? c.stopReason : c.gen) + " · " + rows.length);
        if (rows.length && last.current === revision) onDone(rows);
        trigger.current?.focus();
      }
    }
  }
  return (
    <section className={css.box} data-run="">
      <button
        type="button"
        className="cc-primary"
        ref={trigger}
        data-run-preview=""
        disabled={!valid || !!running}
        onClick={() => show(revision)}
      >
        {c.preview}
      </button>
      {armed && (
        <div
          className={css.study}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              dismiss();
            }
          }}
        >
          <p>
            {t(
              "仅本机 Ollama，逐次运行。禁用工具、检索和重试。请求失败或答案截断即停。",
              "Local Ollama, sequential. No tools, retrieval or retries. Stop on failure or truncation.",
              "僅本機 Ollama 逐次執行，不用工具、檢索及重試。失敗或截斷即停。",
              "로컬 Ollama 순차 실행. 도구, 검색 및 재시도 없음. 실패나 잘림 시 중지.",
              "ローカル Ollama で順次実行。ツール・検索・再試行なし。失敗や打ち切り時に停止。",
            )}
          </p>
          <ol>
            {plan.map((item) => (
              <li key={item.attempt + item.cell}>
                {item.attempt} · {config.sides[side(item.cell)].model} · {column(item.cell) ? c.alt : c.original}
              </li>
            ))}
          </ol>
          {[pair.original, pair.variant].map((input, i) => (
            <div key={i}>
              <b>{i ? c.alt : c.original}</b>
              <pre>
                {JSON.stringify(
                  input.map(({ role, content }) => ({ role, content })),
                  null,
                  2,
                )}
              </pre>
            </div>
          ))}
          <button type="button" ref={confirm} className="cc-button" data-run-cancel="" onClick={dismiss}>
            {c.cancel}
          </button>
          <button type="button" className="cc-primary" data-run-confirm="" onClick={() => void run()}>
            {c.yesRun} · 1–{plan.length}
          </button>
        </div>
      )}
      {!!running && (
        <button type="button" data-run-stop="" className="cc-button" onClick={() => control.current?.abort()}>
          {c.stop} · {running}/{plan.length}
        </button>
      )}
      <span role="status">{result}</span>
    </section>
  );
}
