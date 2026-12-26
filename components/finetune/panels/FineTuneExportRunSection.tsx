"use client";

import { trainingStatus } from "@/features/finetune/training-status";
import { useTrainingText } from "@/features/finetune/use-training-text";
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
  const t = useTrainingText();
  const {
    text,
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
    <div className="tune-operation mt-4 grid gap-3 xl:grid-cols-[0.9fr_0.9fr_1.15fr]">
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
            t("选择要打包部署的适配器。", "Pick the adapter artifact to package for deployment.", "選擇要打包部署的轉接器。", "배포 패키지에 넣을 어댑터를 선택하세요.", "配布用にまとめるアダプターを選びます。")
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
                {adapter.adapterName} · {trainingStatus(t, adapter.status)}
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
              t("一般建议选择适配器包。合并模型和 GGUF 更适合部署。", "Use the adapter package for portability. Merged models and GGUF are intended for deployment.", "一般建議選擇轉接器包。合併模型和 GGUF 更適合部署。", "일반적으로 어댑터 패키지를 권장합니다. merged와 GGUF는 배포용입니다.", "通常はアダプター一式を推奨します。merged と GGUF は配布向けです。")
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
              t("无损保存选 none，缩小体积选 q8 或 q4。", "Keep none for lossless adapter bundles; q8/q4 for smaller deployables.", "無損儲存選 none，縮小體積選 q8 或 q4。", "무손실 저장에는 none, 용량을 줄이려면 q8 또는 q4를 사용하세요.", "可逆保存には none、軽量化には q8 または q4 を使います。")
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
              <option value="none">{t("不量化", "None", "不量化", "양자화 안 함", "量子化なし")}</option>
              <option value="q8">q8</option>
              <option value="q4">q4</option>
            </select>
          </FieldShell>
          <FieldShell
            label={text.exportShardSize}
            helper={
              t("较大的合并导出可按分片大小拆分，便于上传同步。", "Large merged exports can be split for upload and sync.", "較大的合併匯出可按分割大小拆分，便於上傳同步。", "큰 파일은 업로드하기 좋은 크기로 분할할 수 있습니다.", "大きな出力はアップロードしやすいサイズに分割できます。")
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
              t("如果后续要发布到 Hub，可先填可选仓库 ID。", "Optional repository id if this export will be published later.", "如果後續要發佈到 Hub，可先填可選倉庫 ID。", "Hub에 게시할 경우 저장소 ID를 입력할 수 있습니다.", "Hub で公開する場合はリポジトリ ID を入力できます。")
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
            t("默认导出到适配器旁边的 export 文件夹。", "Defaults to an export folder next to the adapter output.", "預設匯出到轉接器旁邊的 export 資料夾。", "기본적으로 어댑터 옆의 export 폴더에 저장합니다.", "既定ではアダプターの隣にある export フォルダーに保存します。")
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
              t("选择目标平台。local 仅保存在本机。", "Select where the package is intended to land; local keeps it as a private bundle.", "選擇目標平台。local 僅儲存在本機。", "대상을 선택하세요. local은 기기 내 비공개 파일입니다.", "出力先を選びます。local は端末内の非公開ファイルです。")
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
              <option value="local">{t("仅本机", "Local only", "僅本機", "로컬 전용", "ローカルのみ")}</option>
              <option value="huggingface">huggingface</option>
              <option value="modelscope">modelscope</option>
            </select>
          </FieldShell>
          <FieldShell
            label={text.exportSecretScanStatus || "Secret scan"}
            helper={
              t("通过密钥扫描前请勿公开发布。", "Do not publish until secret scan status is passed.", "通過密鑰掃描前請勿公開發佈。", "비밀 정보 검사를 통과하기 전에는 공개하지 마세요.", "機密情報の検査に合格するまで公開しないでください。")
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
              <option value="not-run">{t("未检查", "Not checked", "未檢查", "미확인", "未確認")}</option>
              <option value="passed">{t("已通过", "Passed", "已通過", "통과", "合格")}</option>
              <option value="needs-review">{t("需复核", "Review required", "需複核", "검토 필요", "要確認")}</option>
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
            t("每行一个提示词，会写入模型卡和发布检查清单。", "One prompt per line; these go into the model card and release checklist.", "每行一個提示詞，會寫入模型卡和發佈檢查清單。", "한 줄에 하나씩 입력하세요. 모델 카드와 게시 점검표에 기록됩니다.", "1 行に 1 件ずつ記入します。モデルカードと公開チェックリストに記載されます。")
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
            t("公开发布前明确验证范围和已知限制。", "Make validation scope explicit before publishing.", "公開發佈前明確驗證範圍和已知限制。", "공개 전에 검증 범위와 알려진 제약을 명시하세요.", "公開前に検証範囲と既知の制約を明記してください。")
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
        <pre tabIndex={0} className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-2xl border border-white/10 bg-black/25 p-3 text-[11px] leading-5 text-slate-200">
          {exportAdapterCommandPreview}
        </pre>
      </div>
    </div>
  );
}
