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
  if (status === "ready") return "border-emerald-300/30 bg-emerald-400/10 text-emerald-100";
  if (status === "blocked") return "border-rose-300/30 bg-rose-400/10 text-rose-100";
  return "border-amber-300/30 bg-amber-400/10 text-amber-100";
}

export function PostV1HardeningPanel({ locale }: { locale: string }) {
  const { tr, term } = versionText(locale);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    void fetch("/api/experiments/post-v1-hardening", { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json()) as Payload & { error?: string };
        if (!response.ok) throw new Error(body.error || "Failed to load hardening evidence.");
        setPayload(body);
      })
      .catch((caught) =>
        setError(caught instanceof Error ? caught.message : "Failed to load hardening evidence."),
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
            {tr(
              "15 项可靠性检查",
              "15 reliability checks",
              "15 項可靠性檢查",
              "안정성 검증 15개",
              "信頼性の検証 15 項目",
            )}
          </h3>
          <p className="mt-2 text-sm text-slate-400">
            {tr(
              "核对原子写入、执行控制、扩展、后台任务、策略、评测、产物和用量。",
              "Review atomic writes, execution controls, extensions, workers, policies, evaluations, artifacts and usage.",
              "核對原子寫入、執行控制、擴展、後台任務、策略、評測、產物和用量。",
              "원자적 저장, 실행 제어, 확장, 백그라운드 작업, 정책, 평가, 결과물과 사용량을 확인합니다.",
              "一括書き込み、実行制御、拡張、バックグラウンド処理、ポリシー、評価、成果物、使用量を確認します。",
            )}
          </p>
        </div>
        {payload ? (
          <span className="border border-emerald-300/20 bg-emerald-400/10 px-3 py-2 text-xs text-emerald-50">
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
          {payload?.slices.map((slice) => (
            <article key={slice.id} className="min-w-0 border border-white/10 bg-black/25 p-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-emerald-300">{slice.version}</p>
                  <h4 className="mt-1 text-sm font-semibold text-white">{slice.label}</h4>
                </div>
                <span className={`border px-2 py-1 text-[10px] uppercase ${tone(slice.status)}`}>
                  {term(String(slice.status))}
                </span>
              </div>
              <div className="mt-3 h-1 bg-white/10">
                <div className="h-full bg-emerald-300" style={{ width: `${slice.completionPct}%` }} />
              </div>
              <VersionSource locale={locale}>{slice.summary}</VersionSource>
              {slice.blockers[0] ? (
                <VersionSource locale={locale} blocker>
                  {slice.blockers[0]}
                </VersionSource>
              ) : null}
            </article>
          ))}
        </div>
      </details>
    </section>
  );
}
