"use client";

import { versionText, VersionSource } from "./VersionPanelText";
import { useCallback, useEffect, useMemo, useState } from "react";

type ReleaseCandidateReceipt = {
  generatedAt: string;
  localStatus: "pass" | "hold";
  productionStatus: "hold";
  artifact: {
    id: string | null;
    version: string | null;
    registryRecordId: string | null;
    checkpointSha256: string | null;
    packageSha256: string | null;
  };
  workload: {
    baseTargetId: string | null;
    adapterTargetId: string | null;
    benchmarkRunIds: string[];
    pairedSamples: number;
    pairedBatches: number;
  };
  checks: Record<string, boolean>;
  blockers: string[];
  productionBlockers: string[];
  evidenceDigest: string;
};

type ReleaseCandidatePayload = {
  ok: boolean;
  localStatus: "pass" | "evidence-needed";
  productionStatus: "hold";
  latestPassing: ReleaseCandidateReceipt | null;
  error?: string;
};

const CHECK_LABELS: Record<string, string> = {
  checkpointExists: "Checkpoint present",
  checkpointChecksumVerified: "Checkpoint checksum",
  baseRevisionPinned: "Base revision pinned",
  registryRoundTripVerified: "Registry read-back",
  pairedBatchCoverage: "Paired batch coverage",
  pairedSampleCoverage: "Paired sample coverage",
  objectiveEvaluatorDeclared: "Objective evaluator",
  regressionPassed: "Regression gate",
  artifactBindingPassed: "Artifact binding",
  qualityBillingClaimPassed: "Quality claim",
  tokenAccountingReconciled: "Token accounting",
  currentUsageReconciliationPassed: "Current usage",
  usageSettlementRetrySafe: "Retry-safe settlement",
  localAuditArchived: "Local audit archive",
  localSigningReceiptVerified: "Local signing receipt",
  oldPrimaryFenced: "Old primary fenced",
  standbyPromoted: "Standby promoted",
  rpoRtoMeasured: "RPO/RTO measured",
};

function shortDigest(value: string | null) {
  return value ? `${value.slice(0, 12)}...${value.slice(-8)}` : "--";
}

