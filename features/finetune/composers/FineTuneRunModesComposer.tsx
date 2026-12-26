"use client";

import { useTrainingText } from "@/features/finetune/use-training-text";
import { StudioIcon } from "@/components/layout/StudioIcon";

import type { ComponentProps, ReactNode } from "react";
import type { FineTuneLabTab, FineTuneWorkspaceTab } from "@/features/finetune/state";
import {
  FineTuneChatAdapterRunSection,
  FineTuneEvaluateRunSection,
  FineTuneExportRunSection,
  FineTuneTrainRunSection,
} from "@/components/finetune/panels";

type FineTuneLabTabItem = {
  key: FineTuneLabTab;
  label: string;
};

export type TrainingStep = "dataset" | "recipe" | "stage";

type FineTuneRunModesComposerProps = {
  step?: TrainingStep;
  counts?: number[];
  draftBlocked?: boolean;
  onStepChange?: (step: TrainingStep) => void;
  children?: ReactNode;
  text: Record<string, string>;
  activeWorkspaceTab: FineTuneWorkspaceTab;
  activeFineTuneLabTab: FineTuneLabTab;
  fineTuneLabTabs: FineTuneLabTabItem[];
  estimatedTrainingSteps: number | null;
  effectiveTrainingBatch: number;
  estimatedTrainingSamples: number | null;
  formatSampleCount: (value?: number | null) => string;
  onFineTuneLabTabChange: (tab: FineTuneLabTab) => void;
  trainRunProps: ComponentProps<typeof FineTuneTrainRunSection>;
  evaluateRunProps: ComponentProps<typeof FineTuneEvaluateRunSection>;
  chatRunProps: ComponentProps<typeof FineTuneChatAdapterRunSection>;
  exportRunProps: ComponentProps<typeof FineTuneExportRunSection>;
};

