"use client";

import { versionText, VersionSource } from "./VersionPanelText";
import { useCallback, useEffect, useState } from "react";

type Payload = {
  ok: boolean;
  localStatus: "pass" | "hold" | "evidence-needed";
  candidatePromotionStatus: "pass" | "hold" | "evidence-needed";
  productionStatus: "hold";
  latest: null | {
    totals: { slices: 15; passed: number; held: number };
    evidenceDigest: string;
  };
  decisionIntelligence: {
    baseline: null | { accuracy: number; samples: number; runId: string };
    audit: null | {
      accountedSamples: number;
      extractionCoveragePct: number;
      reviewQueue: unknown[];
    };
    power: null | { detectableEffectAtAvailableSamplesPct: number };
    comparison: null | {
      candidateRunId: string | null;
      promotionDecision: string;
      blockers: string[];
    };
    eligibleRuns: unknown[];
  };
  error?: string;
};

export function V166BenchmarkDecisionPanel({ locale }: { locale: string }) {
  const { tr, term } = versionText(locale);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (runAcceptance = false) => {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/experiments/v166-benchmark-decision-intelligence", {
        method: runAcceptance ? "POST" : "GET",
        headers: runAcceptance ? { "content-type": "application/json" } : undefined,
        body: runAcceptance ? "{}" : undefined,
        cache: "no-store",
      });
      const body = (await response.json()) as Payload & { evidence?: Payload };
      if (!response.ok && response.status !== 422) {
        throw new Error(body.error || "Decision acceptance failed.");
      }
      setPayload(body.evidence || body);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Decision acceptance failed.");
    } finally {
      setPending(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const decision = payload?.decisionIntelligence;
  const comparison = decision?.comparison;

  return (
    <section className="min-w-0 border border-fuchsia-300/20 bg-slate-950/75 p-4 backdrop-blur">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase text-fuchsia-300">V1.6.6</p>
          <h2 className="mt-2 text-xl font-semibold text-white">
            {tr(
              "模型替换依据",
              "Model replacement evidence",
              "模型替換依據",
              "모델 교체 근거",
              "モデル変更の判断材料",
            )}
          </h2>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-400">
            {tr(
              "逐题核对错误类型、分组风险、异常值处理、统计功效和候选配对条件。",
              "Review errors, group risks, outliers, statistical power and pairing criteria per task.",
              "逐題核對錯誤類型、分組風險、異常值處理、統計功效和候選配對條件。",
              "문항별 오류, 그룹별 위험, 이상치 처리, 검정력 및 비교 조건을 검토합니다.",
              "問題別のエラー、群別のリスク、外れ値の扱い、検出力、ペア条件を確認します。",
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={pending}
          className="shrink-0 border border-fuchsia-300/25 bg-fuchsia-400/10 px-4 py-2 text-sm font-semibold text-fuchsia-50 hover:bg-fuchsia-400/20 disabled:opacity-60"
        >
          {pending
            ? tr("验收中…", "Checking…", "驗收中…", "검증 중…", "検証中…")
            : tr("运行 15 项检查", "Run 15 checks", "執行 15 項檢查", "검사 15개 실행", "15 項目を検証")}
        </button>
      </div>

      {error ? (
        <VersionSource locale={locale} problem>
          {error}
        </VersionSource>
      ) : null}

      <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
        {[
          ["LOCAL GATE", payload?.latest ? `${payload.latest.totals.passed}/15` : "NOT RUN"],
          [
            "BASELINE",
            decision?.baseline ? `${decision.baseline.accuracy}% · ${decision.baseline.samples}` : "--",
          ],
          ["AUDIT", decision?.audit ? `${decision.audit.accountedSamples}/500` : "--"],
          ["POWER MDE", decision?.power ? `${decision.power.detectableEffectAtAvailableSamplesPct} pp` : "--"],
          ["CANDIDATE", payload?.candidatePromotionStatus || "evidence-needed"],
        ].map(([label, value]) => (
          <article key={label} className="min-w-0 border border-white/10 bg-black/25 p-3">
            <p className="text-[10px] uppercase text-slate-500">{term(String(label))}</p>
            <p className="mt-1 break-words text-sm font-semibold text-white">{term(String(value))}</p>
          </article>
        ))}
      </div>

      <div className="mt-3 grid min-w-0 gap-3 md:grid-cols-2">
        <article className="min-w-0 border border-white/10 bg-black/25 p-3">
          <p className="text-[10px] uppercase text-slate-500">{term("Audit readiness")}</p>
          <p className="mt-2 text-sm font-semibold text-emerald-100">
            {decision?.audit?.extractionCoveragePct ?? 0} {term("% extraction ·")}{" "}
            {decision?.audit?.reviewQueue.length || 0} {term("queued")}
          </p>
          <p className="mt-2 text-xs leading-5 text-slate-400">
            {tr(
              "已完成分类，原始预测保持不变。",
              "Classification complete. Original predictions are unchanged.",
              "已完成分類，原始預測保持不變。",
              "분류가 완료되었습니다. 원본 예측은 유지됩니다.",
              "分類が完了しました。元の予測は保持されます。",
            )}
          </p>
        </article>
        <article className="min-w-0 border border-white/10 bg-black/25 p-3">
          <p className="text-[10px] uppercase text-slate-500">{term("Candidate promotion")}</p>
          <p className="mt-2 text-sm font-semibold uppercase text-amber-200">
            {term(String(comparison?.promotionDecision || "evidence-needed"))}
          </p>
          {comparison?.blockers[0] ? (
            <VersionSource locale={locale} blocker>
              {comparison.blockers[0]}
            </VersionSource>
          ) : (
            comparison && (
              <p className="mt-2 text-xs text-slate-400">
                {tr(
                  "没有阻止对比的问题。",
                  "No comparison blockers.",
                  "沒有阻止對比的問題。",
                  "비교를 차단하는 문제가 없습니다.",
                  "比較を妨げる問題はありません。",
                )}
              </p>
            )
          )}
        </article>
      </div>

      <div className="mt-4 flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3 text-xs text-slate-400">
        <span>
          {decision?.eligibleRuns.length || 0} {term("distinct complete run id")}
        </span>
        <span className="text-amber-200">{term("PRODUCTION HOLD")}</span>
      </div>
    </section>
  );
}
