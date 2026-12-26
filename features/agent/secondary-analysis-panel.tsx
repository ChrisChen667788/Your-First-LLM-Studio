"use client";
import { useInterfaceText } from "@/components/layout/LocaleProvider";


import { AgentProviderSelfCheckPanel } from "@/features/agent/agent-provider-self-check-panel";
import type { AgentTurn } from "@/features/agent/session-model";
import { getDictionary } from "@/lib/i18n";
import type {
  AgentConnectionCheckResponse,
  AgentRuntimeStatus,
  AgentTarget,
} from "@/lib/agent/types";

type AgentSecondaryAnalysisPanelProps = {
  locale: string;
  dictionary: ReturnType<typeof getDictionary>;
  systemPrompt: string;
  setSystemPrompt: (value: string) => void;
  selectedTarget: AgentTarget;
  selectedTargetId: string;
  runtimeStatus: AgentRuntimeStatus | null;
  lastTurn?: AgentTurn;
  supportsConnectionCheck: boolean;
  connectionCheckPending: boolean;
  connectionCheckError: string;
  connectionCheck: AgentConnectionCheckResponse | null;
  pending: boolean;
  fallbackLaunchHint: string;
  onConnectionCheck: () => void;
};

export function AgentSecondaryAnalysisPanel({
  locale,
  dictionary,
  systemPrompt,
  setSystemPrompt,
  selectedTarget,
  selectedTargetId,
  runtimeStatus,
  lastTurn,
  supportsConnectionCheck,
  connectionCheckPending,
  connectionCheckError,
  connectionCheck,
  pending,
  fallbackLaunchHint,
  onConnectionCheck,
}: AgentSecondaryAnalysisPanelProps) {
  const ui = useInterfaceText();

  return (
    <details className="cc-disclosure cc-system">
      <summary>
        {ui("系统提示词与连接设置", "System prompt and connection settings", "系統提示詞與連線設定", "시스템 프롬프트 및 연결 설정", "システムプロンプトと接続設定")}
        <span>{systemPrompt.trim() ? systemPrompt.length + (ui(" 字符", " chars", " 字元", "자", " 文字")) : ui("默认", "Default", "預設", "기본값", "既定")}</span>
      </summary>
      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(340px,0.8fr)] 2xl:grid-cols-[minmax(0,1.32fr)_minmax(420px,0.78fr)]">
        <div className="space-y-4">
          <div className="rounded-3xl border border-white/10 bg-black/25 px-4 py-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[10px] uppercase tracking-[0.18em] text-slate-500">
                  {dictionary.agent.promptFrame}
                </p>
              </div>
            </div>
            <textarea
              aria-label={dictionary.agent.promptFrame}
              value={systemPrompt}
              onChange={(event) => setSystemPrompt(event.target.value)}
              rows={12}
              className="mt-3 w-full rounded-2xl border border-white/10 bg-slate-950/80 px-3 py-3 font-mono text-xs leading-6 text-slate-200 outline-none transition focus:border-cyan-400/40"
            />
          </div>

          <div className="rounded-3xl border border-white/10 bg-black/25 px-4 py-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[10px] uppercase tracking-[0.18em] text-slate-500">
                  {dictionary.agent.launchHints}
                </p>
              </div>
              <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[10px] uppercase tracking-[0.18em] text-slate-300">
                {selectedTarget.execution === "local"
                  ? dictionary.common.local
                  : dictionary.common.remote}
              </span>
            </div>
            <div className="mt-3 grid gap-3 2xl:grid-cols-2">
              {(selectedTarget.launchHints || [fallbackLaunchHint]).map((hint) => (
                <pre
                  key={hint}
                  className="overflow-x-auto whitespace-pre-wrap break-words rounded-2xl border border-white/10 bg-slate-950/80 px-3 py-3 font-mono text-xs leading-6 text-slate-200"
                >
                  {hint}
                </pre>
              ))}
            </div>
          </div>
        </div>

        <AgentProviderSelfCheckPanel
          dictionary={dictionary}
          selectedTarget={selectedTarget}
          selectedTargetId={selectedTargetId}
          runtimeStatus={runtimeStatus}
          lastTurn={lastTurn}
          supportsConnectionCheck={supportsConnectionCheck}
          connectionCheckPending={connectionCheckPending}
          connectionCheckError={connectionCheckError}
          connectionCheck={connectionCheck}
          pending={pending}
          onConnectionCheck={onConnectionCheck}
          description={dictionary.agent.selfCheckDescription}
        />
      </div>
    </details>
  );
}
