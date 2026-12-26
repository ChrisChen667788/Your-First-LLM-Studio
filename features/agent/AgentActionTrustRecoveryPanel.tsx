"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale } from "@/components/layout/LocaleProvider";

type Evidence = {
  localStatus: "pass" | "hold";
  productionStatus: "hold";
  checks: Record<string, boolean>;
  summary: { shadowPassingRuns: number; duplicateSideEffects: number; replayReceiptId: string | null; stateDiffReceiptId: string | null };
  blockers: string[];
  error?: string;
};

export function AgentActionTrustRecoveryPanel() {
  const { locale } = useLocale();
  const en = locale.startsWith("en");
  const [evidence, setEvidence] = useState<Evidence | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async (run = false) => {
    setPending(true); setError("");
    try {
      const response = await fetch("/api/agent/action-trust-recovery", { method: run ? "POST" : "GET", headers: run ? { "content-type": "application/json" } : undefined, body: run ? "{}" : undefined, cache: "no-store" });
      const payload = (await response.json()) as Evidence & { evidence?: Evidence; error?: string };
      if (!response.ok && response.status !== 422) throw new Error(payload.error || "Action trust evidence request failed.");
      setEvidence(payload.evidence || payload);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Action trust evidence request failed."); }
    finally { setPending(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const checks: Record<string, string> = {
    protectedActionInterrupted: "待授权操作已暂停",
    noDuplicateSideEffects: "无重复执行",
    replayForkOmitsSideEffects: "回放未写入",
    breakpointStateDiffPassed: "断点状态一致",
  };
  return (
    <details className="border-b border-white/10 px-5 py-2.5 text-xs text-slate-300">
      <summary className="cursor-pointer">{en ? "Tool recovery checks" : "工具中断与恢复检查"}</summary>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p>{en ? "Simulated actions only. Production approval pending." : "仅回放模拟操作。生产环境尚未通过验收。"}</p>
        <button type="button" disabled={pending} onClick={() => void load(true)}
          className="rounded-lg border border-cyan-300/20 bg-cyan-300/10 px-3 py-2 text-cyan-100 disabled:opacity-50">
          {pending ? (en ? "Checking…" : "检查中…") : (en ? "Run simulation" : "运行模拟检查")}
        </button>
      </div>
      {error && <p role="alert" className="mt-2 text-rose-100">{error}</p>}
      {evidence && (
        <div className="mt-2 space-y-2">
          <p className="font-medium">
            {evidence.localStatus === "pass" ? (en ? "Local checks passed" : "本机检查通过") : (en ? "Local checks pending" : "本机检查未通过")}
          </p>
          <ul className="flex flex-wrap gap-3">
            {Object.entries(evidence.checks).map(([label, passed]) => (
              <li key={label} className={passed ? "text-emerald-100" : "text-amber-100"}>
                {en ? label : checks[label] || label} · {passed ? (en ? "Pass" : "通过") : (en ? "Pending" : "待核对")}
              </li>
            ))}
          </ul>
          <p>
            {en ? "Simulations passed" : "模拟通过"} {evidence.summary.shadowPassingRuns}
            {" · "}{en ? "Duplicate effects" : "重复执行"} {evidence.summary.duplicateSideEffects}
            {" · "}{en ? "Replay" : "回放记录"} {evidence.summary.replayReceiptId ? (en ? "found" : "已关联") : (en ? "missing" : "缺失")}
            {" · "}{en ? "State diff" : "状态差异"} {evidence.summary.stateDiffReceiptId ? (en ? "found" : "已关联") : (en ? "missing" : "缺失")}
          </p>
          {evidence.blockers.length > 0 && (
            <details>
              <summary className="cursor-pointer">{en ? "Pending checks" : "查看未通过项"}</summary>
              {evidence.blockers.map((item) => <p key={item} className="mt-2 break-words text-amber-100">{item}</p>)}
            </details>
          )}
        </div>
      )}
    </details>
  );
}
