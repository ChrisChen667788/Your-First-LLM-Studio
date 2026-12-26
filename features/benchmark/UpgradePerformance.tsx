import type { AgentBenchmarkResult } from "@/lib/agent/types";
import { estimateUpgradePerformance } from "./upgrade-performance";

export function UpgradePerformance({ results, callsPerTarget, isEnglish = false, mode = "pilot" }: {
  results: AgentBenchmarkResult[]; callsPerTarget: number; isEnglish?: boolean; mode?: "pilot" | "evaluation";
}) {
  const t = (en: string, zh: string) => isEnglish ? en : zh;
  const fmt = (value: number | null | undefined, unit: string, scale = 1) =>
    value == null ? t("Unmeasured", "未测") : (value / scale).toLocaleString(isEnglish ? "en" : "zh-CN", { maximumFractionDigits: 2 }) + " " + unit;
  return <div className="space-y-3">
    {mode === "pilot" && <p className="text-sm text-slate-400">{t("One serial batch per model. Estimated time uses 0.75× to 1.5× observed response durations for similarly sized questions, plus measured preparation once. Longer answers can exceed this range.", "每个模型串行执行一批。预算按相近长度题目的实测响应耗时乘 0.75 至 1.5，再加一次已测的准备耗时。长答案可能超出此范围。")}</p>}
    {results.map(result => {
      const p = estimateUpgradePerformance(result, callsPerTarget);
      const partial = mode === "evaluation" && result.samples.length !== callsPerTarget;
      const labels = [
        [t("Total / active parameters", "总参数 / 激活参数"), [p.totalParameters, p.activeParameters].map(n => fmt(n, "B", 1e9)).join(" / ")],
        [t("Weight files / MLX allocator peak", "权重文件大小 / MLX 分配器峰值"), [p.weightFileBytes, p.peakMlxBytes].map(n => fmt(n, "MiB", 2 ** 20)).join(" / ")],
        [t("Cold load / total preparation", "冷加载 / 准备总耗时"), (result.loadEvidence?.state === "resident" ? t("Already resident", "已驻留") : fmt(result.loadEvidence?.coldLoadMs, "s", 1000)) + " / " + fmt(p.preparationMs, "s", 1000)],
        [t("Latest run averages · first visible text / client response", "本次成功均值 · 首个可见字 / 客户端整题耗时"), [p.meanVisibleMs, p.meanResponseMs].map(n => fmt(n, "ms")).join(" / ")],
        [t("Native decoding rate", "运行时原生解码速率"), fmt(p.nativeDecodeTps, "tokens/s")],
      ];
      return <article key={result.targetId} className="space-y-2">
        <h4 className="font-medium">{result.targetLabel}</h4>
        <div className="text-xs text-slate-300">{t("Cumulative successes / failures / not dispatched", "累计成功 / 失败 / 未派发")} {p.succeeded} / {p.failed} / {p.skipped}{p.unknown > 0 && (t(" · Dispatch unknown ", " · 派发未核实 ") + p.unknown)} · {t("samples", "共")} {p.measured} {isEnglish ? "" : "条"}{p.oom > 0 && t(" · Out of memory", " · 内存不足")}</div>
        <dl className="grid gap-1 text-sm sm:grid-cols-2">{labels.map(([label, value]) => <div key={label}><dt className="text-slate-400">{label}</dt><dd>{value}</dd></div>)}</dl>
        {mode === "pilot" ? <p className="text-sm">{t("Budget for", "计划")} {callsPerTarget} {t("calls", "次调用")} · {p.budgetMs ? p.budgetMs.map(n => fmt(n, "s", 1000)).join(" – ") : t("Insufficient evidence", "证据不足")}{p.budgetMs && p.preparationMs == null ? t(" (request time only; load state unknown)", "（仅请求耗时，加载状态未知）") : ""}</p> :
          <p className="text-sm tabular-nums">
            {t("Cumulative request waits", "累计请求等待")} · {t("Success", "成功")} {p.succeeded ? fmt(p.successfulRequestMs, "ms") : "—"}
            {" · "}{t("Failure", "失败")} {p.failed || p.unknown || partial ? fmt(p.failedRequestMs, "ms") : "—"}
            {" · "}{t("Total", "合计")} {partial || p.unknown ? t("Unknown", "未知") : p.succeeded || p.failed ? fmt(p.attemptedRequestMs, "ms") : "—"}
          </p>}
      </article>;
    })}
  </div>;
}
