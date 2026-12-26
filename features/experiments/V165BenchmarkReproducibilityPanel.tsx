"use client";

import { versionText, VersionSource } from "./VersionPanelText";
import { useCallback, useEffect, useState } from "react";

type Payload = {
  ok: boolean;
  localStatus: "pass" | "hold" | "evidence-needed";
  productionStatus: "hold";
  latest: null | {
    totals: { slices: 15; passed: number; held: number };
    evidenceDigest: string;
  };
  reproducibility: {
    analysis: null | {
      accuracy: number | null;
      confidence: null | { low: number; high: number };
      totals: { samples: number; scored: number; correct: number };
    };
    replay: null | {
      agreementSamples: number;
      replayedSamples: number;
      localStatus: "pass" | "hold";
      independentHost: false;
    };
    multimodalPlan: {
      localStatus: "ready" | "hold";
      candidateTarget: null | { label: string; modalities: string[] };
      conformance: { total: number; passed: number };
      protocols: Array<{
        id: string;
        label: string;
        adapterStatus: string;
        executionStatus: string;
        judgeMode: string;
        blockers: string[];
      }>;
    };
  };
  productionBlockers: string[];
  error?: string;
};

export function V165BenchmarkReproducibilityPanel({ locale }: { locale: string }) {
  const { tr, term } = versionText(locale);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (runAcceptance = false) => {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/experiments/v165-benchmark-reproducibility", {
        method: runAcceptance ? "POST" : "GET",
        headers: runAcceptance ? { "content-type": "application/json" } : undefined,
        body: runAcceptance ? "{}" : undefined,
        cache: "no-store",
      });
      const body = (await response.json()) as Payload & { evidence?: Payload };
      if (!response.ok && response.status !== 422) {
        throw new Error(body.error || "Reproducibility acceptance failed.");
      }
      setPayload(body.evidence || body);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Reproducibility acceptance failed.");
    } finally {
      setPending(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const analysis = payload?.reproducibility.analysis;
  const replay = payload?.reproducibility.replay;
  const plan = payload?.reproducibility.multimodalPlan;

  return (
    <section className="border border-emerald-300/20 bg-slate-950/75 p-4 backdrop-blur">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase text-emerald-300">V1.6.5</p>
          <h2 className="mt-2 text-xl font-semibold text-white">
            {tr(
              "复现评测与多模态准备情况",
              "Replay and multimodal readiness",
              "復現評測與多模態準備情況",
              "평가 재현과 멀티모달 준비 상태",
              "評価再現とマルチモーダルの準備状況",
            )}
          </h2>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-400">
            {tr(
              "核对 MATH-500 数据和判分指纹、统计结果、同机复现与多模态执行计划。",
              "Check MATH-500 data and scoring fingerprints, statistics, same-device replay and multimodal plans.",
              "核對 MATH-500 資料和判分指紋、統計結果、同機復現與多模態執行計劃。",
              "MATH-500 데이터와 채점 식별값, 통계, 동일 기기 재현, 멀티모달 계획을 확인합니다.",
              "MATH-500 データと採点の識別値、統計、同一端末での再現、マルチモーダル計画を確認します。",
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={pending}
          className="shrink-0 border border-emerald-300/25 bg-emerald-400/10 px-4 py-2 text-sm font-semibold text-emerald-50 hover:bg-emerald-400/20 disabled:opacity-60"
        >
          {pending
            ? tr("重放中…", "Replaying…", "重放中…", "재현 중…", "再現中…")
            : tr("运行 15 项检查", "Run 15 checks", "執行 15 項檢查", "검사 15개 실행", "15 項目を検証")}
        </button>
      </div>

      {error ? (
        <VersionSource locale={locale} problem>
          {error}
        </VersionSource>
      ) : null}

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["LOCAL GATE", payload?.latest ? `${payload.latest.totals.passed}/15` : "NOT RUN"],
          ["MATH-500", analysis ? `${analysis.accuracy}% · ${analysis.totals.scored}/500` : "--"],
          ["REPLAY", replay ? `${replay.agreementSamples}/${replay.replayedSamples}` : "--"],
          [
            "MULTIMODAL PLAN",
            plan ? `${plan.conformance.passed}/${plan.conformance.total} · ${term(plan.localStatus)}` : "--",
          ],
        ].map(([label, value]) => (
          <article key={label} className="min-w-0 border border-white/10 bg-black/25 p-3">
            <p className="text-[10px] uppercase text-slate-500">{term(String(label))}</p>
            <p className="mt-1 break-words text-sm font-semibold text-white">{term(String(value))}</p>
          </article>
        ))}
      </div>

      <div className="mt-4 grid gap-2 md:grid-cols-2 xl:grid-cols-4">
        {(plan?.protocols || []).map((protocol) => (
          <article key={protocol.id} className="min-w-0 border border-white/10 bg-black/25 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-white">{protocol.label}</h3>
              <span className="border border-emerald-300/20 bg-emerald-400/10 px-2 py-0.5 text-[10px] text-emerald-100">
                {" "}
                {term("adapter")} {term(String(protocol.adapterStatus))}
              </span>
            </div>
            <p className="mt-2 text-[10px] uppercase text-slate-500">{term(String(protocol.judgeMode))}</p>
            <VersionSource locale={locale} blocker>
              {protocol.blockers.join(" ")}
            </VersionSource>
            <p className="mt-2 text-[10px] uppercase text-amber-200">
              {" "}
              {term("full run")} {term(String(protocol.executionStatus))}
            </p>
          </article>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3 text-xs text-slate-400">
        <span>
          {plan?.candidateTarget
            ? `${plan.candidateTarget.label} · ${plan.candidateTarget.modalities.join(" / ")}`
            : tr(
                "没有已验证的多模态模型",
                "No verified multimodal target",
                "沒有已驗證的多模態模型",
                "검증된 멀티모달 모델 없음",
                "検証済みのマルチモーダルモデルなし",
              )}
        </span>
        <span className="text-amber-200">{term("PRODUCTION HOLD")}</span>
      </div>
    </section>
  );
}
