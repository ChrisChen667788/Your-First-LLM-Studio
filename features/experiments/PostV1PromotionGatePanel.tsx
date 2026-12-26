"use client";

import { versionText, VersionSource } from "./VersionPanelText";
import Link from "next/link";
import { useEffect, useState } from "react";

type VersionStatus = "complete" | "local-ready" | "in-progress" | "externally-blocked";
type VersionGate = {
  version: string;
  label: string;
  status: VersionStatus;
  localReady: boolean;
  productionReady: boolean;
  releaseCompletionPct: number;
  route: string;
  summary: string;
  layers: { hardening: number; acceptance: number; lifecycle: number; ready: number; total: number };
  localBlockers: string[];
  externalBlockers: string[];
};
type Payload = {
  ok: true;
  versions: VersionGate[];
  totals: {
    versions: number;
    complete: number;
    localReady: number;
    inProgress: number;
    externallyBlocked: number;
    locallyReadyVersions: number;
    productionReadyVersions: number;
    averageReleaseCompletionPct: number;
  };
};

function tone(status: VersionStatus) {
  if (status === "complete") return "border-emerald-300/30 bg-emerald-400/10 text-emerald-100";
  if (status === "local-ready") return "border-cyan-300/30 bg-cyan-400/10 text-cyan-100";
  if (status === "externally-blocked") return "border-rose-300/30 bg-rose-400/10 text-rose-100";
  return "border-amber-300/30 bg-amber-400/10 text-amber-100";
}

export function PostV1PromotionGatePanel({ locale }: { locale: string }) {
  const { tr, term } = versionText(locale);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    void fetch("/api/experiments/post-v1-promotion-gate", { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json()) as Payload & { error?: string };
        if (!response.ok) throw new Error(body.error || "Failed to load post-v1 promotion evidence.");
        setPayload(body);
      })
      .catch((caught) =>
        setError(caught instanceof Error ? caught.message : "Failed to load post-v1 promotion evidence."),
      );
  }, []);

  return (
    <section id="post-v1-promotion-gate" className="border border-cyan-300/20 bg-slate-950/75 p-4 backdrop-blur">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-slate-400">
            {tr("后续版本", "After v1", "後續版本", "v1 이후 버전", "v1 以降")}
          </p>
          <h2 className="mt-2 text-xl font-semibold text-white">
            {tr(
              "十个版本的发布条件",
              "Release readiness across ten versions",
              "十個版本的發布條件",
              "버전 10개의 출시 준비 상태",
              "10 バージョンの公開条件",
            )}
          </h2>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-400">
            {tr(
              "汇总基础、可靠性、产品验收与运维检查。模拟数据不能用于生产验收。",
              "Review foundations, reliability, product acceptance and operations. Simulations do not qualify for production approval.",
              "匯總基礎、可靠性、產品驗收與運維檢查。模擬資料不能用於生產驗收。",
              "기반, 안정성, 제품 검증과 운영을 검토합니다. 모의 데이터는 운영 승인에 사용할 수 없습니다.",
              "基礎、信頼性、製品検証、運用を確認します。模擬データは本番承認には使えません。",
            )}
          </p>
        </div>
        {payload ? (
          <div className="grid min-w-72 grid-cols-3 border border-white/10 bg-black/25 text-center">
            <div className="border-r border-white/10 px-3 py-2">
              <p className="text-[10px] uppercase text-slate-500">{term("Local")}</p>
              <p className="mt-1 text-sm font-semibold text-cyan-100">
                {payload.totals.locallyReadyVersions}/{payload.totals.versions}
              </p>
            </div>
            <div className="border-r border-white/10 px-3 py-2">
              <p className="text-[10px] uppercase text-slate-500">{term("Production")}</p>
              <p className="mt-1 text-sm font-semibold text-emerald-100">
                {payload.totals.productionReadyVersions}/{payload.totals.versions}
              </p>
            </div>
            <div className="px-3 py-2">
              <p className="text-[10px] uppercase text-slate-500">{term("Average")}</p>
              <p className="mt-1 text-sm font-semibold text-white">
                {payload.totals.averageReleaseCompletionPct}%
              </p>
            </div>
          </div>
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
        <div className="mt-4 grid gap-2 md:grid-cols-2 xl:grid-cols-[repeat(5,minmax(0,1fr))]">
          {payload?.versions.map((entry) => {
            const blocker = entry.localBlockers[0] || entry.externalBlockers[0];
            return (
              <article
                key={entry.version}
                className="flex min-w-0 flex-col overflow-hidden border border-white/10 bg-black/25 p-3"
              >
                <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-cyan-300">{entry.version}</p>
                    <h3 className="mt-1 break-words text-sm font-semibold text-white">{entry.label}</h3>
                  </div>
                  <span
                    className={`max-w-full break-all border px-2 py-1 text-center text-[10px] font-semibold uppercase ${tone(entry.status)}`}
                  >
                    {term(String(entry.status))}
                  </span>
                </div>
                <div className="mt-3 h-1 bg-white/10">
                  <div className="h-full bg-cyan-300" style={{ width: `${entry.releaseCompletionPct}%` }} />
                </div>
                <div className="mt-3 flex flex-wrap gap-1 text-xs text-slate-400">
                  <span className="border border-white/10 px-1 py-1">
                    {term("Reliability")} {term(String(entry.layers.hardening))}
                  </span>
                  <span className="border border-white/10 px-1 py-1">
                    {term("Review")} {term(String(entry.layers.acceptance))}
                  </span>
                  <span className="border border-white/10 px-1 py-1">
                    {term("Operations")} {term(String(entry.layers.lifecycle))}
                  </span>
                </div>
                <VersionSource locale={locale}>{entry.summary}</VersionSource>
                {blocker ? (
                  <VersionSource locale={locale} blocker>
                    {blocker}
                  </VersionSource>
                ) : null}
                <div className="mt-auto flex min-w-0 flex-wrap items-center justify-between gap-2 pt-3">
                  <span className="text-[10px] uppercase text-slate-500">
                    {entry.layers.ready}/{entry.layers.total} {term("checks")}
                  </span>
                  <Link
                    href={entry.route}
                    className="border border-cyan-300/20 bg-cyan-400/10 px-2 py-1 text-xs font-semibold text-cyan-50 hover:bg-cyan-400/20"
                  >
                    {tr("打开", "Open", "打開", "열기", "開く")}
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      </details>
    </section>
  );
}
