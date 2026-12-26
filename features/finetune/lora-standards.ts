import { trainingText } from "./localized-copy";
import {
  LORA_PACKING_POLICIES,
  LORA_SCHEDULER_PRESETS,
  LORA_TARGET_MODULE_PRESETS,
  buildLoraTrainingDefaults,
  getLoraTargetModulePreset,
} from "@/lib/finetune/lora-config";

export type FineTuneLoraStandardsViewModel = {
  targetModulePreset: ReturnType<typeof getLoraTargetModulePreset>;
  defaults: ReturnType<typeof buildLoraTrainingDefaults>;
  schedulerPresets: typeof LORA_SCHEDULER_PRESETS;
  packingPolicies: typeof LORA_PACKING_POLICIES;
  checklist: string[];
};

export function buildFineTuneLoraStandardsViewModel(modelId: string, t = trainingText("en")): FineTuneLoraStandardsViewModel {
  return {
    targetModulePreset: getLoraTargetModulePreset(modelId),
    defaults: buildLoraTrainingDefaults(modelId),
    schedulerPresets: LORA_SCHEDULER_PRESETS,
    packingPolicies: LORA_PACKING_POLICIES,
    checklist: [
      t("训练前保留一次基线结果。", "Keep a baseline run before training.", "訓練前保留一次基準結果。", "학습 전 기준 결과를 남기세요.", "学習前の基準結果を残してください。"),
      t("单独保留验证集，每次保存时同步评估。", "Reserve a real validation split and evaluate every save interval.", "單獨保留驗證集，每次儲存時同步評估。", "검증 데이터를 분리하고 저장할 때마다 평가하세요.", "検証データを分け、保存時に評価してください。"),
      t("长时间训练建议每 100 步保存一次。", "Save checkpoints every 100 steps for long local experiments.", "長時間訓練建議每 100 步儲存一次。", "긴 학습은 100스텝마다 저장하세요.", "長時間の学習では 100 ステップごとの保存を推奨します。"),
      t("导出前按验证损失选取最佳检查点。", "Select the best checkpoint by eval_loss before exporting adapters.", "匯出前依驗證損失選取最佳檢查點。", "내보내기 전 검증 손실로 최적 체크포인트를 선택하세요.", "出力前に検証損失で最良のチェックポイントを選んでください。"),
      t("确认对话边界和损失掩码后再启用样本打包。", "Prefer no packing until chat boundaries and loss masks are verified.", "確認對話邊界和損失遮罩後再啟用樣本打包。", "대화 경계와 손실 마스크 확인 후 패킹을 켜세요.", "会話の境界と損失マスクを確認してからパッキングを有効にしてください。"),
    ],
  };
}

export { LORA_PACKING_POLICIES, LORA_SCHEDULER_PRESETS, LORA_TARGET_MODULE_PRESETS };

type Copy = ReturnType<typeof trainingText>;

export function loraSettingLabel(t: Copy, id: string) {
  switch (id) {
    case "cosine": return t("预热后余弦衰减", "Cosine decay with warmup", "暖機後餘弦衰減", "웜업 후 코사인 감소", "ウォームアップ後に余弦減衰");
    case "linear": return t("预热后线性衰减", "Linear decay with warmup", "暖機後線性衰減", "웜업 후 선형 감소", "ウォームアップ後に線形減衰");
    case "constant-with-warmup": return t("预热后保持不变", "Constant after warmup", "暖機後保持不變", "웜업 후 고정", "ウォームアップ後に固定");
    case "disabled": return t("不打包", "No packing", "不打包", "패킹 안 함", "パッキングなし");
    case "pack-by-length": return t("按词元长度打包", "Pack by token length", "依詞元長度打包", "토큰 길이로 패킹", "トークン長でまとめる");
    case "chat-boundary-safe": return t("保留对话边界", "Preserve chat boundaries", "保留對話邊界", "대화 경계 유지", "会話の境界を維持");
    case "eval_loss": return t("验证损失", "Validation loss", "驗證損失", "검증 손실", "検証損失");
    case "win_rate": return t("胜率", "Win rate", "勝率", "승률", "勝率");
    case "exact_match": return t("完全匹配", "Exact match", "完全符合", "정확히 일치", "完全一致");
    default: return id;
  }
}

export function loraPresetHint(t: Copy, preset: FineTuneLoraStandardsViewModel["targetModulePreset"]) {
  switch (preset.family) {
    case "generic":
      return t("未识别模型系列。默认仅训练注意力层，请检查模块名称。", preset.rationale, "未識別模型系列。預設僅訓練注意力層，請檢查模組名稱。", "모델 계열을 알 수 없어 어텐션 레이어만 학습합니다. 모듈 이름을 확인하세요.", "モデル系列が不明なため、既定では注意層のみ学習します。モジュール名を確認してください。");
    case "phi":
      return t("Phi 系列模块名称可能不同，请确认全连接层和前馈层名称。", preset.rationale, "Phi 系列模組名稱可能不同，請確認全連接層和前饋層名稱。", "Phi 계열은 모듈 이름이 다를 수 있습니다. 밀집층과 피드포워드 레이어를 확인하세요.", "Phi 系列はモジュール名が異なる場合があります。全結合層と順伝播層を確認してください。");
    default:
      return t("默认覆盖注意力与前馈层。保存前请核对模型中的模块名称。", preset.rationale, "預設涵蓋注意力和前饋層。儲存前請檢查模組名稱。", "기본값은 어텐션과 피드포워드 레이어를 포함합니다. 저장 전에 모듈 이름을 확인하세요.", "既定では注意層と順伝播層を対象にします。保存前にモジュール名を確認してください。");
  }
}
