"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { ConversationIcon } from "@/components/agent/ConversationControls";
import { useState } from "react";
import type { AgentWorkbenchMode } from "@/lib/agent/types";

export function AgentWorkbenchPromptStrip({
  draft,
  locale,
  mode,
  starterPrompts,
  onSelectPrompt,
}: {
  draft?: string;
  locale: string;
  mode: AgentWorkbenchMode;
  starterPrompts: string[];
  onSelectPrompt: (prompt: string) => void;
}) {
  const ui = useInterfaceText();
  const [undo, setUndo] = useState<{ previous: string; next: string } | null>(null);
  const examples = {
    "zh-CN": ["启动步骤", "整理待办", "检查代码"],
    "zh-TW": ["檢查儲存庫", "比較模型", "規劃 API 串接"],
    ja: ["リポジトリを確認", "モデルを比較", "API 連携を計画"],
    ko: ["저장소 점검", "모델 비교", "API 연동 계획"],
    en: ["Inspect repo", "Compare models", "Plan API setup"],
  };
  const labels = examples[locale as keyof typeof examples] || examples.en;
  if (mode !== "chat" || !starterPrompts.length) return null;
  return (
    <div role="group" aria-label={ui("示例问题", "Examples", "示例問題", "예시 질문", "質問例")} className="cc-starters">
      <small>
        {ui("示例", "Examples", "示例", "예시", "例")}
        {undo && draft === undo.next && (
          <button className="cc-link ml-3" type="button" onClick={() => { onSelectPrompt(undo.previous); setUndo(null); }}>
            {ui("还原草稿", "Restore draft", "還原草稿", "초안 복원", "下書きを復元")}
          </button>
        )}
      </small>
      {starterPrompts.map((prompt, index) => (
        <button
          key={prompt}
          title={prompt}
          type="button"
          onClick={() => {
            if (draft && !starterPrompts.includes(draft)) setUndo({ previous: draft, next: prompt });
            else if (undo && draft === undo.next) setUndo({ ...undo, next: prompt });
            else setUndo(null);
            onSelectPrompt(prompt);
          }}
          aria-pressed={draft === prompt}
          className="cc-starter"
        >
          <ConversationIcon name={index === 0 ? "book" : index === 1 ? locale === "zh-CN" ? "todo" : "compare" : "code"} />
          {labels[index] || prompt}
        </button>
      ))}
    </div>
  );
}
