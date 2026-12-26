import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useState } from "react";
import { ConversationIcon, ExpandEditor } from "@/components/agent/ConversationControls";

type ComparePromptMeta = {
  label: string;
  description: string;
};

export type ComparePromptEditorProps = {
  locale: string;
  copy: Record<string, string>;
  input: string;
  systemPrompt: string;
  selectedIntentMeta: ComparePromptMeta;
  selectedOutputShapeMeta: ComparePromptMeta;
  onInputChange: (value: string) => void;
  onSystemPromptChange: (value: string) => void;
};

export function ComparePromptEditor({
  locale,
  copy,
  input,
  systemPrompt,
  selectedIntentMeta,
  selectedOutputShapeMeta,
  onInputChange,
  onSystemPromptChange,
}: ComparePromptEditorProps) {
  const ui = useInterfaceText();
  const english = locale.startsWith("en");
  const [expanded, setExpanded] = useState(false);
  return (
    <section className="cc-task">
      <div className="cc-row">
        <h2>
          <ConversationIcon name="chat" size={18} />
          {ui("共同任务", "Shared task", "共同任務", "공통 작업", "共通タスク")}
        </h2>
        <small>
          {selectedIntentMeta.label} · {selectedOutputShapeMeta.label} · {input.length}{" "}
          {ui("字符", "chars", "字元", "자", "文字")}
        </small>
      </div>
      <div className="cc-write" data-expanded={expanded}>
        <ExpandEditor expanded={expanded} onToggle={() => setExpanded(!expanded)} english={english} />
        <textarea
          dir="auto"
          aria-label={copy.promptInput}
          value={input}
          onChange={(event) => onInputChange(event.target.value)}
          placeholder={ui("输入问题或粘贴需要处理的文本", "Enter the task for all selected models", "輸入問題或貼上需要處理的文本", "질문을 입력하거나 텍스트를 붙여 넣으세요", "質問を入力するかテキストを貼り付けてください")}
          rows={expanded ? 13 : 6}
        />
      </div>
      <details className="cc-disclosure">
        <summary>
          {ui("系统提示词", "System prompt", "系統提示詞", "시스템 프롬프트", "システムプロンプト")}
          <span>
            {systemPrompt.trim()
              ? systemPrompt.length + (ui(" 字符", " chars", " 字元", "자", " 文字"))
              : ui("可选", "Optional", "可選", "선택 사항", "任意")}
          </span>
        </summary>
        <textarea
          dir="auto"
          aria-label={copy.systemFrame}
          value={systemPrompt}
          onChange={(event) => onSystemPromptChange(event.target.value)}
          rows={4}
        />
      </details>
    </section>
  );
}