export function FineTuneRunModesComposer({
  step = "recipe",
  counts,
  draftBlocked,
  onStepChange,
  children,
  text,
  activeWorkspaceTab,
  activeFineTuneLabTab,
  fineTuneLabTabs,
  estimatedTrainingSteps,
  effectiveTrainingBatch,
  estimatedTrainingSamples,
  formatSampleCount,
  onFineTuneLabTabChange,
  trainRunProps,
  evaluateRunProps,
  chatRunProps,
  exportRunProps,
}: FineTuneRunModesComposerProps) {
  const t = useTrainingText();
  const training = activeFineTuneLabTab === "train";
  const adapterRequired = activeFineTuneLabTab === "chat" || activeFineTuneLabTab === "export";
  const noAdapters = adapterRequired && !chatRunProps.summary?.adapters.length;
  const steps = [
    { key: "dataset", label: t("准备数据", "Dataset", "準備資料", "데이터 준비", "データの準備") },
    { key: "recipe", label: t("训练配方", "Recipe", "訓練配方", "학습 설정", "学習レシピ") },
    { key: "stage", label: t("暂存任务", "Stage job", "暫存任務", "작업 준비", "ジョブの準備") },
  ] as const;

  return (
    <div hidden={activeWorkspaceTab !== "setup"}>
      <div className="tune-layout">
        <div role="group" aria-label={text.fineTuneLabTabs} className="tune-rail">
          <div>
            <p>{text.fineTuneTrainTab}</p>
            {steps.map(({ key, label }, index) => (
              <button
                key={key}
                type="button"
                aria-pressed={training && step === key}
                onClick={() => {
                  onStepChange?.(key);
                  onFineTuneLabTabChange("train");
                }}
              >
                <span>{index + 1}</span>
                <span className="tune-step-copy">
                  <b>{label}</b>
                  <small>
                    {key === "dataset"
                      ? (counts?.[0] ? (counts[0] + t(" 份已保存", " saved", " 份已儲存", "개 저장됨", " 件保存済み")) : (t("本地或社区数据", "Local or community", "本機或社群資料", "로컬 또는 공개 데이터", "ローカルまたは公開データ")))
                      : key === "recipe"
                        ? (counts?.[1] ? (counts[1] + t(" 份已保存", " saved", " 份已儲存", "개 저장됨", " 件保存済み")) : (t("选择模型与参数", "Model and settings", "選擇模型與參數", "모델 및 설정", "モデルと設定")))
                        : (t("确认后再启动训练", "Review before training", "確認後再啟動訓練", "확인 후 학습 시작", "確認してから学習を開始"))}
                  </small>
                </span>
              </button>
            ))}
          </div>
          <div>
            <p>{t("适配器", "Adapter", "轉接器", "어댑터", "アダプター")}</p>
            {fineTuneLabTabs
              .filter((tab) => tab.key !== "train")
              .map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  aria-pressed={activeFineTuneLabTab === tab.key}
                  onClick={() => onFineTuneLabTabChange(tab.key)}
                >
                  <StudioIcon name={tab.key === "chat" ? "chat" : tab.key === "evaluate" ? "test" : "restore"} size={16} />
                  {tab.label}
                </button>
              ))}
          </div>
        </div>
        <div className="tune-content">
          {children}
          {noAdapters && (
            <div className="mw-empty tune-no-adapters">
              <StudioIcon name="tune" size={28} />
              <strong>{t("还没有适配器", "No adapters yet", "還沒有轉接器", "어댑터가 없습니다", "アダプターがありません")}</strong>
              <p>
                {t("完成一次训练并生成适配器后，即可试用或导出。", "Train an adapter before trying it in chat or exporting it.", "完成一次訓練並生成轉接器後，即可試用或匯出。", "학습 후 어댑터를 테스트하거나 내보낼 수 있습니다.", "学習後にアダプターのテストやエクスポートができます。")}
              </p>
              <button
                className="mw-primary"
                type="button"
                onClick={() => {
                  onStepChange?.(counts?.[1] ? "stage" : counts?.[0] ? "recipe" : "dataset");
                  onFineTuneLabTabChange("train");
                }}
              >
                {t("配置训练", "Set up training", "設定訓練", "학습 설정", "学習を設定")}
              </button>
            </div>
          )}
          <details className="mw-disclosure" hidden={!noAdapters}>
            <summary>{t("查看参数与命令预览", "Preview settings and command", "檢視參數與命令預覽", "설정 및 명령 미리 보기", "設定とコマンドの確認")}</summary>
            {noAdapters &&
              (activeFineTuneLabTab === "chat" ? (
                <FineTuneChatAdapterRunSection {...chatRunProps} />
              ) : (
                <FineTuneExportRunSection {...exportRunProps} />
              ))}
          </details>
          {training && step === "recipe" ? (
            <div hidden={draftBlocked} className="rp-preview">
              <dl className="mw-metrics">
                <div>
                  <dt>{text.estimatedSteps}</dt>
                  <dd>{formatSampleCount(estimatedTrainingSteps)}</dd>
                </div>
                <div>
                  <dt>{text.effectiveBatch}</dt>
                  <dd>{effectiveTrainingBatch}</dd>
                </div>
                <div>
                  <dt>{text.trainSamples}</dt>
                  <dd>{formatSampleCount(estimatedTrainingSamples)}</dd>
                </div>
              </dl>
              <FineTuneTrainRunSection {...trainRunProps} />
            </div>
          ) : activeFineTuneLabTab === "evaluate" ? (
            <FineTuneEvaluateRunSection {...evaluateRunProps} />
          ) : noAdapters ? null : activeFineTuneLabTab === "chat" ? (
            <FineTuneChatAdapterRunSection {...chatRunProps} />
          ) : activeFineTuneLabTab === "export" ? (
            <FineTuneExportRunSection {...exportRunProps} />
          ) : null}
        </div>
      </div>
    </div>
  );
}
