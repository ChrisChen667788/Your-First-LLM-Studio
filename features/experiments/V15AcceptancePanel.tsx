"use client";

import { versionText, VersionSource } from "./VersionPanelText";
import { useCallback, useEffect, useMemo, useState } from "react";

type Slice = {
  id: string;
  version: "v1.5.0" | "v1.5.1";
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
  productionBlockers: string[];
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

export function V15AcceptancePanel({ locale }: { locale: string }) {
  const { tr, term } = versionText(locale);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async (run = false) => {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/experiments/v15-acceptance", {
        method: run ? "POST" : "GET",
        cache: "no-store",
        headers: run ? { "content-type": "application/json" } : undefined,
        body: run ? "{}" : undefined,
      });
      const body = (await response.json()) as Payload & { evidence?: Payload };
      if (!response.ok && response.status !== 422) {
        throw new Error(body.error || "v1.5 acceptance failed.");
      }
      setPayload(body.evidence || body);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "v1.5 acceptance failed.");
    } finally {
      setPending(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const groups = useMemo(
    () =>
      ["v1.5.0", "v1.5.1"].map((version) => ({
        version,
        slices: payload?.latest?.slices.filter((entry) => entry.version === version) || [],
      })),
    [payload],
  );
  return (
    <section className="border border-cyan-300/20 bg-slate-950/75 p-4 backdrop-blur">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase text-cyan-300">V1.5</p>
          <h2 className="mt-2 text-xl font-semibold text-white">
            {tr(
              "产物可信度与用量存储",
              "Artifact trust and usage storage",
              "產物可信度與用量存儲",
              "결과물 신뢰도 및 사용량 저장",
              "成果物の信頼性と使用量の保存",
            )}
          </h2>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-400">
            {tr(
              "检查包完整性、发布者、依赖、隔离安装、回读、质量声明和 PostgreSQL 用量写入。",
              "Check integrity, publishers, dependencies, isolated installation, read-back, quality claims and PostgreSQL usage writes.",
              "檢查包完整性、發布者、依賴、隔離安裝、回讀、品質聲明和 PostgreSQL 用量寫入。",
              "무결성, 게시자, 의존성, 격리 설치, 재확인, 품질 표시 및 PostgreSQL 사용량 기록을 확인합니다.",
              "整合性、発行者、依存関係、分離インストール、再読込、品質表示、PostgreSQL への使用量保存を確認します。",
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="grid grid-cols-2 border border-white/10 bg-black/25 text-center">
            <div className="border-r border-white/10 px-4 py-2">
              <p className="text-[10px] uppercase text-slate-500">{term("Local")}</p>
              <p className="mt-1 text-sm font-semibold text-cyan-100">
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
            className="border border-cyan-300/25 bg-cyan-400/10 px-4 py-2 text-sm font-semibold text-cyan-50 transition hover:bg-cyan-400/20 disabled:cursor-wait disabled:opacity-60"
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
        <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)]">
          {groups.map((group) => (
            <div key={group.version}>
              <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-2">
                <p className="text-xs font-semibold uppercase text-slate-300">{group.version}</p>
                <span className="text-[10px] text-slate-500">
                  {group.slices.filter((entry) => entry.status === "pass").length}/
                  {group.slices.length || (group.version === "v1.5.0" ? 14 : 1)}
                </span>
              </div>
              <div className={group.version === "v1.5.0" ? "grid gap-2 md:grid-cols-2" : "grid gap-2"}>
                {group.slices.length ? (
                  group.slices.map((entry) => (
                    <article key={entry.id} className="border border-white/10 bg-black/25 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-semibold text-white">{entry.label}</h3>
                        <span
                          className={`border px-2 py-1 text-[10px] font-semibold uppercase ${entry.status === "pass" ? "border-emerald-300/25 bg-emerald-400/10 text-emerald-100" : "border-amber-300/25 bg-amber-400/10 text-amber-100"}`}
                        >
                          {term(String(entry.status))}
                        </span>
                      </div>
                      <VersionSource locale={locale}>{entry.summary}</VersionSource>
                    </article>
                  ))
                ) : (
                  <div className="h-24 animate-pulse border border-white/10 bg-white/[0.025]" />
                )}
              </div>
            </div>
          ))}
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