export function V151ReleaseCandidatePanel({ locale }: { locale: string }) {
  const { tr, term } = versionText(locale);
  const [payload, setPayload] = useState<ReleaseCandidatePayload | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async (run = false) => {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/evaluation/release-candidate", {
        method: run ? "POST" : "GET",
        cache: "no-store",
        headers: run ? { "content-type": "application/json" } : undefined,
        body: run ? "{}" : undefined,
      });
      const body = (await response.json()) as ReleaseCandidatePayload & {
        evidence?: ReleaseCandidatePayload;
      };
      if (!response.ok && response.status !== 422) {
        throw new Error(body.error || "Release-candidate verification failed.");
      }
      setPayload(body.evidence || body);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Release-candidate verification failed.");
    } finally {
      setPending(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const receipt = payload?.latestPassing || null;
  const checks = useMemo(() => Object.entries(receipt?.checks || {}), [receipt]);
  const passingChecks = checks.filter(([, passed]) => passed).length;

  return (
    <section className="border border-cyan-300/20 bg-slate-950/75 p-4 backdrop-blur">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase text-cyan-300">V1.5.1</p>
          <h2 className="mt-2 text-xl font-semibold text-white">
            {tr(
              "适配器质量与管理记录",
              "Adapter quality and operations",
              "適配器品質與管理記錄",
              "어댑터 품질과 운영 기록",
              "アダプターの品質と管理記録",
            )}
          </h2>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-400">
            {tr(
              "对同一检查点核对配对评测、来源、用量、结算与本机故障切换。生产环境单独验收。",
              "Review paired tests, provenance, usage, settlement and failover for the same checkpoint. Verify production separately.",
              "對同一檢查點核對配對評測、來源、用量、結算與本機故障切換。生產環境單獨驗收。",
              "동일한 체크포인트의 쌍별 평가, 출처, 사용량, 정산, 장애 조치를 확인합니다. 운영 환경은 별도로 검증합니다.",
              "同一チェックポイントのペア評価、出典、使用量、精算、障害時の切り替えを確認します。本番は別途検証します。",
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={pending}
          className="border border-cyan-300/25 bg-cyan-400/10 px-4 py-2 text-sm font-semibold text-cyan-50 transition hover:bg-cyan-400/20 disabled:cursor-wait disabled:opacity-60"
        >
          {pending
            ? tr("核验中…", "Verifying…", "核驗中…", "확인 중…", "確認中…")
            : tr("重新核验", "Verify again", "重新核驗", "다시 확인", "再確認")}
        </button>
      </div>

      {error ? (
        <VersionSource locale={locale} problem>
          {error}
        </VersionSource>
      ) : null}

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(300px,1fr)]">
        <div className="min-w-0">
          <div className="grid gap-px border border-white/10 bg-white/10 sm:grid-cols-2 xl:grid-cols-4">
            {[
              [
                tr("本机检查", "Local checks", "本機檢查", "로컬 검사", "ローカル検査"),
                receipt?.localStatus?.toUpperCase() || "--",
              ],
              [
                tr("检查项", "Checks", "檢查項", "검사 항목", "検査項目"),
                `${passingChecks}/${checks.length || 18}`,
              ],
              [
                tr("配对批次", "Paired runs", "配對批次", "비교 실행", "ペア実行"),
                String(receipt?.workload.pairedBatches || 0),
              ],
              [
                tr("配对样本", "Paired samples", "配對樣本", "비교 샘플", "ペアサンプル"),
                String(receipt?.workload.pairedSamples || 0),
              ],
            ].map(([label, value]) => (
              <div key={label} className="bg-slate-950 px-3 py-3">
                <p className="text-[10px] font-semibold uppercase text-slate-500">{term(String(label))}</p>
                <p className="mt-1 text-sm font-semibold text-cyan-100">{term(String(value))}</p>
              </div>
            ))}
          </div>

          <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {checks.length
              ? checks.map(([id, passed]) => (
                  <article key={id} className="border border-white/10 bg-black/25 px-3 py-2">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-xs font-medium text-slate-200">{term(CHECK_LABELS[id] || id)}</p>
                      <span
                        className={`text-[10px] font-semibold uppercase ${passed ? "text-emerald-200" : "text-amber-200"}`}
                      >
                        {term(String(passed ? "PASS" : "HOLD"))}
                      </span>
                    </div>
                  </article>
                ))
              : Array.from({ length: 6 }, (_, index) => (
                  <div key={index} className="h-9 animate-pulse border border-white/10 bg-white/[0.025]" />
                ))}
          </div>
        </div>

        <aside className="border-l border-white/10 pl-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[10px] font-semibold uppercase text-slate-500">
                {tr("生产验收", "Production review", "生產驗收", "운영 검증", "本番検証")}
              </p>
              <p className="mt-1 text-base font-semibold text-amber-100">{term("HOLD")}</p>
            </div>
            <span className="border border-emerald-300/20 bg-emerald-400/10 px-2 py-1 text-[10px] font-semibold uppercase text-emerald-100">
              {term(String(receipt ? "LOCAL PASS" : "EVIDENCE NEEDED"))}
            </span>
          </div>
          <div className="mt-3 space-y-2">
            {(receipt?.productionBlockers || []).map((blocker) => (
              <VersionSource key={blocker} locale={locale} blocker>
                {blocker}
              </VersionSource>
            ))}
          </div>
        </aside>
      </div>

      {receipt ? (
        <div className="mt-4 grid gap-3 border-t border-white/10 pt-3 text-xs text-slate-400 md:grid-cols-2 xl:grid-cols-4">
          <div className="min-w-0">
            <p className="text-[10px] uppercase text-slate-600">{term("Artifact")}</p>
            <p className="mt-1 break-all text-slate-300">
              {receipt.artifact.id}@{receipt.artifact.version}
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase text-slate-600">{term("Checkpoint SHA-256")}</p>
            <p className="mt-1 font-mono text-slate-300">{shortDigest(receipt.artifact.checkpointSha256)}</p>
          </div>
          <div>
            <p className="text-[10px] uppercase text-slate-600">{term("Package SHA-256")}</p>
            <p className="mt-1 font-mono text-slate-300">{shortDigest(receipt.artifact.packageSha256)}</p>
          </div>
          <div>
            <p className="text-[10px] uppercase text-slate-600">{term("Evidence digest")}</p>
            <p className="mt-1 font-mono text-slate-300">{shortDigest(receipt.evidenceDigest)}</p>
          </div>
        </div>
      ) : null}
    </section>
  );
}
