"use client";

import type { Dispatch, SetStateAction } from "react";
import type { AgentFineTuneSummary } from "@/lib/agent/types";
import type { FineTuneExportFormState } from "@/features/finetune/run-state";
import { FineTuneFieldShell as FieldShell } from "./FineTuneFieldShell";

type FineTuneExportRunSectionProps = {
  text: Record<string, string>;
  isEnglish: boolean;
  summary?: AgentFineTuneSummary | null;
  exportForm: FineTuneExportFormState;
  setExportForm: Dispatch<SetStateAction<FineTuneExportFormState>>;
  exportReadiness: string;
  actionPending: Record<string, boolean>;
  runExportAdapter: () => Promise<void> | void;
  exportAdapterCommandPreview: string;
  copyValue: (value: string, message?: string) => void | Promise<void>;
};

export function FineTuneExportRunSection(props: FineTuneExportRunSectionProps) {
  const {
    text,
    isEnglish,
    summary,
    exportForm,
    setExportForm,
    exportReadiness,
    actionPending,
    runExportAdapter,
    exportAdapterCommandPreview,
    copyValue,
  } = props;
  return (
    <div className="mt-4 grid gap-3 xl:grid-cols-[0.9fr_0.9fr_1.15fr]">
      <div className="rounded-3xl border border-cyan-300/15 bg-cyan-400/[0.055] p-4">
        <p className="text-sm font-semibold text-white">
          {text.exportConsoleTitle}
        </p>
        <p className="mt-2 text-xs leading-6 text-cyan-50/70">
          {text.exportConsoleHint}
        </p>
        <FieldShell
          label={text.exportAdapter}
          helper={
            isEnglish
              ? "Pick the adapter artifact to package for deployment."
              : "选择要打包部署的 adapter 产物。"
          }
          className="mt-4"
        >
          <select
            value={exportForm.adapterId}
            onChange={(event) =>
              setExportForm((current) => ({
                ...current,
                adapterId: event.target.value,
              }))
            }
            className="w-full rounded-2xl border border-white/10 bg-slate-950/80 px-4 py-3 text-sm text-white outline-none"
          >
            <option value="">{text.exportAdapter}</option>
            {(summary?.adapters || []).map((adapter) => (
              <option key={adapter.id} value={adapter.id}>
                {adapter.adapterName} · {adapter.status}
              </option>
            ))}
          </select>
        </FieldShell>
      </div>

      <div className="rounded-3xl border border-white/10 bg-slate-950/70 p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <FieldShell
            label={text.exportFormat}
            helper={
              isEnglish
                ? "Adapter bundle is safest; merged/gguf are deployment-oriented follow-ups."
                : "Adapter bundle 最安全；merged / gguf 偏部署导出。"
            }
          >
            <select
              value={exportForm.exportFormat}
              onChange={(event) =>
                setExportForm((current) => ({
                  ...current,
                  exportFormat: event.target
                    .value as FineTuneExportFormState["exportFormat"],
                }))
              }
              className="w-full rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-sm text-white outline-none focus:border-cyan-400/40"
            >
              <option value="adapter-bundle">adapter-bundle</option>
              <option value="merged-mlx">merged-mlx</option>
              <option value="gguf">gguf</option>
            </select>
          </FieldShell>
          <FieldShell
            label={text.exportQuantization}
            helper={
              isEnglish
                ? "Keep none for lossless adapter bundles; q8/q4 for smaller deployables."
                : "无损 adapter bundle 选 none；q8/q4 用于更小部署产物。"
            }
          >
            <select
              value={exportForm.quantization}
              onChange={(event) =>
                setExportForm((current) => ({
                  ...current,
                  quantization: event.target
                    .value as FineTuneExportFormState["quantization"],
                }))
              }
              className="w-full rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-sm text-white outline-none focus:border-cyan-400/40"
            >
              <option value="none">none</option>
              <option value="q8">q8</option>
              <option value="q4">q4</option>
            </select>
          </FieldShell>
          <FieldShell
            label={text.exportShardSize}
            helper={
              isEnglish
                ? "Large merged exports can be split for upload and sync."
                : "较大的合并导出可按分片大小拆分，便于上传同步。"
            }
          >
            <input
              type="number"
              min={1}
              step={1}
              value={exportForm.maxShardSizeGb}
              onChange={(event) => {
                const nextValue = Number(event.target.value);
                if (!Number.isFinite(nextValue)) return;
                setExportForm((current) => ({
                  ...current,
                  maxShardSizeGb: nextValue,
                }));
              }}
              className="w-full rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-sm text-white outline-none focus:border-cyan-400/40"
            />
          </FieldShell>
          <FieldShell
            label={text.exportHubId}
            helper={
              isEnglish
                ? "Optional repository id if this export will be published later."
                : "如果后续要发布到 Hub，可先填可选仓库 ID。"
            }
          >
            <input
              value={exportForm.hubId}
              onChange={(event) =>
                setExportForm((current) => ({
                  ...current,
                  hubId: event.target.value,
                }))
              }
              placeholder="username/model-name"
              className="w-full rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-sm text-white outline-none focus:border-cyan-400/40"
            />
          </FieldShell>
        </div>
        <FieldShell
          label={text.exportOutputDir}
          helper={
            isEnglish
              ? "Defaults to an export folder next to the adapter output."
              : "默认导出到 adapter 产物旁边的 export 文件夹。"
          }
          className="mt-3"
        >
          <input
            value={exportForm.outputDir}
            onChange={(event) =>
              setExportForm((current) => ({
                ...current,
                outputDir: event.target.value,
              }))
            }
            className="w-full rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-sm text-white outline-none focus:border-cyan-400/40"
          />
        </FieldShell>
        <label className="mt-3 flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.035] px-3 py-2 text-xs font-semibold text-slate-200">
          <input
            type="checkbox"
            checked={exportForm.includeDatasetCard}
            onChange={(event) =>
              setExportForm((current) => ({
                ...current,
                includeDatasetCard: event.target.checked,
              }))
            }
          />
          {text.exportIncludeDatasetCard}
        </label>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <FieldShell
            label={text.exportPublishTarget || "Publish target"}
            helper={
              isEnglish
                ? "Select where the package is intended to land; local keeps it as a private bundle."
                : "选择导出包的目标平台；local 表示仅作为本地私有 bundle。"
            }
          >
            <select
              value={exportForm.publishTarget}
              onChange={(event) =>
                setExportForm((current) => ({
                  ...current,
                  publishTarget: event.target
                    .value as FineTuneExportFormState["publishTarget"],
                }))
              }
              className="w-full rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-sm text-white outline-none focus:border-cyan-400/40"
            >
              <option value="local">local</option>
              <option value="huggingface">huggingface</option>
              <option value="modelscope">modelscope</option>
            </select>
          </FieldShell>
          <FieldShell
            label={text.exportSecretScanStatus || "Secret scan"}
            helper={
              isEnglish
                ? "Do not publish until secret scan status is passed."
                : "secret scan 通过前不要公开发布。"
            }
          >
            <select
              value={exportForm.secretScanStatus}
              onChange={(event) =>
                setExportForm((current) => ({
                  ...current,
                  secretScanStatus: event.target
                    .value as FineTuneExportFormState["secretScanStatus"],
                }))
              }
              className="w-full rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-sm text-white outline-none focus:border-cyan-400/40"
            >
              <option value="not-run">not-run</option>
              <option value="passed">passed</option>
              <option value="needs-review">needs-review</option>
            </select>
          </FieldShell>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <label className="flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.035] px-3 py-2 text-xs font-semibold text-slate-200">
            <input
              type="checkbox"
              checked={exportForm.licenseReviewed}
              onChange={(event) =>
                setExportForm((current) => ({
                  ...current,
                  licenseReviewed: event.target.checked,
                }))
              }
            />
            {text.exportLicenseReviewed || "License reviewed"}
          </label>
          <label className="flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.035] px-3 py-2 text-xs font-semibold text-slate-200">
            <input
              type="checkbox"
              checked={exportForm.datasetAttributionReviewed}
              onChange={(event) =>
                setExportForm((current) => ({
                  ...current,
                  datasetAttributionReviewed: event.target.checked,
                }))
              }
            />
            {text.exportDatasetAttribution || "Dataset attribution reviewed"}
          </label>
        </div>
        <FieldShell
          label={text.exportSamplePrompts || "Sample prompts"}
          helper={
            isEnglish
              ? "One prompt per line; these go into the model card and release checklist."
              : "每行一个提示词，会写入模型卡和发布检查清单。"
          }
          className="mt-3"
        >
          <textarea
            value={exportForm.samplePrompts}
            rows={3}
            onChange={(event) =>
              setExportForm((current) => ({
                ...current,
                samplePrompts: event.target.value,
              }))
            }
            className="w-full resize-y rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-sm text-white outline-none focus:border-cyan-400/40"
          />
        </FieldShell>
        <FieldShell
          label={text.exportKnownLimitations || "Known limitations"}
          helper={
            isEnglish
              ? "Make validation scope explicit before publishing."
              : "公开发布前明确验证范围和已知限制。"
          }
          className="mt-3"
        >
          <textarea
            value={exportForm.knownLimitations}
            rows={3}
            onChange={(event) =>
              setExportForm((current) => ({
                ...current,
                knownLimitations: event.target.value,
              }))
            }
            className="w-full resize-y rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-sm text-white outline-none focus:border-cyan-400/40"
          />
        </FieldShell>
      </div>

      <div className="rounded-3xl border border-white/10 bg-slate-950/70 p-4">
        <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-500">
            {text.exportReadiness}
          </p>
          <p className="mt-2 text-sm leading-6 text-slate-200">
            {exportReadiness}
          </p>
          <p className="mt-2 rounded-2xl border border-amber-400/20 bg-amber-400/10 px-3 py-2 text-xs leading-5 text-amber-100">
            {text.exportApiPlanned}
          </p>
          <button
            type="button"
            disabled={
              !exportForm.adapterId ||
              Boolean(actionPending["export-adapter-run"])
            }
            onClick={() => void runExportAdapter()}
            className="mt-3 w-full rounded-2xl border border-cyan-300/35 bg-cyan-400/15 px-4 py-3 text-sm font-semibold text-cyan-50 transition enabled:hover:bg-cyan-400/20 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {actionPending["export-adapter-run"]
              ? text.loading
              : text.exportRun}
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-500">
            {text.commandPreview}
          </p>
          <button
            type="button"
            onClick={() =>
              void copyValue(
                exportAdapterCommandPreview,
                text.adapterCommandCopied,
              )
            }
            className="rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3 py-1.5 text-[11px] font-semibold text-cyan-100 transition hover:bg-cyan-400/15"
          >
            {text.copyCommand}
          </button>
        </div>
        <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-2xl border border-white/10 bg-black/25 p-3 text-[11px] leading-5 text-slate-200">
          {exportAdapterCommandPreview}
        </pre>
      </div>
    </div>
  );
}
