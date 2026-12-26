"use client";

import { versionText, VersionSource } from "./VersionPanelText";
import { useCallback, useEffect, useState } from "react";

type Version = {
  version: string;
  label: string;
  sourceStatus: "pass";
  localStatus: "pass" | "hold";
  externalStatus: "hold";
  sourceContracts: string[];
  localEvidence: string;
  externalBlocker: string;
};

type Payload = {
  ok: boolean;
  localStatus: "pass" | "hold";
  productionStatus: "hold";
  totals: {
    sourceContractsPassed: number;
    localPassed: number;
    localHeld: number;
  };
  versions: Version[];
  disclosure: string;
  blockers: string[];
  error?: string;
};

export function V1102V1200SourceTrainPanel({ locale }: { locale: string }) {
  const { tr, term } = versionText(locale);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (record = false) => {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/experiments/v1102-v1200-source-train", {
        method: record ? "POST" : "GET",
        headers: record ? { "content-type": "application/json" } : undefined,
        body: record ? "{}" : undefined,
        cache: "no-store",
      });
      const body = (await response.json()) as Payload & { evidence?: Payload };
      if (!response.ok && response.status !== 422) {
        throw new Error(body.error || "Future source train request failed.");
      }
      setPayload(body.evidence || body);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Future source train request failed.");
    } finally {
      setPending(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="min-w-0 border border-violet-300/20 bg-slate-950/75 p-4 backdrop-blur">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase text-violet-300">V1.10.2–V1.12.0</p>
          <h2 className="mt-2 text-xl font-semibold text-white">
            {tr(
              "十个版本的控制接口",
              "Control interfaces across ten versions",
              "十個版本的控制接口",
              "버전 10개의 제어 인터페이스",
              "10 バージョンの制御インターフェース",
            )}
          </h2>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-400">
            {tr(
              "检查环境恢复、工作区来源、代理权限、工作流调试、产物、检索、训练、质量和企业管理。外部环境仍需独立验收。",
              "Check recovery, workspace history, agent permissions, debugging, artifacts, retrieval, training, quality and administration. Verify external systems separately.",
              "檢查環境復原、工作區來源、代理權限、工作流偵錯、產物、檢索、訓練、品質和企業管理。外部環境仍需獨立驗收。",
              "복구, 작업 공간 기록, 에이전트 권한, 디버깅, 결과물, 검색, 학습, 품질 및 관리를 검토합니다. 외부 환경은 별도로 검증하세요.",
              "復元、作業履歴、エージェント権限、デバッグ、成果物、検索、学習、品質、管理を確認します。外部環境は別途検証してください。",
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={pending}
          className="shrink-0 border border-violet-300/25 bg-violet-400/10 px-4 py-2 text-sm font-semibold text-violet-50 hover:bg-violet-400/20 disabled:opacity-60"
        >
          {pending
            ? tr("记录中…", "Recording…", "記錄中…", "기록 중…", "記録中…")
            : tr("记录源码检查", "Record source checks", "記錄源碼檢查", "소스 검사 기록", "ソース検査を記録")}
        </button>
      </div>

      {error ? (
        <VersionSource locale={locale} problem>
          {error}
        </VersionSource>
      ) : null}

      <div className="mt-4 grid gap-2 sm:grid-cols-4">
        {[
          ["SOURCE", payload ? `${payload.totals.sourceContractsPassed}/10` : "--"],
          ["LOCAL", payload ? `${payload.totals.localPassed}/10` : "--"],
          ["EXTERNAL", "HOLD"],
          ["PRODUCTION", payload?.productionStatus || "hold"],
        ].map(([label, value]) => (
          <article key={label} className="border border-white/10 bg-black/25 p-3">
            <p className="text-[10px] uppercase text-slate-500">{term(String(label))}</p>
            <p className="mt-1 text-sm font-semibold text-white">{term(String(value))}</p>
          </article>
        ))}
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
        <div className="mt-4 grid gap-3 xl:grid-cols-2">
          {payload?.versions.map((version) => (
            <article key={version.version} className="min-w-0 border border-white/10 bg-black/25 p-3">
              <p className="text-sm font-semibold text-white">
                {version.version} · {version.label}
              </p>
              <p className="mt-1 text-xs text-violet-200">
                {" "}
                {term("SOURCE PASS · LOCAL")} {term(String(version.localStatus.toUpperCase()))}{" "}
                {term("· EXTERNAL HOLD")}
              </p>
              <VersionSource locale={locale}>
                {[version.sourceContracts.join(" · "), version.localEvidence, version.externalBlocker]
                  .filter(Boolean)
                  .join("\n")}
              </VersionSource>
            </article>
          ))}
        </div>
      </details>

      <VersionSource locale={locale}>{payload?.disclosure}</VersionSource>
    </section>
  );
}
