import type { AgentCompareIntent, AgentCompareOutputShape } from "@/lib/agent/types";

export const COMPARE_INTENT_META: Record<
  AgentCompareIntent,
  {
    zh: { label: string; description: string };
    en: { label: string; description: string };
  }
> = {
  "model-vs-model": {
    zh: {
      label: "不同模型",
      description: "用同一问题对照多个模型的回答。",
    },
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
  }
> = {
  freeform: {
    zh: {
      label: "自由输出",
      description: "不限定格式，可比较语气和写作风格。",
    },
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
    en: {
      label: "Strict JSON",
      description: "Use a stable schema for extraction and regression checks.",
    },
  },
};
