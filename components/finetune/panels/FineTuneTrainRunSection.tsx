import { useTrainingText } from "@/features/finetune/use-training-text";
import type { Dispatch, SetStateAction } from "react";
import type { AgentTarget } from "@/lib/agent/types";
import { FineTuneFieldShell as FieldShell } from "./FineTuneFieldShell";
import type {
  FineTuneDistillationFormState,
  FineTuneTrainingArgGroup,
  FineTuneTrainStage,
  TextMap,
} from "./FineTuneSetupSectionTypes";

type DistillationNumberField = keyof Pick<
  FineTuneDistillationFormState,
  "sampleCount" | "maxNewTokens" | "temperature" | "topP"
>;

type FineTuneTrainRunSectionProps = {
  text: TextMap;
  isEnglish: boolean;
  trainStage: FineTuneTrainStage;
  setTrainStage: Dispatch<SetStateAction<FineTuneTrainStage>>;
  distillationForm: FineTuneDistillationFormState;
  setDistillationForm: Dispatch<SetStateAction<FineTuneDistillationFormState>>;
  targetCatalog: AgentTarget[];
  actionPending: Record<string, boolean | undefined>;
  distillationOutputPath: string;
  trainingArgGroups: FineTuneTrainingArgGroup[];
  trainingCommandPreview: string;
  trainingYamlPreview: string;
  selectedRecipeId: string;
  copyValue: (value?: string | null, successMessage?: string) => Promise<void>;
  saveTrainingArgsSnapshot: () => void;
  loadTrainingArgsSnapshot: () => void;
  runDistillation: () => Promise<void>;
  stageSelectedRecipeJob: () => Promise<unknown> | void;
};

function getDistillationFieldHelper(key: DistillationNumberField, t: ReturnType<typeof useTrainingText>) {
  if (key === "sampleCount") {
    return t("长时间训练前，建议先用少量数据测试。", "Small starter sets are safer before long training.", "長時間訓練前，建議先用少量資料測試。", "장시간 학습 전에 소량의 데이터로 테스트하세요.", "長時間の学習前に少量のデータで試してください。");
  }
  if (key === "maxNewTokens") {
    return t("限制每条蒸馏答案的生成长度。", "Caps each generated supervision answer.", "限制每條蒸餾答案的生成長度。", "증류 응답의 길이를 제한합니다.", "蒸留した回答の長さを制限します。");
  }
  if (key === "temperature") {
    return t("较低温度会让合成数据更稳定。", "Lower values make synthetic data more stable.", "較低溫度會讓合成資料更穩定。", "온도가 낮으면 생성 데이터가 안정적입니다.", "温度を下げると生成データが安定します。");
  }
  return t("教师模型的核采样阈值。", "Nucleus sampling for teacher outputs.", "教師模型的核採樣閾值。", "교사 모델의 누적 확률 기준입니다.", "教師モデルの核サンプリング設定です。");
}

