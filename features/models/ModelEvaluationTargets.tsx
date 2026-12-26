"use client";

import Link from "next/link";
import { UpgradeCandidateLink } from "@/features/benchmark/UpgradeCandidateLink";
import { useEvaluationTargets } from "@/features/benchmark/use-evaluation-targets";

export function ModelEvaluationTargets({ isEnglish }: { isEnglish: boolean }) {
  const { targets, loaded, error, refresh } = useEvaluationTargets();
  const localTargets = targets.filter((target) => target.execution === "local");
  return (
    <section className="rounded-2xl border border-emerald-300/20 bg-slate-950/70 p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-white">{isEnglish ? "Evaluate a local model" : "本地模型"}</h2>
        <button type="button" onClick={refresh} className="text-sm text-emerald-200">{isEnglish ? "Refresh models" : "刷新模型"}</button>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-amber-200">{isEnglish ? "Could not load the model list. Refresh to retry." : "无法读取模型列表，请刷新重试。"}</p>}
      {!loaded && !error && <p>{isEnglish ? "Loading model targets…" : "正在读取模型目录…"}</p>}
      {loaded && !error && !localTargets.length && <p>{isEnglish ? "No local targets registered." : "暂无本地模型。请安装模型后刷新列表。"}</p>}
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {localTargets.map((target) => (
          <li key={target.id} className="min-w-0 rounded-xl border border-white/10 px-3 py-2 hover:border-emerald-300/60">
            <Link className="block" href={{ pathname: "/benchmarks", query: { targetId: target.id } }}>
              <span className="block break-words font-medium text-emerald-100">{target.label}</span>
              <span className="block break-all text-xs text-slate-400">{target.modelDefault} · {target.providerLabel}{target.quantizationLabel && ` · ${target.quantizationLabel}`}</span>
              <span className="text-sm text-emerald-200">{isEnglish ? "Choose a task pack" : "选择任务包"}</span>
            </Link>
            <UpgradeCandidateLink from="models" target={target} english={isEnglish} />
          </li>
        ))}
      </ul>
    </section>
  );
}
