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
      label: "模型对模型",
      description: "同一提示词、同一推理预算下比较多个目标的行为差异。",
    },
    en: {
      label: "Model vs model",
      description:
        "Compare multiple targets under the same prompt and inference budget.",
    },
  },
  "preset-vs-preset": {
    zh: {
      label: "配置对配置",
      description:
        "保持目标一致，只比较 provider profile、thinking 或 sampling 预设。",
    },
    en: {
      label: "Preset vs preset",
      description:
        "Hold the target steady and compare profile, thinking, or sampling presets.",
    },
  },
  "template-vs-template": {
    zh: {
      label: "模板对模板",
      description: "比较不同 system prompt / prompt frame 对输出的影响。",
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
      description: "为后续微调、提示词修订或 checkpoint 前后对比预留入口。",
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
      description: "保留模型自然回答，适合整体手感和长文风格比较。",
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
      description: "压成同结构要点，适合快速横向审阅。",
    },
    en: {
      label: "Bullet list",
      description: "Force a concise outline so lanes stay easy to review.",
    },
  },
  "strict-json": {
    zh: {
      label: "严格 JSON",
      description: "为结构化输出、抽取和微调回归验证准备。",
    },
    en: {
      label: "Strict JSON",
      description: "Use a stable schema for extraction and regression checks.",
    },
  },
};
