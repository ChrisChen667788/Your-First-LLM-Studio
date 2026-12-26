"use client";

import { useTrainingText } from "@/features/finetune/use-training-text";
import { StudioIcon } from "@/components/layout/StudioIcon";

import type { Dispatch, SetStateAction } from "react";
import type {
  AgentFineTuneAdapterArtifact,
  AgentFineTuneSummary,
} from "@/lib/agent/types";
import type {
  FineTuneEvaluateFormState,
  FineTuneEvalMetric,
} from "@/features/finetune/run-state";
import { FineTuneFieldShell as FieldShell } from "./FineTuneFieldShell";

type FineTuneEvaluateRunSectionProps = {
  text: Record<string, string>;
  isEnglish: boolean;
  summary?: AgentFineTuneSummary | null;
  evaluateForm: FineTuneEvaluateFormState;
  setEvaluateForm: Dispatch<SetStateAction<FineTuneEvaluateFormState>>;
  evaluateCheckpointOptions: Array<{ path: string; label: string }>;
  toggleEvaluateMetric: (metric: FineTuneEvalMetric) => void;
  evaluationReadiness: string;
  selectedEvaluateAdapter?: AgentFineTuneAdapterArtifact | null;
  actionPending: Record<string, boolean>;
  runEvaluation: () => Promise<void> | void;
  evaluateCommandPreview: string;
  evaluateYamlPreview: string;
  copyValue: (value: string, message?: string) => void | Promise<void>;
};

