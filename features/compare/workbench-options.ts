import type { AgentCompareIntent, AgentCompareOutputShape } from "@/lib/agent/types";

export const COMPARE_INTENT_META: Record<
  AgentCompareIntent,
  {
    zh: { label: string; description: string };
    en: { label: string; description: string };
    "zh-TW": { label: string; description: string };
    ko: { label: string; description: string };
    ja: { label: string; description: string };
  }
> = {
  "model-vs-model": {
    zh: {
      label: "不同模型",
      description: "用同一问题对照多个模型的回答。",
    },
    "zh-TW": { label: "不同模型", description: "相同提示詞和推論預算下比較不同模型。" },
    "ko": { label: "모델 비교", description: "동일한 프롬프트와 추론 예산으로 모델을 비교합니다." },
    "ja": { label: "モデル比較", description: "同じプロンプトと推論予算でモデルを比較します。" },
    en: {
      label: "Model vs model",
      description:
        "Compare multiple targets under the same prompt and inference budget.",
    },
  },
  "preset-vs-preset": {
    zh: {
      label: "不同配置",
      description:
        "选择同一模型，比较服务策略、思考模式或采样设置。",
    },
    "zh-TW": { label: "不同設定", description: "以同一模型比較服務策略、思考模式或取樣設定。" },
    "ko": { label: "설정 비교", description: "같은 모델의 서비스 정책, 추론 모드나 샘플링을 비교합니다." },
    "ja": { label: "設定比較", description: "同じモデルで推論やサンプリングの設定を比較します。" },
    en: {
      label: "Preset vs preset",
      description:
        "Hold the target steady and compare profile, thinking, or sampling presets.",
    },
  },
  "template-vs-template": {
    zh: {
      label: "不同模板",
      description: "比较系统提示词和模板对回答的影响。",
    },
    "zh-TW": { label: "不同範本", description: "比較系統提示詞和範本對回答的影響。" },
    "ko": { label: "템플릿 비교", description: "시스템 프롬프트와 템플릿의 영향을 비교합니다." },
    "ja": { label: "テンプレート比較", description: "システムプロンプトとテンプレートの影響を比較します。" },
    en: {
      label: "Template vs template",
      description:
        "Inspect how different system frames reshape the same task output.",
    },
  },
  "before-vs-after": {
    zh: {
      label: "变更前后",
      description: "对照微调或修改提示词前后的回答。",
    },
    "zh-TW": { label: "變更前後", description: "比較微調或修改提示詞前後的回答。" },
    "ko": { label: "변경 전후", description: "미세 조정이나 프롬프트 변경 전후를 비교합니다." },
    "ja": { label: "変更前後", description: "微調整やプロンプト変更の前後を比較します。" },
    en: {
      label: "Before / after",
      description:
        "Reserve a clean lane for checkpoint, prompt, or fine-tune deltas.",
    },
  },
};

export const OUTPUT_SHAPE_META: Record<
  AgentCompareOutputShape,
  {
    zh: { label: string; description: string };
    en: { label: string; description: string };
    "zh-TW": { label: string; description: string };
    ko: { label: string; description: string };
    ja: { label: string; description: string };
  }
> = {
  freeform: {
    zh: {
      label: "自由输出",
      description: "不限定格式，可比较语气和写作风格。",
    },
    "zh-TW": { label: "自由輸出", description: "不限格式，可比較語氣和寫作風格。" },
    "ko": { label: "자유 형식", description: "형식 제약 없이 말투와 문체를 비교합니다." },
    "ja": { label: "自由形式", description: "形式を指定せず、口調や文体を比較します。" },
    en: {
      label: "Freeform",
      description:
        "Keep the model natural and compare overall tone and reasoning.",
    },
  },
  "bullet-list": {
    zh: {
      label: "要点列表",
      description: "要求分点作答，便于逐项核对。",
    },
    "zh-TW": { label: "重點清單", description: "要求分點作答，方便逐項核對。" },
    "ko": { label: "글머리표", description: "항목별 확인을 위해 글머리표를 사용합니다." },
    "ja": { label: "箇条書き", description: "項目別に確認できるように箇条書きで回答します。" },
    en: {
      label: "Bullet list",
      description: "Force a concise outline so lanes stay easy to review.",
    },
  },
  "strict-json": {
    zh: {
      label: "严格 JSON",
      description: "要求只返回 JSON，便于检查字段和值。",
    },
    "zh-TW": { label: "嚴格 JSON", description: "僅回傳 JSON，方便檢查欄位和值。" },
    "ko": { label: "JSON 전용", description: "필드와 값을 확인할 수 있도록 JSON만 반환합니다." },
    "ja": { label: "JSON のみ", description: "フィールドと値を確認できるように JSON のみ返します。" },
    en: {
      label: "Strict JSON",
      description: "Use a stable schema for extraction and regression checks.",
    },
  },
};