export function FineTuneTrainRunSection({
  text,
  trainStage,
  setTrainStage,
  distillationForm,
  setDistillationForm,
  targetCatalog,
  actionPending,
  distillationOutputPath,
  trainingArgGroups,
  trainingCommandPreview,
  trainingYamlPreview,
  copyValue,
  saveTrainingArgsSnapshot,
  loadTrainingArgsSnapshot,
  runDistillation,
}: FineTuneTrainRunSectionProps) {
  const t = useTrainingText();
  const isDistillation = trainStage === "distillation";
  const commandCopyMessage = isDistillation ? text.distillationCommandCopied : text.commandCopied;
  const yamlCopyMessage = isDistillation ? text.distillationYamlCopied : text.yamlCopied;

  return (
    <div className="grid gap-3">
      <div className="rounded-3xl border border-cyan-300/15 bg-cyan-400/[0.055] p-4">
        <p className="text-sm font-semibold text-white">{text.trainConsoleTitle}</p>
        <p className="mt-2 text-xs leading-6 text-cyan-50/70">{text.trainConsoleHint}</p>
        <FieldShell
          label={text.trainStage}
          helper={
            t("所选阶段会写入命令预览和任务包。", "This stage is written into the preview and staged bundle metadata.", "所選階段會寫入命令預覽和任務套件。", "선택한 단계는 명령과 작업에 반영됩니다.", "選択内容はコマンドとジョブに反映されます。")
          }
          className="mt-4"
        >
          <select
            value={trainStage}
            onChange={(event) => setTrainStage(event.target.value as FineTuneTrainStage)}
            className="w-full rounded-2xl border border-white/10 bg-slate-950/80 px-4 py-3 text-sm text-white outline-none"
          >
            <option value="supervised-fine-tune">{text.trainStageSft}</option>
            <option value="continued-pretrain">{text.trainStagePretrain}</option>
            <option value="preference-tuning">{text.trainStagePreference}</option>
            <option value="distillation">{text.trainStageDistillation}</option>
          </select>
        </FieldShell>

        {isDistillation ? (
          <div className="mt-4 rounded-3xl border border-amber-300/20 bg-amber-300/[0.06] p-3">
            <p className="text-sm font-semibold text-amber-50">{text.distillationConsoleTitle}</p>
            <p className="mt-1 text-xs leading-5 text-amber-100/70">{text.distillationConsoleHint}</p>
            <FieldShell
              label={text.distillationTeacher}
              helper={
                t("选择更强的远端或本地目标，用来生成监督样本。", "Pick a stronger remote or local target that will generate supervision examples.", "選擇更強的遠端或本機目標，用來生成監督樣本。", "교사 데이터를 생성할 고성능 원격 또는 로컬 모델을 선택하세요.", "教師データの生成に使う高性能なリモートまたはローカルモデルを選びます。")
              }
              className="mt-3"
            >
              <select
                value={distillationForm.teacherTargetId}
                onChange={(event) =>
                  setDistillationForm((current) => ({
                    ...current,
                    teacherTargetId: event.target.value,
                  }))
                }
                className="w-full rounded-2xl border border-white/10 bg-slate-950/80 px-4 py-3 text-sm text-white outline-none"
              >
                <option value="">{text.distillationTeacher}</option>
                {targetCatalog.map((target) => (
                  <option key={target.id} value={target.id}>
                    {target.label} · {target.execution}
                  </option>
                ))}
              </select>
            </FieldShell>
            <FieldShell
              label={text.distillationOutputPath}
              helper={
                t("生成的 instruction JSONL 仍需先校验，再进入训练。", "Generated instruction JSONL should be validated before training.", "生成的 instruction JSONL 仍需先驗證，再進入訓練。", "생성한 지시문 JSONL은 학습 전에 검증하세요.", "生成した指示 JSONL は学習前に検証してください。")
              }
              className="mt-3"
            >
              <input
                value={distillationForm.outputPath}
                onChange={(event) =>
                  setDistillationForm((current) => ({
                    ...current,
                    outputPath: event.target.value,
                  }))
                }
                className="w-full rounded-2xl border border-white/10 bg-slate-950/80 px-4 py-3 text-sm text-white outline-none"
              />
            </FieldShell>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {(
                [
                  {
                    key: "sampleCount",
                    label: text.distillationSamples,
                    min: 16,
                    step: 16,
                  },
                  {
                    key: "maxNewTokens",
                    label: text.evalMaxNewTokens,
                    min: 64,
                    step: 64,
                  },
                  {
                    key: "temperature",
                    label: text.evalTemperature,
                    min: 0,
                    step: 0.1,
                  },
                  {
                    key: "topP",
                    label: text.evalTopP,
                    min: 0,
                    step: 0.05,
                  },
                ] satisfies Array<{
                  key: DistillationNumberField;
                  label: string;
                  min: number;
                  step: number;
                }>
              ).map((field) => (
                <FieldShell
                  key={field.key}
                  label={field.label}
                  helper={getDistillationFieldHelper(field.key, t)}
                >
                  <input
                    type="number"
                    min={field.min}
                    step={field.step}
                    value={distillationForm[field.key]}
                    onChange={(event) => {
                      const nextValue = Number(event.target.value);
                      if (!Number.isFinite(nextValue)) return;
                      setDistillationForm((current) => ({
                        ...current,
                        [field.key]: nextValue,
                      }));
                    }}
                    className="w-full rounded-2xl border border-white/10 bg-slate-950/80 px-4 py-3 text-sm text-white outline-none"
                  />
                </FieldShell>
              ))}
            </div>
            <FieldShell
              label={text.distillationSeedPrompt}
              helper={
                t("描述希望模型学会的行为。", "Describe the behavior you want the generated dataset to teach.", "描述希望模型學會的行為。", "모델이 학습할 동작을 설명하세요.", "モデルに習得させたい動作を説明します。")
              }
              className="mt-3"
            >
              <textarea
                value={distillationForm.seedPrompt}
                onChange={(event) =>
                  setDistillationForm((current) => ({
                    ...current,
                    seedPrompt: event.target.value,
                  }))
                }
                rows={4}
                className="w-full rounded-2xl border border-white/10 bg-slate-950/80 px-4 py-3 text-xs leading-6 text-white outline-none"
              />
            </FieldShell>
            <label className="mt-3 flex items-center gap-2 rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs font-semibold text-amber-50">
              <input
                type="checkbox"
                checked={distillationForm.includeReasoningTrace}
                onChange={(event) =>
                  setDistillationForm((current) => ({
                    ...current,
                    includeReasoningTrace: event.target.checked,
                  }))
                }
              />
              {text.distillationIncludeReasoning}
            </label>
            {targetCatalog.find((target) => target.id === distillationForm.teacherTargetId)?.execution ===
              "remote" && (
              <p className="mw-feedback" role="status">
                {t("运行后会将提示词发送给远程服务商，可能产生费用。", "This will send your prompt to a remote provider and may incur charges.", "執行後會將提示詞發送給遠端服務商，可能產生費用。", "실행하면 프롬프트가 외부 서비스로 전송되며 요금이 부과될 수 있습니다.", "実行するとプロンプトが外部サービスに送信され、料金が発生する場合があります。")}
              </p>
            )}
            <button
              type="button"
              disabled={!distillationForm.teacherTargetId || Boolean(actionPending["distillation-run"])}
              onClick={() => void runDistillation()}
              className="mt-3 w-full rounded-2xl border border-amber-300/30 bg-amber-300/15 px-4 py-3 text-sm font-semibold text-amber-50 transition hover:bg-amber-300/20 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {actionPending["distillation-run"] ? text.loading : text.distillationRun}
            </button>
          </div>
        ) : null}
      </div>

      <details className="mw-disclosure">
        <summary>{text.trainingArgsMatrix}</summary>
        <p className="tune-help">{text.trainingArgsMatrixHint}</p>
        {trainingArgGroups.map((group) => (
          <section key={group.label} className="tune-review">
            <h3>{group.label}</h3>
            {group.items.map((item) => (
              <details key={item.label}>
                <summary>
                  <span>{item.label}</span>
                  <strong>{item.value}</strong>
                  <span>
                    {text.trainingArgsRecommended} · {item.recommended}
                  </span>
                </summary>
                <p>{item.helper}</p>
                <p>
                  {text.trainingArgsImpact} · {item.impact}
                </p>
              </details>
            ))}
          </section>
        ))}
      </details>
      <details className="mw-disclosure">
        <summary>
          {text.commandPreview} · {text.yamlPreview}
        </summary>
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="rounded-3xl border border-white/10 bg-slate-950/70 p-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-500">
                {text.commandPreview}
              </p>
              <button
                type="button"
                onClick={() => void copyValue(trainingCommandPreview, commandCopyMessage)}
                className="rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3 py-1.5 text-[11px] font-semibold text-cyan-100 transition hover:bg-cyan-400/15"
              >
                {text.copyCommand}
              </button>
            </div>
            <pre tabIndex={0} className="mt-3 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-2xl border border-white/10 bg-black/25 p-3 text-[11px] leading-5 text-slate-200">
              {trainingCommandPreview}
            </pre>
          </div>
          <div className="rounded-3xl border border-white/10 bg-slate-950/70 p-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-500">
                {text.yamlPreview}
              </p>
              <button
                type="button"
                onClick={() => void copyValue(trainingYamlPreview, yamlCopyMessage)}
                className="rounded-full border border-violet-400/30 bg-violet-400/10 px-3 py-1.5 text-[11px] font-semibold text-violet-100 transition hover:bg-violet-400/15"
              >
                {text.copyYaml}
              </button>
            </div>
            <pre tabIndex={0} className="mt-3 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-2xl border border-white/10 bg-black/25 p-3 text-[11px] leading-5 text-slate-200">
              {trainingYamlPreview}
            </pre>
          </div>
        </div>
      </details>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={saveTrainingArgsSnapshot} className="mw-action">
          {text.saveArgs}
        </button>
        <button type="button" onClick={loadTrainingArgsSnapshot} className="mw-action">
          {text.loadArgs}
        </button>
      </div>
    </div>
  );
}
