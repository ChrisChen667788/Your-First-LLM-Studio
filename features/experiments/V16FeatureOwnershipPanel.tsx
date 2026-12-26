"use client";

import { versionText, VersionSource } from "./VersionPanelText";
import { useCallback, useEffect, useState } from "react";

type Slice = {
  id: string;
  label: string;
  status: "pass" | "hold";
  summary: string;
};

type Receipt = {
  generatedAt: string;
  localStatus: "pass" | "hold";
  productionStatus: "hold";
  slices: Slice[];
  totals: { slices: 15; passed: number; held: number };
  evidenceDigest: string;
};

type Payload = {
  ok: boolean;
  localStatus: "pass" | "hold" | "evidence-needed";
  productionStatus: "hold";
  latest: Receipt | null;
  totals: { slices: 15; passed: number; held: number };
  productionBlockers: string[];
  error?: string;
};

export function V16FeatureOwnershipPanel({ locale }: { locale: string }) {
  const { tr, term } = versionText(locale);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (run = false) => {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/experiments/v16-feature-ownership", {
        method: run ? "POST" : "GET",
        cache: "no-store",
        headers: run ? { "content-type": "application/json" } : undefined,
        body: run ? "{}" : undefined,
      });
      const body = (await response.json()) as Payload & { evidence?: Payload };
      if (!response.ok && response.status !== 422) {
        throw new Error(body.error || "v1.6 feature ownership acceptance failed.");
      }
      setPayload(body.evidence || body);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "v1.6 feature ownership acceptance failed.");
    } finally {
      setPending(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="border border-emerald-300/20 bg-slate-950/75 p-4 backdrop-blur">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase text-emerald-300">V1.6</p>
          <h2 className="mt-2 text-xl font-semibold text-white">
            {tr(
              "前台模块边界",
              "Workspace module boundaries",
              "前台模組邊界",
              "작업 영역 모듈 경계",
              "作業領域のモジュール境界",
            )}
          </h2>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-400">
            {tr(
              "核对微调、评测和对比模块的接口归属、旧版兼容性与对比页面的独立性。",
              "Check fine-tuning, evaluation and comparison APIs, compatibility routes and page independence.",
              "核對微調、評測和對比模組的接口歸屬、舊版兼容性與對比頁面的獨立性。",
              "미세 조정, 평가, 비교 API의 소유 범위, 하위 호환 경로와 비교 화면의 독립성을 확인합니다.",
              "微調整、評価、比較 API の担当範囲、互換経路、比較画面の独立性を確認します。",
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="grid grid-cols-2 border border-white/10 bg-black/25 text-center">
            <div className="border-r border-white/10 px-4 py-2">
              <p className="text-[10px] uppercase text-slate-500">{term("Local")}</p>
              <p className="mt-1 text-sm font-semibold text-emerald-100">
                {payload?.totals.passed || 0}/{payload?.totals.slices || 15}
              </p>
            </div>
            <div className="px-4 py-2">
              <p className="text-[10px] uppercase text-slate-500">{term("Production")}</p>
              <p className="mt-1 text-sm font-semibold text-amber-100">{term("HOLD")}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={pending}
            className="border border-emerald-300/25 bg-emerald-400/10 px-4 py-2 text-sm font-semibold text-emerald-50 transition hover:bg-emerald-400/20 disabled:cursor-wait disabled:opacity-60"
          >
            {pending
              ? tr("运行中…", "Running…", "執行中…", "실행 중…", "実行中…")
              : tr("运行 15 项检查", "Run 15 checks", "執行 15 項檢查", "검사 15개 실행", "15 項目を検証")}
          </button>
        </div>
      </div>

      {error ? (
        <VersionSource locale={locale} problem>
          {error}
        </VersionSource>
      ) : null}

      <details className="mt-3 min-w-0 border-t border-white/10 pt-2">
        <summary className="cursor-pointer py-2 text-sm font-medium text-cyan-200">
          {tr(
            "检查明细与原始记录",
            "Checks and source records",
            "檢查明細與原始記錄",
            "검사 세부 정보 및 원본 기록",
            "検査の詳細と元の記録",
          )}
        </summary>
        <div className="mt-4 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          {payload?.latest?.slices.length ? (
            payload.latest.slices.map((entry) => (
              <article key={entry.id} className="border border-white/10 bg-black/25 p-3">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-semibold text-white">{entry.label}</h3>
                  <span
                    className={`border px-2 py-1 text-[10px] font-semibold uppercase ${
                      entry.status === "pass"
                        ? "border-emerald-300/25 bg-emerald-400/10 text-emerald-100"
                        : "border-amber-300/25 bg-amber-400/10 text-amber-100"
                    }`}
                  >
                    {term(String(entry.status))}
                  </span>
                </div>
                <VersionSource locale={locale}>{entry.summary}</VersionSource>
              </article>
            ))
          ) : (
            <div className="h-24 animate-pulse border border-white/10 bg-white/[0.025] md:col-span-2 xl:col-span-3" />
          )}
        </div>
      </details>

      {payload?.latest ? (
        <div className="mt-4 grid gap-2 border-t border-white/10 pt-3 md:grid-cols-[minmax(0,1fr)_auto]">
          <VersionSource locale={locale} blocker>
            {payload.productionBlockers[0]}
          </VersionSource>
          <p className="text-[10px] uppercase text-slate-500">
            SHA-256 {payload.latest.evidenceDigest.slice(0, 16)}
          </p>
        </div>
      ) : null}
    </section>
  );
}
