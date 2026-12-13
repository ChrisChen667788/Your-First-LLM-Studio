"use client";
import { useEffect, useState } from "react";
import type { RegressionObservation } from "./upgrade-regression-types";
import { compileRuleInput } from "./PersonalJsonRuleEditor";

type CollectSource =
  | {
      action: "history";
      logId: string;
      itemId: string;
      targetId: string;
      profile?: string;
      thinkingMode?: string;
      run: number;
    }
  | { action: "benchmark"; sessionId: string; pairId: string; side: "baseline" | "candidate" }
  | { action: "compare"; runId: string; targetId: string; prompt: string; output: string };
export async function regressionRequest(body?: object, signal?: AbortSignal) {
  const response = await fetch(
    "/api/benchmarks/regressions",
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal,
        }
      : { cache: "no-store", signal },
  );
  const value = await response.json();
  if (!response.ok) throw new Error(value.error ?? "无法读取错例库。");
  return value;
}
export function UpgradeRegressionControl({
  source,
  initialReason = "",
}: {
  source: CollectSource;
  initialReason?: string;
}) {
  const [reason, setReason] = useState(initialReason),
    [scene, setScene] = useState("给熟人回消息"),
    [group, setGroup] = useState(""),
    [stratum, setStratum] = useState("旧错例"),
    [answer, setAnswer] = useState("");
  const [status, setStatus] = useState(""),
    [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    setStatus("");
    try {
      const data = await regressionRequest({
        ...source,
        reason,
        scenario: scene,
        source: group,
        stratum,
        ...(source.action === "compare" &&
          answer.trim() && { rule: compileRuleInput({ mode: "answer", text: answer }, false) }),
      });
      setStatus(
        (!data.scope ? "已收录，请到新建比较的“待确认归属”中选择项目和题包。" :
          data.active ? "已收录，同项目、同题包系列和场景换模时自动复测。" : "错例已停用，可在新建比较时重新启用。") +
          (data.review ? (data.review.passed ? " 原答复判通过。" : " 原答复判未通过。") : "") +
          " 新推理 0 次。",
      );
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "收录失败。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="my-2 rounded-md border border-white/15 p-2 text-sm">
      <summary className="cursor-pointer text-cyan-200">收录这份原答为回归错例</summary>
      {source.action === "compare" && (
        <div className="mt-2 grid gap-2">
          <p>保存本次 Compare 的输入与原答。下次按单轮文本任务重测，工具与历史对话仅属于原运行。</p>
          <label>
            回归场景{" "}
            <input className="bg-slate-900 p-1" value={scene} onChange={(e) => setScene(e.target.value)} />
          </label>
          <label>
            材料来源（同一材料共用名称）{" "}
            <input className="bg-slate-900 p-1" value={group} onChange={(e) => setGroup(e.target.value)} />
          </label>
          <label>
            分层{" "}
            <input
              className="bg-slate-900 p-1"
              value={stratum}
              onChange={(e) => setStratum(e.target.value)}
            />
          </label>
          <label>
            参考 JSON 对象（可选）{" "}
            <textarea
              className="block bg-slate-900 p-1"
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
            />
          </label>
        </div>
      )}
      <label className="mt-2 block">
        错在哪里{" "}
        <input
          className="ml-1 bg-slate-900 p-1"
          value={reason}
          maxLength={1000}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <button
        className="mt-2 rounded border px-2 py-1 disabled:opacity-50"
        type="button"
        disabled={
          busy ||
          !reason.trim() ||
          (source.action === "compare" && (!group.trim() || !scene.trim() || !stratum.trim()))
        }
        onClick={() => void save()}
      >
        保存原答并加入错例库
      </button>
      {status && <p role="status">{status}</p>}
    </details>
  );
}

export function RegressionOriginals({ id }: { id: string }) {
  const [open, setOpen] = useState(false),
    [rows, setRows] = useState<RegressionObservation[]>([]),
    [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    fetch("/api/benchmarks/regressions?id=" + id, { signal: ctrl.signal, cache: "no-store" })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error);
        if (!ctrl.signal.aborted) {
          setRows(data.observations);
          setError("");
        }
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setError(e.message);
      });
    return () => ctrl.abort();
  }, [open, id]);
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)} className="text-xs">
      <summary className="cursor-pointer text-cyan-200">回看收录时的原答</summary>
      {error && <p role="alert">{error}</p>}
      {rows.map((r) => (
        <div
          className="mt-2 border-t border-white/10 py-2"
          key={JSON.stringify([r.runId, r.targetId, r.round, r.at])}
        >
          <p>
            {r.origin === "compare" ? "Compare" : "Benchmarks"} · {r.targetId} · 第 {r.round} 轮 · {r.reason}
          </p>
          <p className="whitespace-pre-wrap break-words">{r.output}</p>
        </div>
      ))}
    </details>
  );
}
