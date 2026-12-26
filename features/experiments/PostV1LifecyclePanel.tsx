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
  if (status === "ready") return "border-sky-300/30 bg-sky-400/10 text-sky-100";
  if (status === "blocked") return "border-rose-300/30 bg-rose-400/10 text-rose-100";
  return "border-amber-300/30 bg-amber-400/10 text-amber-100";
}

export function PostV1LifecyclePanel({ locale }: { locale: string }) {
  const { tr, term } = versionText(locale);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    void fetch("/api/experiments/post-v1-lifecycle", { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json()) as Payload & { error?: string };
        if (!response.ok) throw new Error(body.error || "Failed to load lifecycle evidence.");
        setPayload(body);
      })
      .catch((caught) =>
        setError(caught instanceof Error ? caught.message : "Failed to load lifecycle evidence."),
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
              "15 项运行维护检查",
              "15 operations checks",
              "15 項執行維護檢查",
              "운영 검증 15개",
              "運用の検証 15 項目",
            )}
          </h3>
          <p className="mt-2 text-sm text-slate-400">
            {tr(
              "核对恢复、来源、流量排空、租约隔离、授权撤回、基线更新、回滚和结算。",
              "Review recovery, provenance, traffic draining, lease fencing, revocation, baseline updates, rollback and settlement.",
              "核對復原、來源、流量排空、租約隔離、授權撤回、基線更新、回復和結算。",
              "복구, 출처, 트래픽 배출, 임대 격리, 권한 철회, 기준 갱신, 롤백 및 정산을 확인합니다.",
              "復旧、出典、通信の停止処理、リース隔離、権限の取り消し、基準の更新、復元、精算を確認します。",
            )}
          </p>
        </div>
        {payload ? (
          <span className="border border-sky-300/20 bg-sky-400/10 px-3 py-2 text-xs text-sky-50">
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
                  <p className="text-xs font-semibold text-sky-300">{entry.version}</p>
                  <h4 className="mt-1 text-sm font-semibold text-white">{entry.label}</h4>
                </div>
                <span className={`border px-2 py-1 text-[10px] uppercase ${tone(entry.status)}`}>
                  {term(String(entry.status))}
                </span>
              </div>
              <div className="mt-3 h-1 bg-white/10">
                <div className="h-full bg-sky-300" style={{ width: `${entry.completionPct}%` }} />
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
