"use client";

import { versionText, VersionSource } from "./VersionPanelText";
import { useCallback, useEffect, useState } from "react";

type Evidence = {
  ok: boolean;
  localStatus: "pass" | "hold" | "evidence-needed";
  productionStatus: "hold";
  latest: null | {
    totals: { slices: 15; passed: number; held: number };
    schemas: { backend: string; metrics: string };
    evidenceDigest: string;
    disclosure: string;
    error?: string;
  };
  error?: string;
};

export function V168FineTuneExecutionTruthPanel({ locale }: { locale: string }) {
  const { tr, term } = versionText(locale);
  const [evidence, setEvidence] = useState<Evidence | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (accept = false) => {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/experiments/v168-finetune-execution-truth", {
        method: accept ? "POST" : "GET",
        headers: accept ? { "content-type": "application/json" } : undefined,
        body: accept ? "{}" : undefined,
        cache: "no-store",
      });
      const body = (await response.json()) as Evidence & { evidence?: Evidence };
      if (!response.ok && response.status !== 422) {
        throw new Error(body.error || "Fine-tune execution truth acceptance failed.");
      }
      setEvidence(body.evidence || body);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Fine-tune execution truth acceptance failed.");
    } finally {
      setPending(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="min-w-0 border border-emerald-300/20 bg-slate-950/75 p-4 backdrop-blur">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase text-emerald-300">V1.6.8</p>
          <h2 className="mt-2 text-xl font-semibold text-white">
            {tr(
              "训练后端与检查点",
              "Training backend and checkpoints",
              "訓練後端與檢查點",
              "학습 백엔드와 체크포인트",
              "学習バックエンドとチェックポイント",
            )}
          </h2>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-400">
            {tr(
              "检查学习率调度、预热、目标模块、样本拼接限制、检查点选择与任务指标。",
              "Review scheduling, warmup, target modules, packing limits, checkpoint selection and task metrics.",
              "檢查學習率調度、預熱、目標模組、樣本拼接限制、檢查點選擇與任務指標。",
              "학습률 조정, 준비 단계, 대상 모듈, 샘플 결합 제한, 체크포인트 선택과 작업 지표를 확인합니다.",
              "学習率の調整、ウォームアップ、対象モジュール、サンプル結合の制限、チェックポイント選択、指標を確認します。",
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
            ? tr("运行中…", "Running…", "執行中…", "실행 중…", "実行中…")
            : tr("运行 15 项检查", "Run 15 checks", "執行 15 項檢查", "검사 15개 실행", "15 項目を検証")}
        </button>
      </div>

      {error ? (
        <VersionSource locale={locale} problem>
          {error}
        </VersionSource>
      ) : null}

      <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["LOCAL", evidence?.latest ? `${evidence.latest.totals.passed}/15` : "NOT RUN"],
          ["BACKEND", evidence?.latest?.schemas.backend || "--"],
          ["METRICS", evidence?.latest?.schemas.metrics || "--"],
          ["PRODUCTION", evidence?.productionStatus || "hold"],
        ].map(([label, value]) => (
          <article key={label} className="min-w-0 border border-white/10 bg-black/25 p-3">
            <p className="text-[10px] uppercase text-slate-500">{term(String(label))}</p>
            <p className="mt-1 break-words text-sm font-semibold uppercase text-white">{term(String(value))}</p>
          </article>
        ))}
      </div>

      {evidence?.latest?.error ? (
        <VersionSource locale={locale} problem>
          {evidence?.latest.error}
        </VersionSource>
      ) : evidence?.latest?.disclosure ? (
        <VersionSource locale={locale}>{evidence?.latest.disclosure}</VersionSource>
      ) : (
        <p className="mt-3 text-xs text-slate-400">
          {tr(
            "运行检查后可查看本机记录。",
            "Run the checks to see local results.",
            "執行檢查後可檢視本機記錄。",
            "검사를 실행하면 로컬 결과를 볼 수 있습니다.",
            "検査を実行するとローカルの結果を確認できます。",
          )}
        </p>
      )}
    </section>
  );
}
