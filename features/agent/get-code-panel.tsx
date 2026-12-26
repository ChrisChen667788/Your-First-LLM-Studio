"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useEffect, useRef } from "react";
import type { AgentReproduceLanguage } from "@/lib/agent/reproduce-request";

export type AgentGetCodePanelProps = {
  locale: string;
  open: boolean;
  mode: "chat" | "compare";
  language: AgentReproduceLanguage;
  summary: Record<string, unknown> | null;
  snippets: Record<AgentReproduceLanguage, string>;
  copyState: string;
  onClose: () => void;
  onLanguageChange: (value: AgentReproduceLanguage) => void;
  onCopy: (text: string, key: string) => void;
};

const LANGUAGE_LABELS: Record<AgentReproduceLanguage, string> = {
  curl: "curl",
  python: "Python",
  typescript: "TypeScript",
  "openai-sdk": "OpenAI SDK",
};

export function AgentGetCodePanel({
  locale,
  open,
  mode,
  language,
  summary,
  snippets,
  copyState,
  onClose,
  onLanguageChange,
  onCopy,
}: AgentGetCodePanelProps) {
  const ui = useInterfaceText();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!open || !dialog.current) return;
    const modal = dialog.current;
    modal.showModal();
    return () => modal.close();
  }, [open]);
  if (!open) return null;
  return (
    <dialog ref={dialog} className="cc-code"
      aria-label={ui("调用示例", "API example", "呼叫示例", "API 예시", "API 使用例")}
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <div>
        <div className="border-b border-white/10 px-5 py-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <h3 className="text-xl font-semibold text-white">
                {mode === "compare"
                  ? ui("对比请求示例", "Comparison API example", "對比請求示例", "비교 요청 예시", "比較リクエストの例")
                  : ui("对话请求示例", "Chat API example", "對話請求示例", "채팅 요청 예시", "チャットリクエストの例")}
              </h3>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
                {ui("示例包含当前模型、提示词和参数。分享前请移除敏感信息。", "Includes the current prompt, models and settings. Remove private data before sharing.", "示例包含當前模型、提示詞和參數。分享前請移除敏感資訊。", "현재 모델, 프롬프트와 설정이 포함됩니다. 공유 전에 민감한 정보를 삭제하세요.", "現在のモデル、プロンプト、設定を含みます。共有前に機密情報を削除してください。")}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:bg-white/[0.08]"
            >
              {ui("关闭", "Close", "關閉", "닫기", "閉じる")}
            </button>
          </div>
          {summary ? (
            <details className="cc-disclosure mt-4">
              <summary>{ui("请求设置", "Request settings", "請求設定", "요청 설정", "リクエスト設定")}</summary>
              <div className="flex flex-wrap gap-2">
              {Object.entries(summary).map(([key, value]) => (
                <span
                  key={key}
                  className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[11px] text-slate-300"
                >
                  {key}: {Array.isArray(value) ? value.join(", ") : String(value)}
                </span>
              ))}
              </div>
            </details>
          ) : null}
        </div>

        <div className="flex flex-col gap-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="cc-segments flex-wrap">
              {(Object.keys(LANGUAGE_LABELS) as AgentReproduceLanguage[]).map(
                (item) => (
                  <button
                    key={item}
                    aria-pressed={language === item}
                    type="button"
                    onClick={() => onLanguageChange(item)}
                    className={`rounded-full px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] transition ${
                      language === item
                        ? "bg-cyan-400/15 text-cyan-100"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {LANGUAGE_LABELS[item]}
                  </button>
                ),
              )}
            </div>
            <button
              type="button"
              onClick={() =>
                onCopy(snippets[language], `get-code:${mode}:${language}`)
              }
              className="rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3 py-1.5 text-[11px] font-semibold text-cyan-100 transition hover:bg-cyan-400/20"
            >
              {copyState === `get-code:${mode}:${language}`
                ? ui("已复制", "Copied", "已複製", "복사됨", "コピー済み")
                : ui("复制代码", "Copy snippet", "複製代碼", "코드 복사", "コードをコピー")}
            </button>
          </div>
          <pre className="max-h-[56vh] overflow-auto rounded-[24px] border border-white/10 bg-black/30 p-4 text-[13px] leading-6 text-slate-100">
            <code>{snippets[language]}</code>
          </pre>
        </div>
      </div>
    </dialog>
  );
}
