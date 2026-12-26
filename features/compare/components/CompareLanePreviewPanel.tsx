import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { ConversationIcon } from "@/components/agent/ConversationControls";
import type {
  AgentCompareLaneProgress,
  AgentCompareLaneTimelineEntry,
  AgentRuntimeStatus,
  AgentTarget,
} from "@/lib/agent/types";
import { formatTimelineTime } from "./compare-utils";

type CompareLanePreviewPanelProps = {
  locale: string;
  copy: Record<string, string>;
  compareTargets: AgentTarget[];
  maxCompareLanes: number;
  hasEnoughTargets: boolean;
  selectedTargetId: string;
  compareContextValidated: string;
  compareRuntimeByTargetId: Record<string, AgentRuntimeStatus>;
  compareProgressByTargetId: Record<string, AgentCompareLaneProgress>;
  compareRecoveryConfirmTargetId: string;
  compareRecoveryPendingTargetId: string;
  compareRecoveryCooldownByTargetId: Record<string, number>;
  benchmarkPending: boolean;
  onRetryLocalRecovery: (targetId: string) => void;
};

export function CompareLanePreviewPanel({
  locale,
  copy,
  compareTargets,
  maxCompareLanes,
  hasEnoughTargets,
  selectedTargetId,
  compareContextValidated,
  compareRuntimeByTargetId,
  compareProgressByTargetId,
  compareRecoveryConfirmTargetId,
  compareRecoveryPendingTargetId,
  compareRecoveryCooldownByTargetId,
  benchmarkPending,
  onRetryLocalRecovery,
}: CompareLanePreviewPanelProps) {
  const ui = useInterfaceText();
  const english = locale.startsWith("en");
  const phaseLabels = {
    queued: ["Queued", "排队中"],
    prewarming: ["Warming up", "预热中"],
    loading: ["Loading", "载入中"],
    recovering: ["Recovering", "恢复中"],
    running: ["Running", "生成中"],
    completed: ["Complete", "已完成"],
    failed: ["Failed", "失败"],
  };
  const phaseLabel = (phase: AgentCompareLaneProgress["phase"]) =>
    phaseLabels[phase]?.[english ? 0 : 1] ?? phase;
  return (
    <section className="cc-stack cc-progress" aria-label={copy.lanePreview}>
      <div className="cc-row">
        <small>{copy.lanePreview}</small>
        <small>
          {compareTargets.length} / {maxCompareLanes}
        </small>
      </div>
      {copy.lanePreviewHint && <small>{copy.lanePreviewHint}</small>}
      {!hasEnoughTargets && <small>{copy.needMoreTargets}</small>}
      <div className="cc-stack">
        {compareTargets.map((target) => {
          const runtime = compareRuntimeByTargetId[target.id];
          const compareProgress = compareProgressByTargetId[target.id];
          const compareTimeline = compareProgress?.timeline || [];
          const loadingSeconds =
            typeof runtime?.loadingElapsedMs === "number"
              ? Math.round(runtime.loadingElapsedMs / 1000)
              : null;
          const compareLoadingSeconds =
            typeof compareProgress?.loadingElapsedMs === "number"
              ? Math.max(1, Math.round(compareProgress.loadingElapsedMs / 1000))
              : null;
          const compareRecoveryBudgetSeconds =
            typeof compareProgress?.recoveryThresholdMs === "number"
              ? Math.max(1, Math.round(compareProgress.recoveryThresholdMs / 1000))
              : null;
          const recoveryConfirmPending = compareRecoveryConfirmTargetId === target.id;
          const recoveryCoolingDown = (compareRecoveryCooldownByTargetId[target.id] || 0) > Date.now();
          const runtimeSummary =
            target.runtimeOwnership === "user-managed"
              ? ui("用户自管", "User-managed", "使用者自管", "직접 관리", "自己管理")
              : !english && runtime?.phaseDetail === "Configured gateway is unreachable at its own address."
                ? "无法连接配置的本地网关。"
                : runtime?.phaseDetail || runtime?.phase || "—";
          const local = target.execution === "local";
          const managed = target.runtimeOwnership === "user-managed";
          const phase = compareProgress?.phase;
          return (
            <article key={target.id} className="cc-progress-item" data-phase={phase}>
              <header className="cc-row">
                <strong>
                  <ConversationIcon name={local ? "models" : "cloud"} />
                  {target.label}
                </strong>
                <span className="cc-phase" role="status">
                  {phase ? phaseLabel(phase) : hasEnoughTargets ? copy.compareIdleStatus : copy.lanePending}
                </span>
              </header>
              <small>
                {local ? copy.local : copy.remote} · {target.providerLabel} · {target.recommendedContext}
                {target.id === selectedTargetId ? " · " + copy.currentTarget : null}
                {local && !managed && compareContextValidated ? " · " + compareContextValidated : null}
              </small>
              <div className="cc-runtime-description">
                <div>
                  <span>{ui("运行时", "Runtime", "執行時", "런타임", "ランタイム")}</span> {runtimeSummary}
                  {loadingSeconds !== null && " · " + loadingSeconds + " s"}
                </div>
                {compareProgress?.detail && (
                  <div>
                    <span>{copy.compareRuntimePhase}</span> {compareProgress.detail}
                  </div>
                )}
                {compareLoadingSeconds !== null && (
                  <div>
                    <span>{copy.compareLoadingFor}</span> {compareLoadingSeconds} s
                  </div>
                )}
                {compareRecoveryBudgetSeconds !== null && (
                  <div>
                    <span>{copy.compareRecoveryBudget}</span> {compareRecoveryBudgetSeconds} s
                  </div>
                )}
                {compareProgress?.recoveryAction && (
                  <div>
                    <span>{copy.compareLatestRecovery}</span> {compareProgress.recoveryAction}
                  </div>
                )}
              </div>
              {compareProgress?.warning && (
                <p className="cc-notice" data-tone="warning">
                  {compareProgress.warning}
                </p>
              )}
              <details
                className="cc-disclosure"
                open={Boolean(compareTimeline.length && phase !== "completed")}
              >
                <summary>
                  {copy.compareDrawer}
                  <span>{compareTimeline.length}</span>
                </summary>
                {compareTimeline.length ? (
                  <ol className="cc-timeline" aria-label={copy.compareRecoveryTimeline}>
                    {compareTimeline.map((entry: AgentCompareLaneTimelineEntry, index) => (
                      <li key={entry.at + ":" + index}>
                        <time dateTime={entry.at}>{formatTimelineTime(locale, entry.at)}</time>
                        <div>
                          <strong>{phaseLabel(entry.phase)}</strong> {entry.detail}
                          {typeof entry.recoveryTriggerElapsedMs === "number" && (
                            <p>
                              {copy.compareLoadingFor}{" "}
                              {Math.max(1, Math.round(entry.recoveryTriggerElapsedMs / 1000))} s
                            </p>
                          )}
                          {entry.recoveryAction && <p>{entry.recoveryAction}</p>}
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <small>{copy.compareNoTimeline}</small>
                )}
              </details>
              {local && !managed ? (
                <div className="cc-retry">
                  {recoveryConfirmPending && (
                    <p role="status" className="cc-notice" data-tone="warning">
                      {copy.compareManualRecoveryConfirmHint}
                    </p>
                  )}
                  {recoveryCoolingDown && <small>{copy.compareManualRecoveryCooldownHint}</small>}
                  <button
                    type="button"
                    className="cc-button"
                    data-confirm={recoveryConfirmPending}
                    disabled={
                      compareRecoveryPendingTargetId === target.id || benchmarkPending || recoveryCoolingDown
                    }
                    onClick={() => onRetryLocalRecovery(target.id)}
                  >
                    <ConversationIcon name={recoveryConfirmPending ? "alert" : "refresh"} size={15} />
                    {compareRecoveryPendingTargetId === target.id
                      ? copy.compareManualRecoveryPending
                      : recoveryCoolingDown
                        ? copy.compareManualRecoveryCooldown
                        : recoveryConfirmPending
                          ? copy.compareManualRecoveryConfirm
                          : copy.compareManualRecovery}
                  </button>
                </div>
              ) : (
                <small>
                  {managed
                    ? ui("用户自管服务", "User-managed service", "使用者自管服務", "직접 관리하는 서비스", "自己管理のサービス")
                    : ui("远端重试策略", "Provider retry policy", "遠端重試策略", "원격 재시도 정책", "リモート再試行ポリシー")}
                </small>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
