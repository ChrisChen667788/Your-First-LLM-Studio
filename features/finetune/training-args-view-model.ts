import { trainingText } from "@/features/finetune/localized-copy";
import type {
  AgentFineTuneDataset,
  AgentFineTuneTargetOption,
} from "@/lib/agent/types";
import type {
  FineTuneDatasetFormState,
  FineTuneRecipeFormState,
  FineTuneTrainingArgGroup,
} from "@/features/finetune/setup-state";
import type { FineTuneTrainStage } from "@/features/finetune/run-state";
import type {
  getFineTuneRecipeHelp,
  getFineTuneStudioCopy,
} from "@/features/finetune/studio-copy";
import {
  formatFineTuneSampleCount as formatSampleCount,
} from "@/features/finetune/studio-formatters";

type FineTuneStudioCopy = ReturnType<typeof getFineTuneStudioCopy>;
type FineTuneRecipeHelp = ReturnType<typeof getFineTuneRecipeHelp>;

export function buildFineTuneTrainingArgGroups(input: {
  isEnglish: boolean;
  locale?: string;
  text: FineTuneStudioCopy;
  recipeHelp: FineTuneRecipeHelp;
  recipeForm: FineTuneRecipeFormState;
  datasetForm: FineTuneDatasetFormState;
  selectedRecipeDataset: AgentFineTuneDataset | null;
  selectedRecipeTarget: AgentFineTuneTargetOption | null;
  estimatedTrainingSteps: number | null;
  effectiveTrainingBatch: number;
  estimatedTrainingSamples: number | null;
  trainStage: FineTuneTrainStage;
}): FineTuneTrainingArgGroup[] {
  const t = trainingText(input.locale ?? (input.isEnglish ? "en" : "zh-CN"));
  const {
    datasetForm,
    effectiveTrainingBatch,
    estimatedTrainingSamples,
    estimatedTrainingSteps,
    recipeForm,
    recipeHelp,
    selectedRecipeDataset,
    selectedRecipeTarget,
    text,
    trainStage,
  } = input;
  const contextValue = (tokens?: number | null) =>
    typeof tokens === "number" && Number.isFinite(tokens)
      ? `${Math.round(tokens / 1024)}K`
      : "--";
  const recommendedContext = selectedRecipeTarget?.recommendedContextWindow
    ? contextValue(selectedRecipeTarget.recommendedContextWindow)
    : t("新手先 8K，确认内存后再 16K", "8K starter, 16K after memory check", "新手先 8K，確認記憶體後再 16K", "먼저 8K, 메모리 확인 후 16K", "まず 8K、メモリ確認後に 16K");
  const datasetRows = formatSampleCount(selectedRecipeDataset?.sampleCount);
  const adapterCapacity = `${recipeForm.fineTuneMethod.toUpperCase()} r${recipeForm.loraRank} / alpha ${recipeForm.loraAlpha}`;
  const checkpointCadence =
    recipeForm.saveEverySteps > 0
      ? `${recipeForm.saveEverySteps} steps`
      : t("仅最终产物", "final only", "僅最終產物", "최종 출력만", "最終出力のみ");

  return [
    {
      label: text.recipeGroupIdentity,
      items: [
        {
          label: text.trainStage,
          value: trainStage,
          helper: t("写入任务包和报告。", "Written into the job bundle and report metadata.", "寫入任務套件和報告。", "작업과 보고서에 기록합니다.", "ジョブとレポートに記録します。"),
          recommended: text.trainStageSft,
          impact: t("决定后续命令和评估口径。", "Defines downstream command mode.", "決定後續命令和評估口徑。", "명령과 평가 기준에 반영합니다.", "コマンドと評価条件に反映します。"),
        },
        {
          label: text.datasets,
          value:
            selectedRecipeDataset?.label ||
            datasetForm.label ||
            recipeForm.datasetId ||
            "--",
          helper: recipeHelp.datasetId,
          recommended: t("已校验 JSONL，长轮次前先抽样", "Validated JSONL, sampled before long runs", "已驗證 JSONL，長輪次前先抽樣", "검증된 JSONL. 장시간 학습 전 샘플 확인", "検証済み JSONL。長時間の学習前にサンプルで確認"),
          impact: t("可用样本", "Available samples", "可用樣本", "사용 가능 샘플", "使用可能なサンプル") + " " + datasetRows,
        },
        {
          label: text.baseTarget,
          value:
            selectedRecipeTarget?.label ||
            selectedRecipeTarget?.modelDefault ||
            recipeForm.baseTargetId ||
            "--",
          helper: recipeHelp.baseTargetId,
          recommended: t("优先选择最小安全本地模型", "Smallest safe local target first", "優先選擇最小安全本機模型", "안전하게 쓸 수 있는 최소 로컬 모델", "安全に使える最小のローカルモデル"),
          impact: selectedRecipeTarget?.parameterScale || "--",
        },
        {
          label: text.adapterName,
          value: recipeForm.adapterName || "--",
          helper: recipeHelp.adapterName,
          recommended: t("短名称、带版本、体现行为目标", "Short, versioned, behavior-specific", "短名稱、帶版本、體現行為目標", "목적과 버전을 포함한 짧은 이름", "目的と版を含む短い名前"),
          impact: t("决定产物目录名", "Controls output folder", "決定產物目錄名", "출력 폴더 이름으로 사용", "出力フォルダー名に使用"),
        },
      ],
    },
    {
      label: text.recipeGroupSchedule,
      items: [
        {
          label: text.sequenceLength,
          value: contextValue(recipeForm.sequenceLength),
          helper: recipeHelp.sequenceLength,
          recommended: recommendedContext,
          impact: t("上下文越长，内存压力越高。", "Higher context increases memory pressure.", "上下文越長，記憶體壓力越高。", "길수록 메모리를 더 사용합니다.", "長いほどメモリを使います。"),
        },
        {
          label: text.effectiveBatch,
          value: String(effectiveTrainingBatch),
          helper: recipeHelp.gradientAccumulationSteps,
          recommended: t("内存紧张时建议 1-4", "1-4 on memory-tight Macs", "記憶體緊張時建議 1-4", "메모리 부족 시 1~4", "メモリ不足時は 1～4"),
          impact: `${text.batchSize} ${recipeForm.batchSize} x ${text.gradientAccumulationSteps} ${recipeForm.gradientAccumulationSteps}`,
        },
        {
          label: text.estimatedSteps,
          value: formatSampleCount(estimatedTrainingSteps),
          helper: recipeHelp.epochs,
          recommended: t("冒烟 100-300，长轮次 800-1500", "Smoke 100-300, longer 800-1500", "冒煙 100-300，長輪次 800-1500", "기본 테스트 100~300, 장시간 학습 800~1500", "動作確認は 100～300、長時間の学習は 800～1500"),
          impact:
            estimatedTrainingSamples !== null
              ? `${text.trainSamples}: ${formatSampleCount(estimatedTrainingSamples)}`
              : "--",
        },
        {
          label: text.learningRate,
          value: String(recipeForm.learningRate),
          helper: recipeHelp.learningRate,
          recommended: "2e-4 LoRA / 5e-5 cautious",
          impact: t("过高容易引起损失波动。", "Too high can spike loss.", "過高容易引起損失波動。", "너무 높으면 손실이 불안정해집니다.", "高すぎると損失が不安定になります。"),
        },
        {
          label: text.epochs,
          value: String(recipeForm.epochs),
          helper: recipeHelp.epochs,
          recommended: t("首次训练建议 1–3 轮", "1-3 starter passes", "首次訓練建議 1–3 輪", "처음에는 1~3에포크", "初回は 1～3 エポック"),
          impact: t("轮次越多越需要防过拟合。", "More passes raise overfit risk.", "輪次越多越需要防過擬合。", "많을수록 과적합에 주의하세요.", "多いほど過学習に注意します。"),
        },
      ],
    },
    {
      label: text.recipeGroupAdapter,
      items: [
        {
          label: text.fineTuneMethod,
          value: recipeForm.fineTuneMethod.toUpperCase(),
          helper: recipeHelp.fineTuneMethod,
          recommended: "LoRA",
          impact: t("DoRA 更重且更实验。", "DoRA is heavier and experimental.", "DoRA 更重且更實驗。", "DoRA는 실험적이고 부하가 큽니다.", "DoRA は試験的で負荷が高くなります。"),
        },
        {
          label: `${text.loraRank} / ${text.loraAlpha}`,
          value: adapterCapacity,
          helper: `${recipeHelp.loraRank} ${recipeHelp.loraAlpha}`,
          recommended: "r16 / alpha32",
          impact: t("秩越高，适配器越大。", "Higher rank grows adapter size.", "秩越高，轉接器越大。", "높을수록 어댑터가 커집니다.", "高いほどアダプターが大きくなります。"),
        },
        {
          label: text.targetModules,
          value: recipeForm.targetModules.join(", ") || "--",
          helper: recipeHelp.targetModules,
          recommended: t("模型族默认值", "Model-family default", "模型族預設值", "모델 기본값", "モデルの既定値"),
          impact: t("决定适配器覆盖范围。", "Controls adapter coverage.", "決定轉接器覆蓋範圍。", "적용 범위를 정합니다.", "適用範囲を決めます。"),
        },
        {
          label: text.numLayers,
          value: String(recipeForm.numLayers),
          helper: recipeHelp.numLayers,
          recommended: t("首次训练建议 8–16", "8-16 local starter", "首次訓練建議 8–16", "처음에는 8~16", "初回は 8～16"),
          impact: t("层数越多越耗内存和时间。", "More layers cost memory and time.", "層數越多越耗記憶體和時間。", "많을수록 메모리와 시간이 필요합니다.", "多いほどメモリと時間が必要です。"),
        },
        {
          label: text.optimizer,
          value: recipeForm.optimizer.toUpperCase(),
          helper: recipeHelp.optimizer,
          recommended: "AdamW",
          impact: t("非配方对比不建议频繁改。", "Keep stable unless comparing recipes.", "非配方對比不建議頻繁改。", "비교할 때 외에는 변경하지 마세요.", "比較時以外は変更不要です。"),
        },
        {
          label: text.scheduler,
          value: `${recipeForm.scheduler} / ${recipeForm.warmupRatio}`,
          helper: `${recipeHelp.scheduler} ${recipeHelp.warmupRatio}`,
          recommended: "cosine / 0.03",
          impact: t("让长轮次训练更稳定。", "Stabilizes longer local runs.", "讓長輪次訓練更穩定。", "장시간 학습을 안정화합니다.", "長時間の学習を安定させます。"),
        },
        {
          label: text.packingPolicy,
          value: recipeForm.packingPolicy,
          helper: recipeHelp.packingPolicy,
          recommended: "disabled",
          impact: t("请先核对边界和损失掩码。", "Avoids boundary bugs until masks are verified.", "請先核對邊界和損失遮罩。", "경계와 마스크를 확인한 후 사용하세요.", "境界とマスクを確認してから使ってください。"),
        },
        {
          label: text.gradientCheckpointing,
          value: recipeForm.gradientCheckpointing
            ? t("开启", "Enabled", "開啟", "켜기", "オン")
            : t("关闭", "Disabled", "關閉", "끄기", "オフ"),
          helper: recipeHelp.gradientCheckpointing,
          recommended: t("Apple Silicon 建议开启", "Enabled on Apple Silicon", "Apple Silicon 建議開啟", "Apple Silicon에서는 켜기 권장", "Apple Silicon ではオンを推奨"),
          impact: t("省内存，但会增加计算。", "Saves memory, costs extra compute.", "省記憶體，但會增加計算。", "연산량을 늘려 메모리를 절약합니다.", "計算量と引き換えにメモリを節約します。"),
        },
      ],
    },
    {
      label: text.recipeGroupEvidence,
      items: [
        {
          label: text.validationSplitPct,
          value: `${recipeForm.validationSplitPct}%`,
          helper: recipeHelp.validationSplitPct,
          recommended: "10%",
          impact: t("用于生成训练/验证曲线。", "Required for train/val curve.", "用於生成訓練/驗證曲線。", "학습 및 검증 곡선을 생성합니다.", "学習・検証曲線を生成します。"),
        },
        {
          label: text.evalEverySteps,
          value: `${recipeForm.evalEverySteps} steps`,
          helper: recipeHelp.evalEverySteps,
          recommended: t("与保存间隔一致", "Match save cadence", "與儲存間隔一致", "저장 간격과 맞춤", "保存間隔に合わせる"),
          impact: t("用于选择最佳检查点。", "Feeds best-checkpoint selection.", "用於選擇最佳檢查點。", "최적 체크포인트 선택에 사용합니다.", "最良のチェックポイントの選択に使います。"),
        },
        {
          label: text.saveEverySteps,
          value: checkpointCadence,
          helper: recipeHelp.saveEverySteps,
          recommended: t("长轮次建议 100-200", "100-200 for long runs", "長輪次建議 100-200", "장시간 학습은 100~200", "長時間の学習は 100～200"),
          impact: t("检查点越多越便于恢复。", "More checkpoints improve recovery.", "檢查點越多越便於恢復。", "많을수록 복구하기 쉽습니다.", "多いほど復元しやすくなります。"),
        },
        {
          label: text.bestCheckpointMetric,
          value: recipeForm.bestCheckpointMetric,
          helper: recipeHelp.bestCheckpointMetric,
          recommended: "eval_loss",
          impact: recipeForm.loadBestCheckpointAtEnd
            ? t("选中检查点将成为交接候选。", "Selected checkpoint becomes handoff candidate.", "選中檢查點將成為交接候選。", "선택한 체크포인트를 전달 후보로 지정합니다.", "選んだチェックポイントを引き継ぎ候補にします。")
            : t("仅记入报告，不自动交接。", "Reported but not auto-selected for handoff.", "僅記入報告，不自動交接。", "보고서에만 기록하며 자동 선택하지 않습니다.", "レポートにのみ記録し、自動選択しません。"),
        },
        {
          label: text.seed,
          value: String(recipeForm.seed),
          helper: recipeHelp.seed,
          recommended: "42",
          impact: t("保证实验可复现。", "Keeps runs reproducible.", "保證實驗可復現。", "재현성을 유지합니다.", "再現性を保ちます。"),
        },
        {
          label: text.benchmarkSuite,
          value: recipeForm.benchmarkSuiteId || "--",
          helper: recipeHelp.benchmarkSuiteId,
          recommended: "milestone-formal",
          impact: t("关联适配器与发布前的检查结果。", "Links adapter to release evidence.", "關聯轉接器與發佈前的檢查結果。", "어댑터를 게시 전 검증과 연결합니다.", "アダプターを公開前の検証に関連付けます。"),
        },
      ],
    },
  ];
}
