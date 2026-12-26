"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type {
  AgentProviderProfile,
  AgentThinkingMode,
} from "@/lib/agent/types";
import {
  formatContextWindowLabel,
  formatProviderProfile,
  formatThinkingMode,
} from "./compare-utils";

type CompareWorkbenchCopy = ReturnType<
  typeof import("@/features/compare/workbench-copy").getCompareWorkbenchCopy
>;

type CompareLockedControlsProps = {
  locale: string;
  copy: CompareWorkbenchCopy;
  enableTools: boolean;
  enableRetrieval: boolean;
  contextWindow: number;
  providerProfile: AgentProviderProfile;
  thinkingMode: AgentThinkingMode;
  contextWindowOptions: number[];
  providerProfileOptions: AgentProviderProfile[];
  thinkingModeOptions: AgentThinkingMode[];
  fairnessFingerprint: string;
  onEnableToolsChange: (value: boolean) => void;
  onEnableRetrievalChange: (value: boolean) => void;
  onContextWindowChange: (value: number) => void;
  onProviderProfileChange: (value: AgentProviderProfile) => void;
  onThinkingModeChange: (value: AgentThinkingMode) => void;
};

export function CompareLockedControls({
  locale,
  copy,
  enableTools,
  enableRetrieval,
  contextWindow,
  providerProfile,
  thinkingMode,
  contextWindowOptions,
  providerProfileOptions,
  thinkingModeOptions,
  fairnessFingerprint,
  onEnableToolsChange,
  onEnableRetrievalChange,
  onContextWindowChange,
  onProviderProfileChange,
  onThinkingModeChange,
}: CompareLockedControlsProps) {
  const ui = useInterfaceText();
  return (
    <section className="rounded-3xl border border-white/10 bg-black/20 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.22em] text-slate-500">
            {copy.lockedControls}
          </p>
          {copy.lockedControlsHint ? (
            <p className="mt-2 text-sm leading-6 text-slate-400">
              {copy.lockedControlsHint}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            aria-pressed={enableTools}
            onClick={() => onEnableToolsChange(!enableTools)}
            className={`rounded-full border px-3 py-1.5 text-[11px] transition ${
              enableTools
                ? "border-emerald-400/20 bg-emerald-400/10 text-emerald-100"
                : "border-white/10 bg-white/[0.04] text-slate-300"
            }`}
          >
            {copy.tools}: {enableTools ? copy.on : copy.off}
          </button>
          <button
            type="button"
            aria-pressed={enableRetrieval}
            onClick={() => onEnableRetrievalChange(!enableRetrieval)}
            className={`rounded-full border px-3 py-1.5 text-[11px] transition ${
              enableRetrieval
                ? "border-cyan-400/20 bg-cyan-400/10 text-cyan-100"
                : "border-white/10 bg-white/[0.04] text-slate-300"
            }`}
          >
            {copy.retrieval}: {enableRetrieval ? copy.on : copy.off}
          </button>
        </div>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="space-y-2 rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-3">
          <span className="text-[11px] font-medium text-slate-400">
            {ui("上下文长度", "Context", "上下文長度", "컨텍스트 길이", "コンテキスト長")}
          </span>
          <select
            value={contextWindow}
            onChange={(event) =>
              onContextWindowChange(Number(event.target.value))
            }
            className="w-full rounded-2xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-slate-100 outline-none"
          >
            {contextWindowOptions.map((value) => (
              <option key={value} value={value}>
                {formatContextWindowLabel(value)}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-2 rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-3">
          <span className="text-[11px] font-medium text-slate-400">
            {ui("服务策略", "Profile", "服務策略", "서비스 정책", "サービスポリシー")}
          </span>
          <select
            value={providerProfile}
            onChange={(event) =>
              onProviderProfileChange(
                event.target.value as AgentProviderProfile,
              )
            }
            className="w-full rounded-2xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-slate-100 outline-none"
          >
            {providerProfileOptions.map((value) => (
              <option key={value} value={value}>
                {formatProviderProfile(locale, value)}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-2 rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-3 sm:col-span-2">
          <span className="text-[11px] font-medium text-slate-400">
            {ui("思考模式", "Thinking", "思考模式", "추론 모드", "思考モード")}
          </span>
          <select
            value={thinkingMode}
            onChange={(event) =>
              onThinkingModeChange(
                event.target.value as AgentThinkingMode,
              )
            }
            className="w-full rounded-2xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-slate-100 outline-none"
          >
            {thinkingModeOptions.map((value) => (
              <option key={value} value={value}>
                {formatThinkingMode(locale, value)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3">
        <p className="text-[10px] uppercase tracking-[0.18em] text-slate-500">
          {copy.fairnessFingerprint}
        </p>
        <p className="mt-2 text-sm font-medium text-white">
          {fairnessFingerprint}
        </p>
      </div>
    </section>
  );
}
