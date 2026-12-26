"use client";

import { versionText, VersionSource } from "./VersionPanelText";
import { useCallback, useEffect, useMemo, useState } from "react";

type AcceptanceSlice = {
  id: string;
  version: "v1.3.1" | "v1.4.0" | "v1.4.1";
  domain: "governance" | "workflow" | "evaluation";
  label: string;
  status: "pass" | "hold";
  summary: string;
};

type AcceptanceReceipt = {
  generatedAt: string;
  localStatus: "pass" | "hold";
  productionStatus: "hold";
  slices: AcceptanceSlice[];
  totals: { slices: number; passed: number; held: number };
  productionBlockers: string[];
  evidenceDigest: string;
};

type AcceptancePayload = {
  ok: boolean;
  localStatus: "pass" | "evidence-needed";
  productionStatus: "hold";
  latest: AcceptanceReceipt | null;
  totals: { slices: number; passed: number; held: number };
  productionBlockers: string[];
  productionBridges?: {
    localStatus: "pass" | "hold";
    productionStatus: "hold";
    bridges: Array<{
      id: string;
      label: string;
      localStatus: "pass" | "hold" | "evidence-needed";
      productionStatus: "hold";
      summary: string;
      blockers: string[];
    }>;
  };
  error?: string;
};

const DOMAIN_ORDER = ["governance", "workflow", "evaluation"] as const;

function tone(status: AcceptanceSlice["status"]) {
  return status === "pass"
    ? "border-emerald-300/25 bg-emerald-400/10 text-emerald-100"
    : "border-amber-300/25 bg-amber-400/10 text-amber-100";
}

export function V14AcceptancePanel({ locale }: { locale: string }) {
  const { tr, term } = versionText(locale);
  const [payload, setPayload] = useState<AcceptancePayload | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (run = false) => {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/experiments/v14-acceptance", {
        method: run ? "POST" : "GET",
        cache: "no-store",
        headers: run ? { "content-type": "application/json" } : undefined,
        body: run ? "{}" : undefined,
      });
      const body = (await response.json()) as AcceptancePayload & {
        evidence?: AcceptancePayload;
      };
      if (!response.ok || !body.ok) {
        throw new Error(body.error || "v1.4 acceptance failed.");
      }
      setPayload(body.evidence || body);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "v1.4 acceptance failed.");
    } finally {
      setPending(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const groups = useMemo(
    () =>
      DOMAIN_ORDER.map((domain) => ({
        domain,
        slices: payload?.latest?.slices.filter((slice) => slice.domain === domain) || [],
      })),
    [payload],
  );

  return (
    <section
      className="border border-emerald-300/20 bg-slate-950/75 p-4 backdrop-blur"
      data-evidence-ready={Boolean(payload?.latest)}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase text-emerald-300">V1.4</p>
          <h2 className="mt-2 text-xl font-semibold text-white">
            {tr(
              "身份、后台任务与质量检查",
              "Identity, workers and quality",
              "身份、後台任務與品質檢查",
              "인증, 백그라운드 작업 및 품질",
              "認証、バックグラウンド処理と品質",
            )}
          </h2>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-400">
            {tr(
              "15 项本机检查覆盖企业身份、分布式任务恢复和质量复现。生产环境单独验收。",
              "15 local checks cover enterprise identity, distributed recovery and reproducible quality tests. Production requires separate review.",
              "15 項本機檢查覆蓋企業身份、分布式任務復原和品質復現。生產環境單獨驗收。",
              "로컬 검사 15개로 기업 인증, 분산 복구 및 품질 재현을 확인합니다. 운영 환경은 별도로 검토합니다.",
              "企業認証、分散処理の復旧、品質の再現性を 15 項目で確認します。本番環境は別途検証します。",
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
        <div className="mt-4 grid gap-3 xl:grid-cols-3">
          {groups.map((group) => (
            <div key={group.domain}>
              <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-2">
                <p className="text-xs font-semibold uppercase text-slate-300">{term(String(group.domain))}</p>
                <span className="text-[10px] text-slate-500">
                  {group.slices.filter((slice) => slice.status === "pass").length}/5
                </span>
              </div>
              <div className="grid gap-2">
                {group.slices.length
                  ? group.slices.map((slice) => (
                      <article key={slice.id} className="border border-white/10 bg-black/25 p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-[10px] font-semibold uppercase text-slate-500">{slice.version}</p>
                            <h3 className="mt-1 text-sm font-semibold text-white">{slice.label}</h3>
                          </div>
                          <span
                            className={`border px-2 py-1 text-[10px] font-semibold uppercase ${tone(slice.status)}`}
                          >
                            {term(String(slice.status))}
                          </span>
                        </div>
                        <VersionSource locale={locale}>{slice.summary}</VersionSource>
                      </article>
                    ))
                  : Array.from({ length: 5 }, (_, index) => (
                      <div key={index} className="h-20 animate-pulse border border-white/10 bg-white/[0.025]" />
                    ))}
              </div>
            </div>
          ))}
        </div>
      </details>

      {payload?.productionBridges ? (
        <div className="mt-5 border-t border-white/10 pt-4">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase text-cyan-300">
                {" "}
                {term("REAL INFRASTRUCTURE BRIDGES")}
              </p>
              <h3 className="mt-1 text-base font-semibold text-white">
                {tr(
                  "适配器实测记录，生产待验收",
                  "Adapter results · production pending",
                  "適配器實測記錄，生產待驗收",
                  "어댑터 실측 기록 · 운영 검토 대기",
                  "アダプター実測記録・本番は未承認",
                )}
              </h3>
            </div>
            <span className="border border-amber-300/25 bg-amber-400/10 px-2 py-1 text-[10px] font-semibold uppercase text-amber-100">
              {" "}
              {term("Production hold")}
            </span>
          </div>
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
            <div className="grid gap-2 xl:grid-cols-3">
              {payload.productionBridges.bridges.map((bridge) => (
                <article key={bridge.id} className="border border-white/10 bg-black/25 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="text-sm font-semibold text-white">{bridge.label}</h4>
                    <span
                      className={`border px-2 py-1 text-[10px] font-semibold uppercase ${
                        bridge.localStatus === "pass"
                          ? "border-emerald-300/25 bg-emerald-400/10 text-emerald-100"
                          : "border-amber-300/25 bg-amber-400/10 text-amber-100"
                      }`}
                    >
                      {term(String(bridge.localStatus))}
                    </span>
                  </div>
                  <VersionSource locale={locale}>{bridge.summary}</VersionSource>
                  <VersionSource locale={locale} blocker>
                    {bridge.blockers[0]}
                  </VersionSource>
                </article>
              ))}
            </div>
          </details>
        </div>
      ) : null}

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
