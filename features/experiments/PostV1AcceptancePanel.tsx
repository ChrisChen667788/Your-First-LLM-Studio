"use client";
import { versionText, VersionSource } from "./VersionPanelText";
import { useEffect, useState } from "react";
type Slice = {
  id: string;
  version: string;
  label: string;
  status: "ready" | "partial" | "blocked";
  completionPct: number;
  summary: string;
  blockers: string[];
};
type Payload = {
  ok: true;
  slices: Slice[];
  totals: { slices: number; ready: number; partial: number; blocked: number; averageCompletionPct: number };
};
function tone(status: Slice["status"]) {
  if (status === "ready") return "border-cyan-300/30 bg-cyan-400/10 text-cyan-100";
  if (status === "blocked") return "border-rose-300/30 bg-rose-400/10 text-rose-100";
  return "border-amber-300/30 bg-amber-400/10 text-amber-100";
}
export function PostV1AcceptancePanel({ locale }: { locale: string }) {
  const { tr, term } = versionText(locale);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    void fetch("/api/experiments/post-v1-acceptance", { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json()) as Payload & { error?: string };
        if (!response.ok) throw new Error(body.error || "Failed to load acceptance evidence.");
        setPayload(body);
      })
      .catch((caught) =>
        setError(caught instanceof Error ? caught.message : "Failed to load acceptance evidence."),
      );
  }, []);
  return (
    <section className="border border-white/10 bg-slate-950/70 p-4 backdrop-blur">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-slate-400">
            {tr("后续版本", "After v1", "後續版本", "v1 이후 버전", "v1 以降")}
          </p>
          <h3 className="mt-2 text-xl font-semibold text-white">
            {tr("15 项产品验收", "15 product checks", "15 項產品驗收", "제품 검증 15개", "製品の検証 15 項目")}
          </h3>
          <p className="mt-2 text-sm text-slate-400">
            {tr(
              "检查数据管理、模型交接、身份、运行环境、扩展、工作流、策略和用量记录。",
              "Check data, model handoffs, identity, runtimes, extensions, workflows, policies and usage.",
              "檢查資料管理、模型交接、身份、執行環境、擴展、工作流、策略和用量記錄。",
              "데이터, 모델 전환, 인증, 실행 환경, 확장, 워크플로, 정책, 사용량을 확인합니다.",
              "データ、モデルの引き継ぎ、認証、実行環境、拡張、ワークフロー、ポリシー、使用量を確認します。",
            )}
          </p>
        </div>
        {payload ? (
          <span className="border border-cyan-300/20 bg-cyan-400/10 px-3 py-2 text-xs text-cyan-50">
            {payload.totals.ready}/{payload.totals.slices} {term("ready ·")} {payload.totals.averageCompletionPct}
            %
          </span>
        ) : null}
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
        <div className="mt-4 grid gap-2 md:grid-cols-3 2xl:grid-cols-5">
          {payload?.slices.map((entry) => (
            <article key={entry.id} className="min-w-0 border border-white/10 bg-black/25 p-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-cyan-300">{entry.version}</p>
                  <h4 className="mt-1 text-sm font-semibold text-white">{entry.label}</h4>
                </div>
                <span className={`border px-2 py-1 text-[10px] uppercase ${tone(entry.status)}`}>
                  {term(String(entry.status))}
                </span>
              </div>
              <div className="mt-3 h-1 bg-white/10">
                <div className="h-full bg-cyan-300" style={{ width: `${entry.completionPct}%` }} />
              </div>
              <VersionSource locale={locale}>{entry.summary}</VersionSource>
              {entry.blockers[0] ? (
                <VersionSource locale={locale} blocker>
                  {entry.blockers[0]}
                </VersionSource>
              ) : null}
            </article>
          ))}
        </div>
      </details>
    </section>
  );
}