export function FineTuneEvaluateRunSection(
  props: FineTuneEvaluateRunSectionProps,
) {
  const t = useTrainingText();
  const {
    text,
    summary,
    evaluateForm,
    setEvaluateForm,
    evaluateCheckpointOptions,
    toggleEvaluateMetric,
    evaluationReadiness,
    selectedEvaluateAdapter,
    actionPending,
    runEvaluation,
    evaluateCommandPreview,
    evaluateYamlPreview,
    copyValue,
  } = props;
  return (
    <div className="tune-operation mt-4 grid gap-3 xl:grid-cols-[0.9fr_0.9fr_1.15fr]">
      <div className="rounded-3xl border border-cyan-300/15 bg-cyan-400/[0.055] p-4">
        <p className="text-sm font-semibold text-white">
          {text.evaluateConsoleTitle}
        </p>
        <p className="mt-2 text-xs leading-6 text-cyan-50/70">
          {text.evaluateConsoleHint}
        </p>
        <FieldShell
          label={text.evalDataset}
          helper={
            t("建议选择验证集或留出集；已保存数据集会直接出现在这里。", "Use a validation or held-out dataset; saved datasets are available immediately.", "建議選擇驗證集或留出集；已儲存資料集會直接出現在這裡。", "저장한 데이터 중 검증용 또는 학습에 쓰지 않은 데이터를 선택하세요.", "保存済みデータから検証用または未使用のデータを選んでください。")
          }
          className="mt-4"
        >
          <select
            value={evaluateForm.datasetId}
            onChange={(event) =>
              setEvaluateForm((current) => ({
                ...current,
                datasetId: event.target.value,
              }))
            }
            className="w-full rounded-2xl border border-white/10 bg-slate-950/80 px-4 py-3 text-sm text-white outline-none"
          >
            <option value="">{text.evalDataset}</option>
            {(summary?.datasets || []).map((dataset) => (
              <option key={dataset.id} value={dataset.id}>
                {dataset.label}
              </option>
            ))}
          </select>
        </FieldShell>
        <FieldShell
          label={text.evalCheckpoint}
          helper={text.evalCheckpointHelper}
          className="mt-4"
        >
          <select
            value={evaluateForm.checkpointPath}
            onChange={(event) =>
              setEvaluateForm((current) => ({
                ...current,
                checkpointPath: event.target.value,
              }))
            }
            className="w-full rounded-2xl border border-white/10 bg-slate-950/80 px-4 py-3 text-sm text-white outline-none"
          >
            <option value="">{text.evalCheckpoint}</option>
            {evaluateCheckpointOptions.map((option) => (
              <option key={option.path} value={option.path}>
                {option.label}
              </option>
            ))}
          </select>
          <input
            aria-label={t("手动输入检查点路径", "Enter checkpoint path", "手動輸入檢查點路徑", "체크포인트 경로 직접 입력", "チェックポイントのパスを手入力")}
            value={evaluateForm.checkpointPath}
            onChange={(event) =>
              setEvaluateForm((current) => ({
                ...current,
                checkpointPath: event.target.value,
              }))
            }
            placeholder={t("或输入检查点路径", "Or enter a checkpoint path", "或輸入檢查點路徑", "또는 체크포인트 경로 입력", "またはチェックポイントのパスを入力")}
            className="mt-2 w-full rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-xs text-white outline-none focus:border-cyan-400/40"
          />
        </FieldShell>
      </div>

      <div className="rounded-3xl border border-white/10 bg-slate-950/70 p-4">
        <p className="text-sm font-semibold text-white">
          {text.evalGeneration}
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {[
            {
              key: "maxSamples",
              label: text.evalMaxSamples,
              min: 1,
              step: 1,
            },
            {
              key: "maxNewTokens",
              label: text.evalMaxNewTokens,
              min: 16,
              step: 16,
            },
            {
              key: "temperature",
              label: text.evalTemperature,
              min: 0,
              step: 0.1,
            },
            { key: "topP", label: text.evalTopP, min: 0, step: 0.05 },
          ].map((field) => (
            <FieldShell
              key={field.key}
              label={field.label}
              helper={
                field.key === "maxSamples"
                  ? t("限制评估样本数，避免本地冒烟跑太久。", "Caps evaluation rows so local smoke runs stay short.", "限制評估樣本數，避免本機冒煙跑太久。", "빠른 테스트에는 샘플 수를 제한하세요.", "短時間のテストではサンプル数を制限します。")
                  : field.key === "maxNewTokens"
                    ? t("限制每条样本的最大生成长度。", "Caps generated answer length for each sample.", "限制每條樣本的最大生成長度。", "샘플당 생성 길이 한도입니다.", "サンプルごとの生成上限です。")
                    : field.key === "temperature"
                      ? t("较低温度可减少评估时的采样噪声。", "Lower values reduce sampling noise during evaluation.", "較低溫度可減少評估時的採樣噪聲。", "온도가 낮으면 평가 결과의 편차가 줄어듭니다.", "低い温度で評価時のばらつきを抑えます。")
                      : t("核采样阈值，评估时建议保持不变。", "Controls nucleus sampling; keep stable for repeatable evals.", "核採樣閾值，評估時建議保持不變。", "누적 확률 기준입니다. 평가 중에는 고정하세요.", "核サンプリングのしきい値です。評価中は固定してください。")
              }
            >
              <input
                type="number"
                min={field.min}
                step={field.step}
                value={
                  evaluateForm[
                    field.key as keyof Pick<
                      FineTuneEvaluateFormState,
                      "maxSamples" | "maxNewTokens" | "temperature" | "topP"
                    >
                  ]
                }
                onChange={(event) => {
                  const nextValue = Number(event.target.value);
                  if (!Number.isFinite(nextValue)) return;
                  setEvaluateForm((current) => ({
                    ...current,
                    [field.key]: nextValue,
                  }));
                }}
                className="w-full rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-sm text-white outline-none focus:border-cyan-400/40"
              />
            </FieldShell>
          ))}
        </div>
        <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.035] p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-500">
            {text.evalMetrics}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {(
              [
                "loss",
                "rouge-l",
                "bleu",
                "exact-match",
                "token-overlap-f1",
                "latency",
                "math-equivalence",
                "json-validity",
              ] as FineTuneEvalMetric[]
            ).map((metric) => (
              <button
                key={metric}
                aria-pressed={evaluateForm.metrics.includes(metric)}
                type="button"
                onClick={() => toggleEvaluateMetric(metric)}
                className={`rounded-full border px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] transition ${
                  evaluateForm.metrics.includes(metric)
                    ? "border-cyan-300/40 bg-cyan-400/15 text-cyan-50"
                    : "border-white/10 bg-white/[0.04] text-slate-400 hover:bg-white/[0.08]"
                }`}
              >
                <StudioIcon name={evaluateForm.metrics.includes(metric)?"check":"plus"} size={14}/> {metric}
              </button>
            ))}
          </div>
          <label className="mt-3 flex items-center gap-2 text-xs font-semibold text-slate-200">
            <input
              type="checkbox"
              checked={evaluateForm.savePredictions}
              onChange={(event) =>
                setEvaluateForm((current) => ({
                  ...current,
                  savePredictions: event.target.checked,
                }))
              }
            />
            {text.evalSavePredictions}
          </label>
        </div>
      </div>

      <div className="rounded-3xl border border-white/10 bg-slate-950/70 p-4">
        <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-500">
            {text.evalReadiness}
          </p>
          <p className="mt-2 text-sm leading-6 text-slate-200">
            {evaluationReadiness}
          </p>
          <p className="mt-2 rounded-2xl border border-amber-400/20 bg-amber-400/10 px-3 py-2 text-xs leading-5 text-amber-100">
            {text.evalApiPlanned}
          </p>
          <button
            type="button"
            disabled={
              !evaluateForm.datasetId ||
              !evaluateForm.checkpointPath.trim() ||
              !selectedEvaluateAdapter?.id ||
              Boolean(actionPending["evaluation-run"])
            }
            onClick={() => void runEvaluation()}
            className="mt-3 w-full rounded-2xl border border-cyan-300/35 bg-cyan-400/15 px-4 py-3 text-sm font-semibold text-cyan-50 transition enabled:hover:bg-cyan-400/20 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {actionPending["evaluation-run"] ? text.loading : text.evalRun}
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-500">
            {text.commandPreview}
          </p>
          <button
            type="button"
            onClick={() =>
              void copyValue(evaluateCommandPreview, text.evalCommandCopied)
            }
            className="rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3 py-1.5 text-[11px] font-semibold text-cyan-100 transition hover:bg-cyan-400/15"
          >
            {text.copyCommand}
          </button>
        </div>
        <pre tabIndex={0} className="mt-2 max-h-36 overflow-auto whitespace-pre-wrap break-words rounded-2xl border border-white/10 bg-black/25 p-3 text-[11px] leading-5 text-slate-200">
          {evaluateCommandPreview}
        </pre>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-500">
            {text.yamlPreview}
          </p>
          <button
            type="button"
            onClick={() =>
              void copyValue(evaluateYamlPreview, text.evalYamlCopied)
            }
            className="rounded-full border border-violet-400/30 bg-violet-400/10 px-3 py-1.5 text-[11px] font-semibold text-violet-100 transition hover:bg-violet-400/15"
          >
            {text.copyYaml}
          </button>
        </div>
        <pre tabIndex={0} className="mt-2 max-h-36 overflow-auto whitespace-pre-wrap break-words rounded-2xl border border-white/10 bg-black/25 p-3 text-[11px] leading-5 text-slate-200">
          {evaluateYamlPreview}
        </pre>
      </div>
    </div>
  );
}
