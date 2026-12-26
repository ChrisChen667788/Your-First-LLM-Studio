import { trainingNotice } from "@/features/finetune/training-status";
import { useTrainingText } from "@/features/finetune/use-training-text";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { FineTuneFieldShell as FieldShell } from "./FineTuneFieldShell";
import type { AgentFineTuneDatasetFormat } from "@/lib/agent/types";
import type { DatasetSourceMode, FineTuneDatasetSetupSectionProps } from "./FineTuneSetupSectionTypes";

export function FineTuneDatasetSetupSection({
  text,
  onUseSaved,
  datasetSourceMode,
  setDatasetSourceMode,
  communityImportForm,
  setCommunityImportForm,
  actionPending,
  importCommunityDatasetSource,
  communityDatasetPresets: COMMUNITY_DATASET_PRESETS,
  getPresetLabel,
  getPresetDescription,
  getPresetBestFor,
  getPresetDifficulty,
  getPresetRecommendedSteps,
  getPresetModelFit,
  getPresetLicenseRisk,
  applyCommunityDatasetPreset,
  quickStartCommunityDatasetPreset,
  datasetForm,
  setDatasetForm,
  validateDataset,
  saveDataset,
  canSaveDataset,
  datasetValidation,
  datasetValidationQuality,
  datasetValidationQualityWarnings,
  formatSampleCount,
  formatQualityScore,
  getLicenseRiskLabel,
}: FineTuneDatasetSetupSectionProps & { onUseSaved?: () => void }) {
  const t = useTrainingText();
  const question = t("请精简这句话，明天我们将召开一次会议。", "Shorten this sentence: We will meet tomorrow.", "請精簡這句話，明天我們將召開一次會議。", "다음 문장을 줄여 주세요. 내일 회의를 진행할 예정입니다.", "次の文を短くしてください。明日は会議を開催する予定です。");
  const answer = t("明天开会。", "We meet tomorrow.", "明天開會。", "내일 회의합니다.", "明日、会議を開きます。");
  const sample = datasetForm.format === "instruction-jsonl"
    ? { instruction: question, output: answer }
    : { messages: [{ role: "user", content: question }, { role: "assistant", content: answer }] };
  return (
    <div className="min-w-0 rounded-[24px] border border-white/10 bg-white/[0.035] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
      <div className="tune-dataset-top">
        <div>
          <h2>{text.datasetTitle}</h2>
          <p>{text.datasetHint}</p>
        </div>
        {onUseSaved && (
          <button className="mw-text-link" type="button" onClick={onUseSaved}>
            {t("使用已存数据集", "Use saved data", "使用已存資料集", "저장한 데이터 사용", "保存済みデータを使う")}
            <StudioIcon name="arrow" size={16} />
          </button>
        )}
      </div>
      <div className="mt-4 space-y-3">
        <div className="mw-switch tune-source" role="group" aria-label={text.datasetTitle}>
          {(["local", "community"] as DatasetSourceMode[]).map((mode) => (
            <button
              key={mode}
              aria-pressed={datasetSourceMode === mode}
              type="button"
              onClick={() => setDatasetSourceMode(mode)}
            >
              <span className="tune-source-icon">
                <StudioIcon name={mode === "local" ? "library" : "globe"} size={21} />
              </span>
              <span>
                <b>{mode === "local" ? text.datasetSourceLocal : text.datasetSourceCommunity}</b>
                <small>{mode === "local"
                  ? (t("从本机读取 JSONL", "Use a JSONL file", "從本機讀取 JSONL", "로컬 JSONL 사용", "端末の JSONL を使用"))
                  : (t("浏览示例与公开数据", "Browse preset datasets", "瀏覽示例與公開資料", "예제 및 공개 데이터", "サンプルと公開データ"))}</small>
              </span>
              <span className="tune-choice" aria-hidden="true"/>
            </button>
          ))}
        </div>

        {datasetSourceMode === "community" ? (
          <div className="rounded-3xl border border-cyan-400/20 bg-cyan-400/[0.055] p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-cyan-50">{text.communityDatasetTitle}</p>
                <p className="mt-1 max-w-xl text-xs leading-5 text-cyan-100/70">{text.communityDatasetHint}</p>
              </div>
            </div>
            <details className="mw-disclosure mt-3">
              <summary>{text.communityImportTitle}</summary>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="mt-1 max-w-xl text-xs leading-5 text-slate-400">{text.communityImportHint}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {[
                      text.communityImportGuardDirect,
                      text.communityImportGuardSchema,
                      text.communityImportGuardLimit,
                      text.communityImportGuardLicense,
                    ].map((item) => (
                      <span
                        key={item}
                        className="rounded-full border border-cyan-300/15 bg-cyan-300/10 px-2.5 py-1 text-[10px] font-semibold text-cyan-50/80"
                      >
                        {item}
                      </span>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={
                    !communityImportForm.label.trim() ||
                    !communityImportForm.sourceUrl.trim() ||
                    Boolean(actionPending["dataset-community-import"])
                  }
                  onClick={() => void importCommunityDatasetSource()}
                  className="rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3 py-1.5 text-[11px] font-semibold text-cyan-100 transition enabled:hover:bg-cyan-400/15 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {actionPending["dataset-community-import"] ? text.loading : text.communityImportAction}
                </button>
              </div>
              <div className="mt-3 grid gap-2 lg:grid-cols-2">
                <input
                  aria-label={text.communityImportLabel}
                  value={communityImportForm.label}
                  onChange={(event) =>
                    setCommunityImportForm((current) => ({
                      ...current,
                      label: event.target.value,
                    }))
                  }
                  placeholder={text.communityImportLabel}
                  className="rounded-2xl border border-white/10 bg-black/25 px-3 py-2 text-xs text-white outline-none focus:border-cyan-400/40"
                />
                <input
                  aria-label={text.communityImportSourceLabel}
                  value={communityImportForm.sourceLabel}
                  onChange={(event) =>
                    setCommunityImportForm((current) => ({
                      ...current,
                      sourceLabel: event.target.value,
                    }))
                  }
                  placeholder={text.communityImportSourceLabel}
                  className="rounded-2xl border border-white/10 bg-black/25 px-3 py-2 text-xs text-white outline-none focus:border-cyan-400/40"
                />
                <input
                  aria-label={text.communityImportUrl}
                  value={communityImportForm.sourceUrl}
                  onChange={(event) =>
                    setCommunityImportForm((current) => ({
                      ...current,
                      sourceUrl: event.target.value,
                    }))
                  }
                  placeholder={text.communityImportUrl}
                  className="rounded-2xl border border-white/10 bg-black/25 px-3 py-2 text-xs text-white outline-none focus:border-cyan-400/40 lg:col-span-2"
                />
                <select
                  aria-label={text.communityImportFormat}
                  value={communityImportForm.format}
                  onChange={(event) =>
                    setCommunityImportForm((current) => ({
                      ...current,
                      format: event.target.value as AgentFineTuneDatasetFormat,
                    }))
                  }
                  className="rounded-2xl border border-white/10 bg-black/25 px-3 py-2 text-xs text-white outline-none focus:border-cyan-400/40"
                >
                  <option value="instruction-jsonl">{text.communityImportFormat}: instruction-jsonl</option>
                  <option value="chat-jsonl">{text.communityImportFormat}: chat-jsonl</option>
                </select>
                <input
                  type="number"
                  min={32}
                  max={5000}
                  aria-label={text.communityImportSampleLimit}
                  value={communityImportForm.sampleLimit}
                  onChange={(event) =>
                    setCommunityImportForm((current) => ({
                      ...current,
                      sampleLimit: Number(event.target.value) || 384,
                    }))
                  }
                  placeholder={text.communityImportSampleLimit}
                  className="rounded-2xl border border-white/10 bg-black/25 px-3 py-2 text-xs text-white outline-none focus:border-cyan-400/40"
                />
                <input
                  aria-label={text.communityImportLicense}
                  value={communityImportForm.license}
                  onChange={(event) =>
                    setCommunityImportForm((current) => ({
                      ...current,
                      license: event.target.value,
                    }))
                  }
                  placeholder={text.communityImportLicense}
                  className="rounded-2xl border border-white/10 bg-black/25 px-3 py-2 text-xs text-white outline-none focus:border-cyan-400/40 lg:col-span-2"
                />
              </div>
            </details>
            <div className="mt-3 grid max-h-[430px] gap-3 overflow-auto pr-1">
              {COMMUNITY_DATASET_PRESETS.map((preset) => (
                <div
                  key={preset.id}
                  className="rounded-2xl border border-white/10 bg-slate-950/70 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-white">{getPresetLabel(preset)}</p>
                      <p className="mt-1 text-xs leading-5 text-slate-400">{getPresetDescription(preset)}</p>
                    </div>
                    <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] uppercase tracking-[0.18em] text-slate-300">
                      {preset.source === "Bundled" ? t("内置", "Bundled", "內建", "내장", "内蔵") : preset.source}
                    </span>
                  </div>
                  <details className="mw-disclosure mt-3">
                    <summary>{t("适用场景与许可", "Usage and license", "適用場景與許可", "용도 및 라이선스", "用途とライセンス")}</summary>
                    <div className="grid gap-2 text-xs leading-5 text-slate-400">
                      <p>
                        {text.bestFor}: <span className="text-slate-300">{getPresetBestFor(preset)}</span>
                      </p>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <span className="rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2">
                          {text.difficulty}:{" "}
                          <span className="text-slate-200">{getPresetDifficulty(preset)}</span>
                        </span>
                        <span className="rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2">
                          {text.starterRows}:{" "}
                          <span className="text-slate-200">
                            {t("本机", "Local", "本機", "로컬", "ローカル")} {preset.bootstrapRows} / {t("上游", "Upstream", "上游", "원본", "配布元")} {preset.sampleCount.toLocaleString()}
                          </span>
                        </span>
                        <span className="rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2">
                          {text.recommendedPlan}:{" "}
                          <span className="text-slate-200">
                            {preset.recommendedEpochs} {t("轮", "epochs", "輪", "에포크", "エポック")} · {preset.recommendedSamples.toLocaleString()} {t("行", "rows", "列", "행", "行")}
                          </span>
                        </span>
                        <span className="rounded-2xl border border-cyan-300/15 bg-cyan-400/[0.06] px-3 py-2">
                          {text.modelFit}: <span className="text-cyan-100">{getPresetModelFit(preset)}</span>
                        </span>
                        <span className="rounded-2xl border border-amber-300/15 bg-amber-300/[0.06] px-3 py-2">
                          {text.risk}: <span className="text-amber-100">{getPresetLicenseRisk(preset)}</span>
                        </span>
                        <span className="rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2">
                          {text.license}: <span className="text-slate-200">{preset.license}</span>
                        </span>
                      </div>
                      <p>
                        {getPresetRecommendedSteps(preset)} · {preset.format} · {preset.localPath}
                      </p>
                    </div>
                  </details>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => applyCommunityDatasetPreset(preset)}
                      className="rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3 py-1.5 text-[11px] font-semibold text-cyan-100 transition hover:bg-cyan-400/15"
                    >
                      {text.loadPreset}
                    </button>
                    <button
                      type="button"
                      disabled={actionPending[`dataset-preset-quickstart:${preset.id}`]}
                      onClick={() => void quickStartCommunityDatasetPreset(preset)}
                      className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1.5 text-[11px] font-semibold text-emerald-100 transition enabled:hover:bg-emerald-400/15 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {text.quickStartPreset}
                    </button>
                    <a
                      href={preset.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-slate-100 transition hover:bg-white/10"
                    >
                      {text.sourcePage}
                    </a>
                    {preset.docsUrl ? (
                      <a
                        href={preset.docsUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-slate-100 transition hover:bg-white/10"
                      >
                        {text.docsPage}
                      </a>
                    ) : null}
                    {preset.paperUrl ? (
                      <a
                        href={preset.paperUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-slate-100 transition hover:bg-white/10"
                      >
                        {text.paperPage}
                      </a>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        <div className="tune-data-grid">
          <FieldShell
            label={text.datasetLabel}
            helper={
              t("显示在训练配方和任务记录中。", "Name shown in recipe selection and job history.", "顯示在訓練配方和任務記錄中。", "학습 설정과 작업 기록에 표시됩니다.", "レシピとジョブ履歴に表示されます。")
            }
          >
            <input
              value={datasetForm.label}
              onChange={(event) =>
                setDatasetForm((current) => ({
                  ...current,
                  label: event.target.value,
                }))
              }
              placeholder={t("例如，客服对话样本", "e.g. Support conversations", "例如，客服對話樣本", "예시, 고객 지원 대화", "例、お客様対応の会話")}
              className="w-full rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-white outline-none"
            />
          </FieldShell>
          <FieldShell
            label={text.datasetPath}
            helper={
              t("填写本机 JSONL 文件的完整路径。使用社区预设时会自动填入。", "Local JSONL path. Community presets fill this with a bundled starter file.", "填寫本機 JSONL 檔案的完整路徑。使用社群預設時會自動填入。", "로컬 JSONL 파일의 전체 경로를 입력하세요. 사전 설정은 자동으로 입력됩니다.", "JSONL の絶対パスを入力します。プリセットは自動入力されます。")
            }
          >
            <input
              value={datasetForm.sourcePath}
              onChange={(event) =>
                setDatasetForm((current) => ({
                  ...current,
                  sourcePath: event.target.value,
                }))
              }
              spellCheck={false}
              placeholder={t("/路径/训练数据.jsonl", "/path/to/dataset.jsonl", "/路徑/訓練資料.jsonl", "/경로/학습데이터.jsonl", "/パス/学習データ.jsonl")}
              className="w-full rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-white outline-none"
            />
          </FieldShell>
          <FieldShell
            label={text.datasetFormat}
            helper={
              datasetForm.format === "chat-jsonl"
                ? t("每行包含一个 messages 对话数组。", "Each row has a messages array.", "每列包含一個 messages 對話陣列。", "각 행에 messages 배열이 필요합니다.", "各行に messages 配列が必要です。")
                : t("每行包含 instruction 与 output 两个字段。", "Each row has instruction and output fields.", "每列包含 instruction 和 output 兩個欄位。", "각 행에 instruction과 output 필드가 필요합니다.", "各行に instruction と output が必要です。")
            }
          >
            <select
              value={datasetForm.format}
              onChange={(event) =>
                setDatasetForm((current) => ({
                  ...current,
                  format: event.target.value as AgentFineTuneDatasetFormat,
                }))
              }
              className="w-full rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-white outline-none"
            >
              <option value="chat-jsonl">chat-jsonl</option>
              <option value="instruction-jsonl">instruction-jsonl</option>
            </select>
          </FieldShell>
        </div>
        <details className="mw-disclosure tune-schema">
          <summary>{t("查看单行示例", "Example row", "檢視單行示例", "한 줄 예제", "1 行の例")} · {datasetForm.format}</summary>
          <pre dir="ltr">{JSON.stringify(sample)}</pre>
        </details>
        <details className="mw-disclosure">
          <summary>{t("社区数据更新设置", "Community update settings", "社群資料更新設定", "커뮤니티 데이터 갱신 설정", "コミュニティデータの更新設定")}</summary>
          <div className="grid gap-3 sm:grid-cols-2">
            <FieldShell
              label={text.upstreamQuery}
              helper={
                t("用于定期检查开源社区是否有新微调数据集。", "Query used for scheduled community dataset discovery.", "用於定期檢查開源社群是否有新微調資料集。", "공개된 미세 조정 데이터 세트를 주기적으로 확인합니다.", "公開された微調整用データセットを定期的に確認します。")
              }
            >
              <input
                value={datasetForm.upstreamQuery}
                onChange={(event) =>
                  setDatasetForm((current) => ({
                    ...current,
                    upstreamQuery: event.target.value,
                  }))
                }
                placeholder={text.upstreamQuery}
                className="w-full rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-white outline-none"
              />
            </FieldShell>
            <FieldShell
              label={text.refreshCadence}
              helper={
                t("后台监听器多久刷新一次上游候选数据集。", "How often the admin watcher should refresh upstream candidates.", "後台監聽器多久重新整理一次上游候選資料集。", "백그라운드에서 원본을 확인할 간격입니다.", "配布元をバックグラウンドで確認する間隔です。")
              }
            >
              <input
                value={datasetForm.refreshCadenceHours}
                onChange={(event) =>
                  setDatasetForm((current) => ({
                    ...current,
                    refreshCadenceHours: Number(event.target.value) || current.refreshCadenceHours,
                  }))
                }
                placeholder={text.refreshCadence}
                className="w-full rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-white outline-none"
              />
            </FieldShell>
          </div>
        </details>
        <div className="tune-save-strip flex flex-wrap gap-3 items-center">
          <button
            type="button"
            disabled={!datasetForm.sourcePath.trim()}
            onClick={() => void validateDataset()}
            className={canSaveDataset ? "mw-action" : "mw-primary"}
          >
            {text.datasetValidate}
          </button>
          <button
            type="button"
            disabled={!canSaveDataset}
            onClick={() => void saveDataset()}
            className={canSaveDataset ? "mw-primary" : "mw-action"}
          >
            {text.datasetSave}
          </button>
          {!canSaveDataset && (
            <span className="tune-help">
              {!datasetForm.sourcePath.trim()
                ? t("填写 JSONL 文件路径，或载入社区预设。", "Enter a JSONL path or load a community preset.", "填寫 JSONL 檔案路徑，或載入社群預設。", "JSONL 경로를 입력하거나 사전 설정을 불러오세요.", "JSONL のパスを入力するか、プリセットを読み込んでください。")
                : !datasetForm.label.trim()
                  ? t("保存前请填写数据集名称。", "Name the dataset before saving.", "儲存前請填寫資料集名稱。", "저장하기 전에 데이터 세트 이름을 입력하세요.", "保存する前にデータセット名を入力してください。")
                  : t("文件校验通过后即可保存。", "Validate the file before saving.", "檔案驗證通過後即可儲存。", "파일 검증을 통과하면 저장할 수 있습니다.", "ファイルの検証が完了すると保存できます。")}
            </span>
          )}
        </div>
      </div>

      {datasetValidation || datasetValidationQuality ? (
        <div className="mt-4 space-y-3 rounded-2xl border border-white/10 bg-slate-950/70 p-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
            <span
              className={`rounded-full px-2.5 py-1 ${
                datasetValidation
                  ? datasetValidation.ok
                    ? "bg-emerald-400/15 text-emerald-100"
                    : "bg-rose-400/15 text-rose-100"
                  : "bg-cyan-400/15 text-cyan-100"
              }`}
            >
              {datasetValidation
                ? datasetValidation.ok
                  ? (t("校验通过", "Valid", "驗證通過", "검증 통과", "検証済み"))
                  : (t("校验未通过", "Invalid", "驗證未通過", "검증 실패", "検証失敗"))
                : t("质量预检", "QUALITY PREFLIGHT", "品質預檢", "품질 사전 확인", "品質の事前確認")}
            </span>
            <span>{datasetValidation?.format || datasetForm.format}</span>
            <span>
              {formatSampleCount(
                datasetValidation?.sampleCount ??
                  datasetValidationQuality?.sampledRows ??
                  datasetValidationQuality?.convertedRows ??
                  datasetValidationQuality?.downloadedRows,
              )}{" "}
              {t("条样本", "samples", "條樣本", "개 샘플", "件のサンプル")}
            </span>
            {!datasetValidation ? (
              <span className="rounded-full border border-amber-300/20 bg-amber-300/10 px-2.5 py-1 text-amber-100">
                {t("保存前请先校验", "Validate before saving", "儲存前請先驗證", "저장 전 검증 필요", "保存前に検証してください")}
              </span>
            ) : null}
          </div>
          {datasetValidationQuality ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded-2xl border border-cyan-400/15 bg-cyan-400/[0.06] px-3 py-3">
                <p className="text-[10px] uppercase tracking-[0.22em] text-cyan-200/80">{text.qualityScore}</p>
                <p className="mt-1 text-lg font-semibold text-white">
                  {formatQualityScore(datasetValidationQuality.score)}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-3">
                <p className="text-[10px] uppercase tracking-[0.22em] text-slate-500">{text.licenseRisk}</p>
                <p className="mt-1 text-lg font-semibold text-white">
                  {getLicenseRiskLabel(datasetValidationQuality.licenseRisk)}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-black/20 px-3 py-3">
                <p className="text-[10px] uppercase tracking-[0.22em] text-slate-500">{text.convertedRows}</p>
                <p className="mt-1 text-sm font-semibold text-slate-100">
                  {formatSampleCount(datasetValidationQuality.convertedRows || datasetValidation?.sampleCount)}{" "}
                  /{" "}
                  {formatSampleCount(datasetValidationQuality.downloadedRows || datasetValidation?.sampleCount)}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-black/20 px-3 py-3">
                <p className="text-[10px] uppercase tracking-[0.22em] text-slate-500">
                  {text.recommendedSteps}
                </p>
                <p className="mt-1 text-sm font-semibold text-slate-100">
                  {datasetValidationQuality.recommendedSteps
                    ? `${datasetValidationQuality.recommendedSteps.min}-${datasetValidationQuality.recommendedSteps.max}`
                    : "--"}
                </p>
              </div>
              {datasetValidationQuality.schemaConversion ? (
                <p className="sm:col-span-2 rounded-2xl border border-white/10 bg-white/[0.035] px-3 py-2 text-xs leading-5 text-slate-400">
                  {datasetValidationQuality.schemaConversion}
                </p>
              ) : null}
              {datasetValidationQualityWarnings.length ? (
                <div className="sm:col-span-2 rounded-2xl border border-amber-300/15 bg-amber-300/[0.055] px-3 py-2">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-amber-100/70">
                    {text.warnings}
                  </p>
                  <ul className="mt-1 space-y-1 text-xs leading-5 text-amber-100">
                    {datasetValidationQualityWarnings.map((warning) => (
                      <li key={warning}>- {trainingNotice(t, warning)}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {datasetValidationQuality.piiRiskRows || datasetValidationQuality.duplicateRows ? (
                <p className="sm:col-span-2 rounded-2xl border border-amber-400/15 bg-amber-400/[0.06] px-3 py-2 text-xs leading-5 text-amber-100">
                  {t("疑似隐私行", "Potentially private rows", "疑似隱私資料列", "개인정보 의심 행", "個人情報を含む可能性のある行")} {datasetValidationQuality.piiRiskRows || 0} · {text.duplicateRows} {datasetValidationQuality.duplicateRows || 0}
                </p>
              ) : null}
            </div>
          ) : null}
          {datasetValidation?.preview.length ? (
            <div>
              <p className="text-[11px] uppercase tracking-[0.22em] text-slate-500">{text.preview}</p>
              <div className="mt-2 space-y-2">
                {datasetValidation.preview.map((item) => (
                  <div
                    key={`preview:${item.index}`}
                    className="rounded-2xl border border-white/10 bg-black/20 px-3 py-3"
                  >
                    <p className="text-[11px] uppercase tracking-[0.22em] text-slate-500">#{item.index}</p>
                    <p className="mt-2 text-xs leading-6 text-slate-200">{item.inputPreview}</p>
                    <p className="mt-2 text-xs leading-6 text-cyan-100">{item.outputPreview}</p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
          {datasetValidation?.warnings.length ? (
            <div>
              <p className="text-[11px] uppercase tracking-[0.22em] text-amber-200">{text.warnings}</p>
              <ul className="mt-2 space-y-1 text-xs leading-6 text-amber-100">
                {datasetValidation.warnings.map((warning) => (
                  <li key={warning}>- {trainingNotice(t, warning)}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {datasetValidation?.errors.length ? (
            <div>
              <p className="text-[11px] uppercase tracking-[0.22em] text-rose-200">{text.errors}</p>
              <ul className="mt-2 space-y-1 text-xs leading-6 text-rose-100">
                {datasetValidation.errors.map((error) => (
                  <li key={error}>- {trainingNotice(t, error)}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
