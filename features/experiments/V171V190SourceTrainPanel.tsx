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
  totals: { sourceContractsPassed: number; localPassed: number; localHeld: number };
  versions: Version[];
  disclosure: string;
  blockers: string[];
  error?: string;
};

export function V171V190SourceTrainPanel({ locale }: { locale: string }) {
  const { tr, term } = versionText(locale);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async (record = false) => {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/experiments/v171-v190-source-train", {
        method: record ? "POST" : "GET",
        headers: record ? { "content-type": "application/json" } : undefined,
        body: record ? "{}" : undefined,
        cache: "no-store",
      });
      const body = (await response.json()) as Payload & { evidence?: Payload };
      if (!response.ok && response.status !== 422) throw new Error(body.error || "Source train request failed.");
      setPayload(body.evidence || body);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Source train request failed.");
    } finally {
      setPending(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <section className="min-w-0 border border-cyan-300/20 bg-slate-950/75 p-4 backdrop-blur">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase text-cyan-300">V1.7.1–V1.9.0</p>
          <h2 className="mt-2 text-xl font-semibold text-white">
            {tr(
              "十个版本的源码检查",
              "Source checks across ten versions",
              "十個版本的源碼檢查",
              "버전 10개의 소스 검사",
              "10 バージョンのソース検査",
            )}
          </h2>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-400">
            {tr(
              "这里只核对源码。托管环境、生产部署、Apple 签名和独立验收仍需外部核验。",
              "These checks cover source only. Verify hosting, production, Apple signing and independent acceptance separately.",
              "這裡只核對源碼。托管環境、生產部署、Apple 簽名和獨立驗收仍需外部核驗。",
              "소스만 확인합니다. 호스팅, 운영 환경, Apple 서명 및 독립 검증은 별도 확인이 필요합니다.",
              "ソースのみを確認します。ホスティング、本番環境、Apple 署名、独立検証は別途確認してください。",
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={pending}
          className="shrink-0 border border-cyan-300/25 bg-cyan-400/10 px-4 py-2 text-sm font-semibold text-cyan-50 hover:bg-cyan-400/20 disabled:opacity-60"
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
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-white">
                    {version.version} · {version.label}
                  </p>
                  <p className="mt-1 text-xs text-cyan-200">
                    {term("SOURCE PASS · LOCAL")} {term(String(version.localStatus.toUpperCase()))}{" "}
                    {term("· EXTERNAL HOLD")}
                  </p>
                </div>
              </div>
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
