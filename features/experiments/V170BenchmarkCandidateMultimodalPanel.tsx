"use client";

import { versionText, VersionSource } from "./VersionPanelText";
import { useCallback, useEffect, useState } from "react";

type Payload = {
  ok: boolean;
  localStatus: "pass" | "hold";
  candidatePromotionStatus: "pass" | "hold" | "evidence-needed";
  multimodalExecutionStatus: "pass" | "hold";
  productionStatus: "hold";
  totals: { slices: 15; passed: number; held: number };
  baseline: null | { runId: string; targetLabel: string; totalSamples: number };
  candidate: null | { runId: string; targetLabel: string; scoredSamples: number };
  candidateTarget: null | { label: string; modalities: string[] };
  multimodalProtocols: Array<{
    id: string;
    label: string;
    adapterStatus: "pass" | "hold";
    executionStatus: "ready" | "hold";
    blockers: string[];
  }>;
  blockers: string[];
  disclosure: string;
  error?: string;
};

export function V170BenchmarkCandidateMultimodalPanel({ locale }: { locale: string }) {
  const { tr, term } = versionText(locale);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (record = false) => {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/experiments/v170-benchmark-candidate-multimodal", {
        method: record ? "POST" : "GET",
        headers: record ? { "content-type": "application/json" } : undefined,
        body: record ? "{}" : undefined,
        cache: "no-store",
      });
      const body = (await response.json()) as Payload & { evidence?: Payload };
      if (!response.ok && response.status !== 422) {
        throw new Error(body.error || "Candidate gate request failed.");
      }
      setPayload(body.evidence || body);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Candidate gate request failed.");
    } finally {
      setPending(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="min-w-0 border border-sky-300/20 bg-slate-950/75 p-4 backdrop-blur">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase text-sky-300">V1.7.0</p>
          <h2 className="mt-2 text-xl font-semibold text-white">
            {tr(
              "候选模型与官方多模态评测",
              "Candidates and official multimodal tests",
              "候選模型與官方多模態評測",
              "후보 모델과 공식 멀티모달 평가",
              "候補モデルと公式マルチモーダル評価",
            )}
          </h2>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-400">
            {tr(
              "第二次运行必须更换模型或适配器。官方素材、原生图像和视频执行需要各自的实测记录。",
              "Choose a different model or adapter for the second run. Official assets and native image and video execution need separate records.",
              "第二次執行必須更換模型或適配器。官方素材、原生圖像和影片執行需要各自的實測記錄。",
              "두 번째 실행에는 다른 모델 또는 어댑터가 필요합니다. 공식 자료, 이미지 및 동영상 실행은 각각 실측 기록이 필요합니다.",
              "2 回目は別のモデルまたはアダプターを選択します。公式素材、画像、動画の実行にはそれぞれ実測記録が必要です。",
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={pending}
          className="shrink-0 border border-sky-300/25 bg-sky-400/10 px-4 py-2 text-sm font-semibold text-sky-50 hover:bg-sky-400/20 disabled:opacity-60"
        >
          {pending
            ? tr("验收中…", "Checking…", "驗收中…", "검증 중…", "検証中…")
            : tr("记录 15 项检查", "Record 15 checks", "記錄 15 項檢查", "검사 15개 기록", "15 項目を記録")}
        </button>
      </div>

      {error ? (
        <VersionSource locale={locale} problem>
          {error}
        </VersionSource>
      ) : null}

      <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
        {[
          ["LOCAL GATE", payload ? `${payload.totals.passed}/15` : "NOT RUN"],
          [
            "BASELINE",
            payload?.baseline ? `${payload.baseline.targetLabel} · ${payload.baseline.totalSamples}` : "--",
          ],
          ["CANDIDATE", payload?.candidatePromotionStatus || "evidence-needed"],
          ["MULTIMODAL", payload?.multimodalExecutionStatus || "hold"],
          ["PRODUCTION", payload?.productionStatus || "hold"],
        ].map(([label, value]) => (
          <article key={label} className="min-w-0 border border-white/10 bg-black/25 p-3">
            <p className="text-[10px] uppercase text-slate-500">{term(String(label))}</p>
            <p className="mt-1 break-words text-sm font-semibold text-white">{term(String(value))}</p>
          </article>
        ))}
      </div>

      <div className="mt-3 grid min-w-0 gap-3 md:grid-cols-2">
        <article className="min-w-0 border border-white/10 bg-black/25 p-3">
          <p className="text-[10px] uppercase text-slate-500">{term("Candidate binding")}</p>
          <p className="mt-2 text-sm font-semibold text-sky-100">
            {payload?.candidate
              ? `${payload.candidate.targetLabel} · ${payload.candidate.scoredSamples}/500`
              : tr(
                  "需要第二个完成评测的候选模型",
                  "A second completed candidate is required",
                  "需要第二個完成評測的候選模型",
                  "평가를 완료한 두 번째 후보가 필요합니다",
                  "評価済みの別の候補が必要です",
                )}
          </p>
          <p className="mt-2 text-xs leading-5 text-slate-400">
            {tr(
              "仅更改运行编号无法通过检查。",
              "Changing only the run ID will fail this check.",
              "僅更改執行編號無法通過檢查。",
              "실행 ID만 변경하면 통과할 수 없습니다.",
              "実行 ID だけを変更しても合格できません。",
            )}
          </p>
        </article>
        <article className="min-w-0 border border-white/10 bg-black/25 p-3">
          <p className="text-[10px] uppercase text-slate-500">{term("Official multimodal execution")}</p>
          <p className="mt-2 text-sm font-semibold text-amber-100">
            {payload?.candidateTarget
              ? `${payload.candidateTarget.label} · ${payload.candidateTarget.modalities.join(" / ")}`
              : "--"}
          </p>
          <VersionSource locale={locale}>
            {payload?.multimodalProtocols.find((protocol) => protocol.executionStatus === "hold")?.blockers[0] ||
              payload?.disclosure ||
              "--"}
          </VersionSource>
        </article>
      </div>

      <div className="mt-4 flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3 text-xs text-slate-400">
        <span>
          {payload?.blockers.length || 0} {term("active blockers")}
        </span>
        <span className="text-amber-200">{term("PRODUCTION HOLD")}</span>
      </div>
    </section>
  );
}
