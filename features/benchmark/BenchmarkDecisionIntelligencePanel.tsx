"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { Math500ItemReview } from "./Math500ItemReview";
import type { BenchmarkDecisionIntelligence } from "@/features/benchmark/decision-intelligence-contracts";

function statusTone(status: string) {
  if (status === "pass" || status === "stable") return "text-emerald-200";
  if (status === "critical" || status === "hold") return "text-rose-200";
  return "text-amber-200";
}

export function BenchmarkDecisionIntelligencePanel({
  isEnglish,
}: {
  isEnglish: boolean;
}) {
  const [model, setModel] = useState<BenchmarkDecisionIntelligence | null>(null);
  const [baselineRunId, setBaselineRunId] = useState("");
  const [candidateRunId, setCandidateRunId] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const active = useRef<AbortController | null>(null);
  const load = useCallback(async (baseline = "", candidate = "") => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setError("");
    try {
      const query = new URLSearchParams({ view: "review" });
      if (baseline) query.set("baselineRunId", baseline);
      if (candidate) query.set("candidateRunId", candidate);
      const response = await fetch(
        `/api/benchmarks/decision-intelligence${query.size ? `?${query}` : ""}`,
        { cache: "no-store", signal: controller.signal },
      );
      const body = (await response.json()) as BenchmarkDecisionIntelligence & {
        error?: string;
      };
      if (!response.ok) throw new Error(body.error || "Decision analysis failed.");
      if (controller.signal.aborted) return;
      setModel(body);
      setBaselineRunId(body.itemReview?.baseline.runId || body.baseline?.runId || "");
      setCandidateRunId(body.itemReview?.candidate?.runId || "");
    } catch (caught) {
      if (controller.signal.aborted) return;
      setError(caught instanceof Error ? caught.message : "Decision analysis failed.");
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }, []);

  useEffect(() => {
    void load("", "");
    return () => active.current?.abort();
  }, [load]);

  const current = !pending && !error ? model : null;
  const runs = model?.reviewRuns ?? model?.eligibleRuns ?? [];
  const selected = current && runs.find(run => run.runId === baselineRunId);
  const selectedCandidate = current && runs.find(run => run.runId === candidateRunId);
  const counts = (run: (typeof runs)[number]) => isEnglish
    ? `Recorded ${run.samples}/500 · Scored ${run.scored}`
    : `已记录 ${run.samples}/500 · 已判分 ${run.scored}`;
  const audit = current?.audit;
  const comparison = current?.comparison;
  const risks = audit?.cohortRisks.filter((entry) => entry.risk !== "stable") || [];

  return (
    <section id="math500-item-review" className="scroll-mt-20 min-w-0 border border-fuchsia-300/20 bg-slate-950/75 p-4 backdrop-blur">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase text-fuchsia-300">
            MATH-500 · {isEnglish ? "SAVED RUNS" : "历史运行"}
          </p>
          <h2 className="mt-2 text-xl font-semibold text-white">
            {isEnglish ? "MATH-500 item comparison" : "MATH-500 逐题对照"}
          </h2>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-400">
            {isEnglish
              ? "Compare two saved runs by item ID. Review answers without calling a model."
              : "按题号核对两次运行的题面、参考答案和评分规则。点开题号可读原答，无需调用模型。"}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(baselineRunId, candidateRunId)}
          disabled={pending}
          className="shrink-0 border border-fuchsia-300/25 bg-fuchsia-400/10 px-4 py-2 text-sm font-semibold text-fuchsia-50 hover:bg-fuchsia-400/20 disabled:opacity-60"
        >
          {pending ? (isEnglish ? "Analyzing..." : "分析中...") : isEnglish ? "Refresh" : "刷新对照"}
        </button>
      </div>

      {error ? (
        <p className="mt-4 border border-rose-300/20 bg-rose-400/10 px-3 py-2 text-sm text-rose-100">
          {error}
        </p>
      ) : null}

      {!runs.length && !pending && !error && <p className="mt-3 text-sm text-slate-300">
        {isEnglish ? "Complete a MATH-500 run above to review your answers." : "尚无可复核的 MATH-500 答卷。请先在上方执行一次正式评测。"}
      </p>}
      {!!runs.length && <>
      <div className="mt-4 grid min-w-0 gap-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <label className="min-w-0 border border-white/10 bg-black/25 p-3 text-xs text-slate-400">
          <span className="block uppercase text-slate-500">{isEnglish ? "Baseline run" : "基准运行"}</span>
          <select
            value={baselineRunId}
            onChange={(event) => {
              const next = event.target.value;
              setBaselineRunId(next);
              if (candidateRunId === next) setCandidateRunId("");
              void load(next, candidateRunId === next ? "" : candidateRunId);
            }}
            className="mt-2 w-full min-w-0 bg-slate-950 px-2 py-2 text-sm text-white"
          >
            {runs.map((run) => (
              <option key={run.runId} value={run.runId}>
                {run.resolvedModel} · {run.runId}
              </option>
            ))}
          </select>
          {selected && <span className="mt-2 block break-words leading-5">{counts(selected)}{!selected.scored && (isEnglish ? " · Accuracy —" : " · 正确率 —")}</span>}
        </label>
        <label className="min-w-0 border border-white/10 bg-black/25 p-3 text-xs text-slate-400">
          <span className="block uppercase text-slate-500">{isEnglish ? "Candidate run" : "候选运行"}</span>
          <select
            value={candidateRunId}
            onChange={(event) => {
              const next = event.target.value;
              setCandidateRunId(next);
              void load(baselineRunId, next);
            }}
            className="mt-2 w-full min-w-0 bg-slate-950 px-2 py-2 text-sm text-white"
          >
            <option value="">{isEnglish ? "Review baseline only" : "仅复核基准"}</option>
            {runs
              .filter((run) => run.runId !== baselineRunId)
              .map((run) => (
                <option key={run.runId} value={run.runId}>
                  {run.resolvedModel} · {run.runId}
                </option>
              ))}
          </select>
          {selectedCandidate && <span className="mt-2 block break-words leading-5">{counts(selectedCandidate)}</span>}
        </label>
        <div className="min-w-48 border border-white/10 bg-black/25 p-3">
          <p className="text-[10px] uppercase text-slate-500">{isEnglish ? "Paired statistics" : "配对统计"}</p>
          <p className={`mt-2 text-sm font-semibold uppercase ${statusTone(comparison?.promotionDecision || "evidence-needed")}`}>
            {pending ? "…" : isEnglish ? comparison?.promotionDecision || "evidence-needed" :
              comparison?.promotionDecision === "pass" ? "通过本机配对检查" : comparison?.promotionDecision === "hold" ? "暂缓" : "证据不足"}
          </p>
          <p className="mt-1 text-xs text-slate-500">{isEnglish ? "Margin −2 pp · p95 +20%" : "质量容差 2 个百分点 · P95 增幅 ≤ 20%"}</p>
        </div>
      </div>

      {runs.length === 1 && <p className="mt-3 text-sm text-slate-300">{isEnglish ? "A second run is needed to compare." : "仅有一次运行。再完成一次后可对照改对和退步的题目。"}</p>}
      {comparison?.candidateRunId && <p className="mt-3 text-sm leading-6 text-slate-300">
        {isEnglish ? "Matched" : "可比题目"} {comparison.sharedSamples}/500
        {" · "}{isEnglish ? "Accuracy change" : "配对正确率变化"} {comparison.deltaPct === null ? "—" : comparison.deltaPct + " pp"}
        {" · "}{isEnglish ? "95% interval" : "95% 区间"} {comparison.deltaConfidence95 ?
          "[" + comparison.deltaConfidence95.low + ", " + comparison.deltaConfidence95.high + "] pp" : "—"}
        {" · "}{isEnglish ? "P95 latency change" : "P95 耗时变化"} {comparison.latencyP95RegressionPct === null ? "—" : comparison.latencyP95RegressionPct + "%"}
      </p>}
      {current?.itemReview && <Math500ItemReview key={current.itemReview.digest} review={current.itemReview} en={isEnglish} />}
      </>}
      {current?.audit && <>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {[
          [isEnglish ? "Baseline accuracy · scored only" : "基准正确率 · 仅计已判分题",
            current.baseline && selected?.scored ? `${current.baseline.accuracy}% · n = ${selected.scored}` : "—"],
          ["EXTRACTION", audit ? `${audit.extractionCoveragePct}%` : "--"],
          ["REVIEW QUEUE", audit ? `${audit.reviewQueue.length}/24` : "--"],
          ["DETECTABLE EFFECT", model?.power ? `${model.power.detectableEffectAtAvailableSamplesPct} pp` : "--"],
        ].map(([label, value]) => (
          <article key={label} className="min-w-0 border border-white/10 bg-black/25 p-3">
            <p className="text-[10px] uppercase text-slate-500">{label}</p>
            <p className="mt-1 break-words text-sm font-semibold text-white">{value}</p>
          </article>
        ))}
      </div>

      <div className="mt-3 grid min-w-0 gap-3 xl:grid-cols-[0.9fr_1.1fr]">
        <article className="min-w-0 border border-white/10 bg-black/25 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white">
              {isEnglish ? "Error taxonomy" : "错误分类"}
            </h3>
            <span className="text-[10px] uppercase text-slate-500">
              {audit?.accountedSamples} {isEnglish ? "recorded" : "条记录"}
            </span>
          </div>
          <div className="mt-3 space-y-2">
            {audit?.errorTaxonomy.map((entry) => (
              <div key={entry.key}>
                <div className="flex min-w-0 items-center justify-between gap-3 text-xs">
                  <span className="min-w-0 break-words text-slate-300">{entry.key}</span>
                  <span className="shrink-0 font-mono text-slate-200">{entry.count} · {entry.pct}%</span>
                </div>
                <div className="mt-1 h-1 bg-white/10">
                  <div className="h-full bg-fuchsia-300" style={{ width: `${entry.pct}%` }} />
                </div>
              </div>
            ))}
          </div>
        </article>

        <article className="min-w-0 border border-white/10 bg-black/25 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white">
              {isEnglish ? "Confidence-aware risk cohorts" : "置信区间风险 cohort"}
            </h3>
            <span className="text-[10px] uppercase text-slate-500">{risks.length} watch / critical</span>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {risks.map((entry) => (
              <div key={`${entry.kind}-${entry.key}`} className="min-w-0 border border-white/10 px-3 py-2">
                <div className="flex min-w-0 items-center justify-between gap-2 text-xs">
                  <span className="min-w-0 break-words text-slate-300">{entry.key}</span>
                  <span className={`shrink-0 uppercase ${statusTone(entry.risk)}`}>{entry.risk}</span>
                </div>
                <p className="mt-1 font-mono text-xs text-white">
                  {entry.accuracy}% · {entry.deltaFromOverallPct > 0 ? "+" : ""}{entry.deltaFromOverallPct} pp
                </p>
                <p className="mt-1 text-[10px] text-slate-500">
                  Wilson {entry.confidence.low}%–{entry.confidence.high}% · {entry.correct}/{entry.total}
                </p>
              </div>
            ))}
          </div>
        </article>
      </div>

      <div className="mt-3 grid min-w-0 gap-3 xl:grid-cols-[0.75fr_1.25fr]">
        <article className="min-w-0 border border-white/10 bg-black/25 p-3">
          <h3 className="text-sm font-semibold text-white">
            {isEnglish ? "Power plan" : "统计功效规划"}
          </h3>
          <div className="mt-3 space-y-2">
            {model?.power?.targets.map((target) => (
              <div key={target.effectPct} className="flex min-w-0 items-center justify-between gap-3 border border-white/10 px-3 py-2 text-xs">
                <span className="text-slate-300">Detect {target.effectPct} pp</span>
                <span className={target.sufficientlyPowered ? "text-emerald-200" : "text-amber-200"}>
                  {target.requiredSamplesPerRun}/run · {target.sufficientlyPowered ? "READY" : "MORE DATA"}
                </span>
              </div>
            ))}
          </div>
        </article>

        <article className="min-w-0 border border-white/10 bg-black/25 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white">
              {isEnglish ? "Priority review queue" : "优先复核队列"}
            </h3>
            <span className="text-[10px] uppercase text-slate-500">
              latency &gt; {audit?.latencyOutliers.thresholdMs || 0} ms · tokens &gt; {audit?.tokenOutliers.thresholdTokens || 0}
            </span>
          </div>
          <div className="mt-3 grid gap-2 lg:grid-cols-2">
            {audit?.reviewQueue.slice(0, 6).map((item) => (
              <div key={item.itemId} className="min-w-0 border border-white/10 px-3 py-2">
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-[10px] uppercase">
                  <span className="text-fuchsia-200">{item.subject} · L{item.level}</span>
                  <span className="text-amber-200">{item.errorClass}</span>
                </div>
                <p className="mt-1 break-all font-mono text-[10px] text-slate-500">{item.itemId}</p>
                <p className="mt-2 break-words text-xs text-slate-300">P: {item.predictionPreview}</p>
                <p className="mt-1 break-words text-xs text-slate-500">G: {item.expectedPreview}</p>
              </div>
            ))}
          </div>
        </article>
      </div>

      <div className="mt-4 flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3 text-xs text-slate-400">
        <span className="min-w-0 break-all">DIGEST {model?.decisionDigest || "--"}</span>
        <span className="text-amber-200">PRODUCTION HOLD</span>
      </div>
      </>}
    </section>
  );
}
