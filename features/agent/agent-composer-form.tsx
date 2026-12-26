"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useState } from "react";
import { ConversationIcon, ExpandEditor } from "@/components/agent/ConversationControls";
import type { FormEventHandler, KeyboardEventHandler, Ref } from "react";
import type { getDictionary } from "@/lib/i18n";
import type { AgentRuntimeStatus, AgentTarget } from "@/lib/agent/types";
import type { AgentRuntimeActionPending } from "./runtime-shell-state";
import { describeRuntimeAlias } from "./runtime-formatters";

type AgentDictionary = ReturnType<typeof getDictionary>;

type ComposerRuntimePhase = {
  label: string;
  className: string;
};

type AgentComposerFormText = {
  activeLabel: string;
  contextWindow: string;
  enableRetrieval: string;
  enableHostedSearch: string;
  enterHint: string;
  prewarmAllModels: string;
  prewarmModel: string;
  prewarming: string;
  prewarmingAll: string;
  queueLabel: string;
  runtimeCurrentLoaded: string;
  runtimeDowngradeHint: string;
  runtimeLoadingElapsed: string;
  runtimeLoadingError: string;
  runtimeReady: string;
  runtimeSerializing: string;
  runtimeSwitchingNow: string;
  runtimeUnavailable: string;
  submit: string;
  submitting: string;
};

type AgentComposerFormProps = {
  locale: string;
  dictionary: AgentDictionary;
  uiText: AgentComposerFormText;
  composerRef: Ref<HTMLTextAreaElement>;
  input: string;
  placeholder: string;
  pending: boolean;
  error: string;
  turnsLength: number;
  enableTools: boolean;
  enableRetrieval: boolean;
  enableHostedSearch: boolean;
  contextWindow: number;
  contextWindowOptions: number[];
  agentTargets: AgentTarget[];
  selectedTarget: AgentTarget;
  runtimeStatus: AgentRuntimeStatus | null;
  runtimePhase: ComposerRuntimePhase;
  loadedAliasForSelectedTarget: string | null;
  gatewayLoadedOtherAlias: string | null;
  runtimeGuardrailBlocked: boolean;
  runtimeGuardrailCaution: boolean;
  prewarmAllPending: boolean;
  prewarmPending: boolean;
  prewarmMessage: string;
  runtimeActionPending: AgentRuntimeActionPending;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onStop: () => void;
  decisionPending: boolean;
  onComposerKeyDown: KeyboardEventHandler<HTMLTextAreaElement>;
  onInputChange: (value: string) => void;
  onEnableToolsChange: (enabled: boolean) => void;
  onEnableRetrievalChange: (enabled: boolean) => void;
  onEnableHostedSearchChange: (enabled: boolean) => void;
  onContextWindowChange: (value: number) => void;
  onExportTurns: (format: "markdown" | "json") => void;
  onStartNewSession: () => void;
  onPrewarmAll: () => void | Promise<void>;
  onPrewarm: () => void | Promise<void>;
};

export function AgentConversationActions({
  dictionary,
  onExportTurns,
  onStartNewSession,
}: Pick<AgentComposerFormProps, "dictionary" | "onExportTurns" | "onStartNewSession">) {
  return (
    <div className="cc-links cc-turn-actions">
      <button type="button" className="cc-link" onClick={onStartNewSession}>
        <ConversationIcon name="plus" />
        {dictionary.agent.clearSession}
      </button>
      <button type="button" className="cc-link" onClick={() => onExportTurns("markdown")}>
        <ConversationIcon name="download" />
        {dictionary.agent.exportMarkdown}
      </button>
      <button type="button" className="cc-link" onClick={() => onExportTurns("json")}>
        <ConversationIcon name="download" />
        {dictionary.agent.exportJson}
      </button>
    </div>
  );
}

