"use client";

import type {
  AgentFineTuneOperation,
  AgentFineTuneSummary,
} from "@/lib/agent/types";
import { FineTuneAdapterCard } from "./FineTuneAdapterCard";
import { FineTuneReportsPanel } from "./FineTuneReportsPanel";
import { FineTuneLifecycleRegistry } from "./FineTuneLifecycleRegistry";
import {
  FineTuneDatasetAssets,
  type FineTuneDatasetAssetsProps,
} from "./FineTuneDatasetAssets";

type FineTuneAssetsPanelProps = Omit<FineTuneDatasetAssetsProps, "datasets"> & {
  summary: AgentFineTuneSummary | null;
  operations: AgentFineTuneOperation[];
  onAttachAdapterRuntime: (adapterId: string) => void | Promise<void>;
  onDetachAdapterRuntime: (adapterId: string) => void | Promise<void>;
  onRunAdapterBenchmarkHandoff: (adapterId: string) => void | Promise<void>;
  onRunAdapterCompareHandoff: (adapterId: string) => void | Promise<void>;
  onRunAdapterProofLoop: (adapterId: string) => void | Promise<void>;
  onRecordLifecycleExportPlan: (adapterId: string) => void | Promise<void>;
  onRunLifecycleRollbackProof: (adapterId: string) => void | Promise<void>;
};

export function FineTuneAssetsPanel({
  summary,
  text,
  actionPending,
  operations,
  getDatasetWatchDraft,
  setDatasetWatchDrafts,
  assetActions,
  copyValue,
  formatDateTime,
  formatQualityScore,
  formatSampleCount,
  onAttachAdapterRuntime,
  onDetachAdapterRuntime,
  onRunAdapterBenchmarkHandoff,
  onRunAdapterCompareHandoff,
  onRunAdapterProofLoop,
  onRecordLifecycleExportPlan,
  onRunLifecycleRollbackProof,
}: FineTuneAssetsPanelProps) {
  const localTargets = summary?.localTargets || [];
  const datasets = summary?.datasets || [];
  const adapters = summary?.adapters || [];
  const readyAdapters = adapters.filter(
    (adapter) => adapter.status === "ready",
  );
  const adaptersWithBestCheckpoint = readyAdapters.filter(
    (adapter) => adapter.bestCheckpoint,
  );
  const missingBestCheckpointCount =
    readyAdapters.length - adaptersWithBestCheckpoint.length;
  const bestCheckpointCoverage = readyAdapters.length
    ? Math.round(
        (adaptersWithBestCheckpoint.length / readyAdapters.length) * 100,
      )
    : 0;
  return (
    <>
      <div className="rounded-[24px] border border-white/10 bg-white/[0.035] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-semibold text-white">
            {text.localTargets}
          </p>
          <span className="text-xs text-slate-500">{localTargets.length}</span>
        </div>
        <FineTuneLifecycleRegistry
          lifecycle={summary?.lifecycle}
          text={text}
          formatDateTime={formatDateTime}
        />
        <div className="mt-3 space-y-3">
          {localTargets.length ? (
            localTargets.map((target) => (
              <div
                key={target.id}
                className="rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-3 text-xs leading-6 text-slate-300"
              >
                <p className="font-semibold text-white">{target.label}</p>
                <p className="mt-1 text-slate-400">{target.modelDefault}</p>
                <p>
                  {target.parameterScale || "--"} ·{" "}
                  {target.quantizationLabel || "--"}
                </p>
                <p>
                  {target.recommendedContextWindow
                    ? `${Math.round(target.recommendedContextWindow / 1024)}K`
                    : "--"}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {target.sourceUrl ? (
                    <button
                      type="button"
                      onClick={() =>
                        void assetActions.openTargetSource(target.id)
                      }
                      className="rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3 py-1.5 text-[11px] font-semibold text-cyan-100 transition hover:bg-cyan-400/15"
                    >
                      {actionPending[`target-source:${target.id}`]
                        ? text.loading
                        : text.openSource}
                    </button>
                  ) : null}
                  {target.sourcePath ? (
                    <button
                      type="button"
                      onClick={() => void copyValue(target.sourcePath || "")}
                      className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-slate-100 transition hover:bg-white/10"
                    >
                      {text.copyPath}
                    </button>
                  ) : null}
                </div>
              </div>
            ))
          ) : (
            <p className="text-sm text-slate-500">{text.empty}</p>
          )}
        </div>

        <FineTuneReportsPanel
          operations={operations}
          text={text}
          formatDateTime={formatDateTime}
          copyValue={copyValue}
        />
      </div>

      <FineTuneDatasetAssets
        datasets={datasets}
        text={text}
        actionPending={actionPending}
        getDatasetWatchDraft={getDatasetWatchDraft}
        setDatasetWatchDrafts={setDatasetWatchDrafts}
        assetActions={assetActions}
        copyValue={copyValue}
        formatDateTime={formatDateTime}
        formatQualityScore={formatQualityScore}
        formatSampleCount={formatSampleCount}
      />

      <div className="rounded-[24px] border border-white/10 bg-white/[0.035] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-semibold text-white">{text.adapters}</p>
          <span className="text-xs text-slate-500">{adapters.length}</span>
        </div>
        <div className="mt-3 rounded-2xl border border-emerald-300/15 bg-emerald-300/[0.055] p-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-emerald-200">
                {text.bestCheckpointCoverage}: {bestCheckpointCoverage}%
              </p>
              <p className="mt-1 text-xs leading-5 text-emerald-100/80">
                {text.missingBestCheckpoints}: {missingBestCheckpointCount} /{" "}
                {readyAdapters.length}
              </p>
              <p className="mt-2 text-[11px] leading-5 text-slate-400">
                {text.bestCheckpointBackfillHint}
              </p>
            </div>
            <button
              type="button"
              disabled={
                missingBestCheckpointCount <= 0 ||
                Boolean(actionPending["adapter-best-checkpoints"])
              }
              onClick={() => void assetActions.backfillBestCheckpoints()}
              className="shrink-0 rounded-full border border-emerald-300/30 bg-emerald-300/10 px-4 py-2 text-xs font-semibold text-emerald-50 transition enabled:hover:bg-emerald-300/15 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {actionPending["adapter-best-checkpoints"]
                ? text.loading
                : text.backfillBestCheckpoints}
            </button>
          </div>
        </div>
        <div className="mt-3 space-y-3">
          {adapters.length ? (
            adapters.map((adapter) => (
              <FineTuneAdapterCard
                key={adapter.id}
                adapter={adapter}
                text={text}
                actionPending={actionPending}
                formatDateTime={formatDateTime}
                onAttachRuntime={onAttachAdapterRuntime}
                onDetachRuntime={onDetachAdapterRuntime}
                onSendToBenchmark={onRunAdapterBenchmarkHandoff}
                onSendToCompare={onRunAdapterCompareHandoff}
                onRunProofLoop={onRunAdapterProofLoop}
                onRecordLifecycleExportPlan={onRecordLifecycleExportPlan}
                onRunLifecycleRollbackProof={onRunLifecycleRollbackProof}
                onOpenDir={(adapterId) =>
                  void assetActions.openAdapterOutput(adapterId)
                }
                onCopyPath={(outputDir) => void copyValue(outputDir)}
                onOpenSource={(adapterId) =>
                  void assetActions.openAdapterSource(adapterId)
                }
              />
            ))
          ) : (
            <p className="text-sm text-slate-500">{text.empty}</p>
          )}
        </div>
      </div>
    </>
  );
}
