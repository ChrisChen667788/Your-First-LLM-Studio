"use client";

import { trainingStatus } from "@/features/finetune/training-status";
import { useTrainingText } from "@/features/finetune/use-training-text";
import type { Dispatch, SetStateAction } from "react";
import type { AgentFineTuneSummary } from "@/lib/agent/types";
import type { FineTuneChatFormState } from "@/features/finetune/run-state";
import { FineTuneFieldShell as FieldShell } from "./FineTuneFieldShell";

type FineTuneChatAdapterRunSectionProps = {
  text: Record<string, string>;
  isEnglish: boolean;
  summary?: AgentFineTuneSummary | null;
  chatForm: FineTuneChatFormState;
  setChatForm: Dispatch<SetStateAction<FineTuneChatFormState>>;
  chatReadiness: string;
  actionPending: Record<string, boolean>;
  runChatAdapter: () => Promise<void> | void;
  chatAdapterCommandPreview: string;
  copyValue: (value: string, message?: string) => void | Promise<void>;
};

export function FineTuneChatAdapterRunSection(
  props: FineTuneChatAdapterRunSectionProps,
) {
  const t = useTrainingText();
  const {
    text,
    summary,
    chatForm,
    setChatForm,
    chatReadiness,
    actionPending,
    runChatAdapter,
    chatAdapterCommandPreview,
    copyValue,
  } = props;
  return (
    <div className="tune-operation mt-4 grid gap-3 xl:grid-cols-[0.9fr_1.15fr_1fr]">
      <div className="rounded-3xl border border-cyan-300/15 bg-cyan-400/[0.055] p-4">
        <p className="text-sm font-semibold text-white">
          {text.chatConsoleTitle}
        </p>
        <p className="mt-2 text-xs leading-6 text-cyan-50/70">
          {text.chatConsoleHint}
        </p>
        <FieldShell
          label={text.chatAdapter}
          helper={
            t("可在本机挂载适配器，进行单轮测试。", "Mount the adapter locally to test a single response.", "可在本機掛載轉接器，進行單輪測試。", "로컬에 어댑터를 적용해 단일 응답을 테스트합니다.", "アダプターをローカルに適用し、単一応答をテストします。")
          }
          className="mt-4"
        >
          <select
            value={chatForm.adapterId}
            onChange={(event) =>
              setChatForm((current) => ({
                ...current,
                adapterId: event.target.value,
              }))
            }
            className="w-full rounded-2xl border border-white/10 bg-slate-950/80 px-4 py-3 text-sm text-white outline-none"
          >
            <option value="">{text.chatAdapter}</option>
            {(summary?.adapters || []).map((adapter) => (
              <option key={adapter.id} value={adapter.id}>
                {adapter.adapterName} · {trainingStatus(t, adapter.status)}
              </option>
            ))}
          </select>
        </FieldShell>
        <FieldShell
          label={text.chatRole}
          helper={
            t("角色用于复现数据集里的对话格式。", "Role is useful when reproducing dataset-style prompts.", "角色用於復現資料集里的對話格式。", "데이터 세트의 대화 형식을 재현할 역할입니다.", "データセットの会話形式を再現する役割です。")
          }
          className="mt-4"
        >
          <select
            value={chatForm.role}
            onChange={(event) =>
              setChatForm((current) => ({
                ...current,
                role: event.target.value as FineTuneChatFormState["role"],
              }))
            }
            className="w-full rounded-2xl border border-white/10 bg-slate-950/80 px-4 py-3 text-sm text-white outline-none"
          >
            <option value="user">user</option>
            <option value="assistant">assistant</option>
            <option value="system">system</option>
          </select>
        </FieldShell>
      </div>

      <div className="rounded-3xl border border-white/10 bg-slate-950/70 p-4">
        <FieldShell
          label={text.chatSystemPrompt}
          helper={
            t("保持简短，以免系统提示词盖过适配器本身的行为。", "Keep this short so the adapter behavior stays visible.", "保持簡短，以免系統提示詞蓋過轉接器本身的行為。", "어댑터의 동작을 확인할 수 있도록 짧게 작성하세요.", "アダプターの動作を確認できるよう、短くしてください。")
          }
        >
          <textarea
            value={chatForm.systemPrompt}
            onChange={(event) =>
              setChatForm((current) => ({
                ...current,
                systemPrompt: event.target.value,
              }))
            }
            rows={4}
            className="w-full rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-xs leading-6 text-white outline-none focus:border-cyan-400/40"
          />
        </FieldShell>
        <FieldShell
          label={text.chatPrompt}
          helper={
            t("建议用易于识别适配器行为变化的短提示词。", "Use a short prompt that should expose whether the adapter learned the intended behavior.", "建議用易於識別轉接器行為變化的短提示詞。", "동작 변화를 확인할 짧은 질문을 입력하세요.", "動作の変化が分かる短い質問を入力します。")
          }
          className="mt-3"
        >
          <textarea
            value={chatForm.prompt}
            onChange={(event) =>
              setChatForm((current) => ({
                ...current,
                prompt: event.target.value,
              }))
            }
            rows={5}
            className="w-full rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-xs leading-6 text-white outline-none focus:border-cyan-400/40"
          />
        </FieldShell>
      </div>

      <div className="rounded-3xl border border-white/10 bg-slate-950/70 p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            {
              key: "maxNewTokens",
              label: text.evalMaxNewTokens,
              min: 16,
              step: 16,
            },
            {
              key: "temperature",
              label: text.evalTemperature,
              min: 0,
              step: 0.1,
            },
            { key: "topP", label: text.evalTopP, min: 0, step: 0.05 },
          ].map((field) => (
            <FieldShell
              key={field.key}
              label={field.label}
              helper={
                field.key === "maxNewTokens"
                  ? t("限制沙盒回答长度。", "Limit the length of the test response.", "限制沙盒回答長度。", "테스트 응답 길이를 제한합니다.", "テスト時の回答の長さを制限します。")
                  : field.key === "temperature"
                    ? t("温度越高，行为差异越容易显现。", "Higher values make behavior differences easier to spot.", "溫度越高，行為差異越容易顯現。", "온도가 높으면 동작 차이가 더 뚜렷해집니다.", "温度を上げると動作の違いが現れやすくなります。")
                    : t("测试时的核采样阈值。", "Nucleus sampling threshold for the test.", "測試時的核採樣閾值。", "테스트의 누적 확률 기준입니다.", "テスト時の核サンプリングのしきい値です。")
              }
            >
              <input
                type="number"
                min={field.min}
                step={field.step}
                value={
                  chatForm[
                    field.key as keyof Pick<
                      FineTuneChatFormState,
                      "maxNewTokens" | "temperature" | "topP"
                    >
                  ]
                }
                onChange={(event) => {
                  const nextValue = Number(event.target.value);
                  if (!Number.isFinite(nextValue)) return;
                  setChatForm((current) => ({
                    ...current,
                    [field.key]: nextValue,
                  }));
                }}
                className="w-full rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-sm text-white outline-none focus:border-cyan-400/40"
              />
            </FieldShell>
          ))}
        </div>
        <div className="mt-4 grid gap-2">
          {[
            {
              key: "skipSpecialTokens",
              label: text.chatSkipSpecialTokens,
              checked: chatForm.skipSpecialTokens,
            },
            {
              key: "renderHtmlTags",
              label: text.chatRenderHtmlTags,
              checked: chatForm.renderHtmlTags,
            },
          ].map((item) => (
            <label
              key={item.key}
              className="flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.035] px-3 py-2 text-xs font-semibold text-slate-200"
            >
              <input
                type="checkbox"
                checked={item.checked}
                onChange={(event) =>
                  setChatForm((current) => ({
                    ...current,
                    [item.key]: event.target.checked,
                  }))
                }
              />
              {item.label}
            </label>
          ))}
        </div>
        <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.035] p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-500">
            {text.chatReadiness}
          </p>
          <p className="mt-2 text-sm leading-6 text-slate-200">
            {chatReadiness}
          </p>
          <p className="mt-2 rounded-2xl border border-amber-400/20 bg-amber-400/10 px-3 py-2 text-xs leading-5 text-amber-100">
            {text.chatApiPlanned}
          </p>
          <button
            type="button"
            disabled={
              !chatForm.adapterId ||
              !chatForm.prompt.trim() ||
              Boolean(actionPending["chat-adapter-run"])
            }
            onClick={() => void runChatAdapter()}
            className="mt-3 w-full rounded-2xl border border-cyan-300/35 bg-cyan-400/15 px-4 py-3 text-sm font-semibold text-cyan-50 transition enabled:hover:bg-cyan-400/20 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {actionPending["chat-adapter-run"] ? text.loading : text.chatRun}
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-500">
            {text.commandPreview}
          </p>
          <button
            type="button"
            onClick={() =>
              void copyValue(
                chatAdapterCommandPreview,
                text.adapterCommandCopied,
              )
            }
            className="rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3 py-1.5 text-[11px] font-semibold text-cyan-100 transition hover:bg-cyan-400/15"
          >
            {text.copyCommand}
          </button>
        </div>
        <pre tabIndex={0} className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-2xl border border-white/10 bg-black/25 p-3 text-[11px] leading-5 text-slate-200">
          {chatAdapterCommandPreview}
        </pre>
      </div>
    </div>
  );
}