export function AgentComposerForm({
  locale,
  dictionary,
  uiText,
  composerRef,
  input,
  placeholder,
  pending,
  error,
  enableTools,
  enableRetrieval,
  enableHostedSearch,
  contextWindow,
  contextWindowOptions,
  agentTargets,
  selectedTarget,
  runtimeStatus,
  runtimePhase,
  loadedAliasForSelectedTarget,
  gatewayLoadedOtherAlias,
  runtimeGuardrailBlocked,
  runtimeGuardrailCaution,
  prewarmAllPending,
  prewarmPending,
  prewarmMessage,
  runtimeActionPending,
  onSubmit,
  onStop,
  decisionPending,
  onComposerKeyDown,
  onInputChange,
  onEnableToolsChange,
  onEnableRetrievalChange,
  onEnableHostedSearchChange,
  onContextWindowChange,
  onPrewarmAll,
  onPrewarm,
}: AgentComposerFormProps) {
  const ui = useInterfaceText();
  const [expanded, setExpanded] = useState(false);
  const runtimeActionBusy = Boolean(runtimeActionPending);
  const english = locale.startsWith("en");
  const stoppable = pending || decisionPending;
  const noTarget = !agentTargets.some((target) => target.id === selectedTarget.id);

  return (
    <form onSubmit={onSubmit} className="cc-stack cc-composer" data-expanded={expanded}>
      {noTarget && (
        <p role="alert" className="cc-notice" data-tone="warning">
          {ui("请切换至可用模型，或", "Choose an available model or ", "請切換至可用模型，或", "사용 가능한 모델을 선택하거나 다음으로 이동하세요.", "利用可能なモデルに切り替えるか、次を開いてください。")}
          <a className="cc-link" href="/models">
            {ui("管理模型", "manage models", "管理模型", "모델 관리", "モデル管理")}
          </a>
        </p>
      )}
      <div className="cc-write">
        <ExpandEditor english={english} expanded={expanded} onToggle={() => setExpanded(!expanded)} />
        <textarea
          dir="auto"
          aria-label={ui("消息", "Message", "消息", "메시지", "メッセージ")}
          ref={composerRef}
          value={input}
          onChange={(event) => onInputChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
            if (event.key === "Enter" && !event.shiftKey && (stoppable || noTarget || !input.trim())) {
              event.preventDefault();
              return;
            }
            onComposerKeyDown(event);
          }}
          rows={expanded ? 11 : 3}
          placeholder={placeholder}
          className="cc-message"
        />
      </div>
      <div className="cc-row cc-composer-footer">
        <div className="cc-options">
          <label className="cc-toggle" title={dictionary.agent.enableToolLoop}>
            <input
              type="checkbox"
              checked={enableTools}
              aria-label={dictionary.agent.enableToolLoop}
              onChange={(event) => onEnableToolsChange(event.target.checked)}
            />
            <ConversationIcon name="flow" />
            {ui("工具", "Tools", "工具", "도구", "ツール")}
            {enableTools && <ConversationIcon name="check" size={13} />}
          </label>
          <label className="cc-toggle" title={uiText.enableRetrieval}>
            <input
              type="checkbox"
              checked={enableRetrieval}
              aria-label={uiText.enableRetrieval}
              onChange={(event) => onEnableRetrievalChange(event.target.checked)}
            />
            <ConversationIcon name="library" />
            {ui("检索", "Retrieval", "檢索", "검색", "検索")}
            {enableRetrieval && <ConversationIcon name="check" size={13} />}
          </label>
          {selectedTarget.id === "deepseek-api" && (
            <label className="cc-toggle" title={uiText.enableHostedSearch}>
              <input
                type="checkbox"
                checked={enableHostedSearch}
                aria-label={uiText.enableHostedSearch}
                onChange={(event) => onEnableHostedSearchChange(event.target.checked)}
              />
              <ConversationIcon name="globe" />
              {uiText.enableHostedSearch}
              {enableHostedSearch && <ConversationIcon name="check" size={13} />}
            </label>
          )}
          <label className="cc-context">
            <span>{ui("上下文", "Context", "上下文", "컨텍스트", "コンテキスト")}</span>
            <select
              value={contextWindow}
              aria-label={uiText.contextWindow}
              onChange={(event) => onContextWindowChange(Number(event.target.value))}
            >
              {contextWindowOptions.map((value) => (
                <option key={value} value={value}>
                  {value >= 1024 ? Math.round(value / 1024) + "K" : value}
                </option>
              ))}
            </select>
          </label>
        </div>
        <button
          type={stoppable ? "button" : "submit"}
          disabled={!stoppable && (noTarget || !input.trim())}
          onClick={stoppable ? onStop : undefined}
          className="cc-primary"
          data-stop={Boolean(stoppable)}
        >
          <ConversationIcon name={stoppable ? "stop" : "send"} />
          {stoppable ? (ui("停止", "Stop", "停止", "중지", "停止")) : uiText.submit}
        </button>
      </div>
      <div className="cc-row cc-input-help">
        <small>{uiText.enterHint}</small>
        <small>
          {input.length.toLocaleString(locale)} {ui("字符", "chars", "字元", "자", "文字")}
        </small>
      </div>
      {error && (
        <div role="alert" className="cc-notice" data-tone="warning">
          {error}
        </div>
      )}

      {selectedTarget.execution === "local" && runtimeStatus ? (
        <details
          className="cc-disclosure"
          open={
            runtimeGuardrailBlocked ||
            runtimeGuardrailCaution ||
            Boolean(runtimeStatus.loadingError || runtimeStatus.loadingAlias)
          }
        >
          <summary>
            {ui("本地模型与预热", "Local model and warmup", "本地模型與預熱", "로컬 모델 및 예열", "ローカルモデルと予熱")}
            <span>{runtimePhase.label}</span>
          </summary>
          <div className="mt-3 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-full px-2.5 py-1 text-[10px] uppercase tracking-[0.22em] ${runtimePhase.className}`}
                >
                  {runtimePhase.label}
                </span>
                {typeof runtimeStatus.queueDepth === "number" ? (
                  <span className="rounded-full bg-white/5 px-2.5 py-1 text-[10px] uppercase tracking-[0.22em] text-slate-300">
                    {uiText.queueLabel} {runtimeStatus.queueDepth}
                  </span>
                ) : null}
                {typeof runtimeStatus.activeRequests === "number" ? (
                  <span className="rounded-full bg-white/5 px-2.5 py-1 text-[10px] uppercase tracking-[0.22em] text-slate-300">
                    {uiText.activeLabel} {runtimeStatus.activeRequests}
                  </span>
                ) : null}
                {loadedAliasForSelectedTarget ? (
                  <span className="rounded-full bg-cyan-400/10 px-2.5 py-1 text-[10px] uppercase tracking-[0.22em] text-cyan-300">
                    {describeRuntimeAlias(loadedAliasForSelectedTarget, agentTargets)}
                  </span>
                ) : null}
                {gatewayLoadedOtherAlias ? (
                  <span className="rounded-full bg-white/5 px-2.5 py-1 text-[10px] uppercase tracking-[0.22em] text-slate-300">
                    {uiText.runtimeCurrentLoaded}{" "}
                    {describeRuntimeAlias(gatewayLoadedOtherAlias, agentTargets)}
                  </span>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={
                    prewarmAllPending ||
                    prewarmPending ||
                    pending ||
                    runtimeActionBusy ||
                    runtimeGuardrailBlocked
                  }
                  onClick={onPrewarmAll}
                  className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/5 disabled:text-slate-400"
                >
                  {prewarmAllPending ? uiText.prewarmingAll : uiText.prewarmAllModels}
                </button>
                <button
                  type="button"
                  disabled={
                    prewarmAllPending ||
                    prewarmPending ||
                    pending ||
                    runtimeActionBusy ||
                    runtimeGuardrailBlocked
                  }
                  onClick={onPrewarm}
                  className="rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3 py-1.5 text-xs font-semibold text-cyan-100 transition hover:bg-cyan-400/20 disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/5 disabled:text-slate-400"
                >
                  {prewarmPending ? uiText.prewarming : uiText.prewarmModel}
                </button>
              </div>
            </div>
            <p className="mt-2 text-xs leading-6 text-slate-400">
              {runtimeStatus.phaseDetail ||
                (runtimeStatus.available
                  ? runtimeStatus.busy
                    ? uiText.runtimeSerializing
                    : uiText.runtimeReady
                  : runtimeStatus.message || uiText.runtimeUnavailable)}
            </p>
            {runtimeStatus.loadingAlias ? (
              <div className="mt-2 rounded-2xl border border-amber-400/20 bg-amber-400/10 px-3 py-2 text-xs leading-6 text-amber-100">
                <p>
                  {uiText.runtimeSwitchingNow}:{" "}
                  {describeRuntimeAlias(runtimeStatus.loadingAlias, agentTargets)}
                  {typeof runtimeStatus.loadingElapsedMs === "number"
                    ? ` · ${uiText.runtimeLoadingElapsed} ${Math.max(1, Math.round(runtimeStatus.loadingElapsedMs / 1000))}s`
                    : ""}
                </p>
                {selectedTarget.id === "local-qwen35-4b-4bit" ? (
                  <p className="mt-1 text-amber-50/90">{uiText.runtimeDowngradeHint}</p>
                ) : null}
              </div>
            ) : null}
            {runtimeStatus.loadingError ? (
              <div className="mt-2 rounded-2xl border border-rose-400/20 bg-rose-400/10 px-3 py-2 text-xs leading-6 text-rose-100">
                {uiText.runtimeLoadingError}: {runtimeStatus.loadingError}
              </div>
            ) : null}
            {runtimeStatus.resourceGuardrailSummary ? (
              <div
                className={`mt-2 rounded-2xl border px-3 py-2 text-xs leading-6 ${
                  runtimeGuardrailBlocked
                    ? "border-rose-400/20 bg-rose-400/10 text-rose-100"
                    : runtimeGuardrailCaution
                      ? "border-amber-400/20 bg-amber-400/10 text-amber-100"
                      : "border-emerald-400/20 bg-emerald-400/10 text-emerald-100"
                }`}
              >
                <p>
                  {runtimeGuardrailBlocked
                    ? ui("高风险加载", "High-risk load", "高風險載入", "로드 위험 높음", "読み込みにリスクあり")
                    : runtimeGuardrailCaution
                      ? ui("内存风险提醒", "Memory caution", "記憶體風險提醒", "메모리 경고", "メモリの警告")
                      : ui("预计内存充足", "Load budget looks healthy", "預計記憶體充足", "예상 메모리 충분", "メモリは十分な見込み")}
                  : {runtimeStatus.resourceGuardrailSummary}
                </p>
                {typeof runtimeStatus.estimatedPeakMemoryMb === "number" &&
                typeof runtimeStatus.systemTotalMemoryMb === "number" ? (
                  <p className="mt-1">
                    {ui("预估峰值", "Estimated peak", "預估峰值", "예상 최대 사용량", "推定ピーク")}{" "}
                    {Math.round(runtimeStatus.estimatedPeakMemoryMb / 1024)} GB /{" "}
                    {Math.round(runtimeStatus.systemTotalMemoryMb / 1024)} GB
                  </p>
                ) : null}
                {runtimeStatus.resourceGuardrailRecommendations?.length ? (
                  <ul className="mt-1 space-y-1 text-[11px] text-current/90">
                    {runtimeStatus.resourceGuardrailRecommendations.slice(0, 3).map((item) => (
                      <li key={item}>- {item}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
            {prewarmMessage ? <p className="mt-1 text-xs leading-6 text-cyan-200">{prewarmMessage}</p> : null}
          </div>
        </details>
      ) : null}
    </form>
  );
}
