"use client";

import { versionText, VersionSource } from "./VersionPanelText";
import { useCallback, useEffect, useMemo, useState } from "react";

type FoundationRound = {
  version: string;
  label: string;
  status: "foundation-ready" | "partial" | "blocked";
  completionPct: number;
  summary: string;
  evidence: string[];
  blockers: string[];
};

type FoundationPayload = {
  ok: true;
  schemaVersion: "experiments.post-v1-foundation.v1";
  generatedAt: string;
  rounds: FoundationRound[];
  totals: {
    rounds: number;
    foundationReady: number;
    partial: number;
    blocked: number;
    averageCompletionPct: number;
  };
};

function statusClass(status: FoundationRound["status"]) {
  if (status === "foundation-ready") return "border-emerald-300/30 bg-emerald-400/15 text-emerald-50";
  if (status === "blocked") return "border-rose-300/30 bg-rose-400/15 text-rose-50";
  return "border-amber-300/30 bg-amber-300/15 text-amber-50";
}

export function PostV1FoundationPanel({ locale }: { locale: string }) {
  const { tr, term } = versionText(locale);
  const [payload, setPayload] = useState<FoundationPayload | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const text = useMemo(
    () => ({
      eyebrow: tr("v1 后续版本", "After v1", "v1 後續版本", "v1 이후 버전", "v1 以降"),
      title: tr(
        "后续十个版本的基础检查",
        "Foundations for the next ten releases",
        "後續十個版本的基礎檢查",
        "후속 버전 10개의 기반 검증",
        "後続 10 バージョンの基礎確認",
      ),
      subtitle: tr(
        "这里只检查首批接口和服务边界，各版本仍需单独验收。",
        "These checks cover the first interfaces and service boundaries. Each version still needs acceptance.",
        "這裡只檢查首批接口和服務邊界，各版本仍需單獨驗收。",
        "초기 인터페이스와 서비스 경계만 확인합니다. 각 버전은 별도 검증이 필요합니다.",
        "初期のインターフェースとサービスの境界を確認します。各バージョンは個別に検証が必要です。",
      ),
      refresh: tr("刷新", "Refresh", "重新整理", "새로 고침", "更新"),
      loading: tr("加载中…", "Loading…", "載入中…", "불러오는 중…", "読み込み中…"),
      blockers: tr("待处理", "Outstanding", "待處理", "미해결 항목", "未対応"),
    }),
    [tr],
  );
  const load = useCallback(async () => {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/experiments/post-v1-foundation", { cache: "no-store" });
      const next = (await response.json()) as FoundationPayload & { error?: string };
      if (!response.ok || !next.ok) throw new Error(next.error || "Failed to load post-v1 foundations.");
      setPayload(next);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Failed to load post-v1 foundations.");
    } finally {
      setPending(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="rounded-3xl border border-white/10 bg-slate-950/70 p-4">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.28em] text-cyan-300">{text.eyebrow}</p>
          <h3 className="mt-2 text-xl font-semibold text-white">{text.title}</h3>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">{text.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {payload ? (
            <span className="rounded-full border border-cyan-300/20 bg-cyan-400/10 px-3 py-1.5 text-xs text-cyan-50">
              {payload.totals.rounds} {term("rounds ·")} {payload.totals.averageCompletionPct}{" "}
              {term("% foundation")}
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-slate-100 transition hover:bg-white/10"
          >
            {pending ? text.loading : text.refresh}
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
        <div className="mt-4 grid gap-3 xl:grid-cols-2 2xl:grid-cols-5">
          {payload?.rounds.map((round) => (
            <article key={round.version} className="rounded-xl border border-white/10 bg-black/25 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-white">{round.version}</p>
                  <p className="mt-1 text-xs text-slate-400">{round.label}</p>
                </div>
                <span
                  className={`rounded-full border px-2 py-1 text-[10px] uppercase ${statusClass(round.status)}`}
                >
                  {term(String(round.status))}
                </span>
              </div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
                <div className="h-full rounded-full bg-cyan-300" style={{ width: `${round.completionPct}%` }} />
              </div>
              <VersionSource locale={locale}>{round.summary}</VersionSource>
              {round.blockers.length ? (
                <div className="mt-3 rounded-lg border border-amber-300/20 bg-amber-300/10 px-3 py-2">
                  <p className="text-[10px] uppercase text-amber-200">{text.blockers}</p>
                  <VersionSource locale={locale} blocker>
                    {round.blockers[0]}
                  </VersionSource>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      </details>
    </section>
  );
}
