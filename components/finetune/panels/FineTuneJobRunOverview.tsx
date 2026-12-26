import { trainingStatus } from "@/features/finetune/training-status";
import { useTrainingText } from "@/features/finetune/use-training-text";
import { StudioIcon } from "@/components/layout/StudioIcon";
import type { AgentFineTuneJob } from "@/lib/agent/types";

type FineTuneJobStatusMeta = {
  label: string;
  dot: string;
  badge: string;
  bar: string;
};

type FineTuneJobRunOverviewProps = {
  job: AgentFineTuneJob;
  text: Record<string, string>;
  statusMeta: FineTuneJobStatusMeta;
  progressPercent: number;
  currentStep: number;
  totalSteps: number;
  formatDateTime: (value?: string) => string;
  formatNumber: (value?: number | null, digits?: number) => string;
};

export function FineTuneJobRunOverview({
  job,
  text,
  statusMeta,
  progressPercent,
  currentStep,
  totalSteps,
  formatDateTime,
  formatNumber,
}: FineTuneJobRunOverviewProps) {
  const t = useTrainingText();
  const statuses: Record<string, string> = {
    running: text.jobGroupActive,
    completed: text.jobGroupCompleted,
    staged: text.jobGroupStaged,
  };
  const [model, revision] = job.baseModelRef?.split("@") || [];
  return (
    <div className="tune-progress">
      <header>
        <h3>
          <StudioIcon name="tune" size={18} />
          {job.adapterName}
        </h3>
        <span className="tune-status-chip">
          <i />
          {statuses[job.status] || trainingStatus(t, statusMeta.label)}
        </span>
      </header>
      <div className="tune-base">
        {model || "—"}
        {revision && <code title={job.baseModelRef}>{revision.slice(0, 10)}</code>}
        {job.benchmarkSuiteId && (
          <span>
            {text.benchmarkSuite} · {job.benchmarkSuiteId}
          </span>
        )}
      </div>
      <div className="tune-track">
        <span>{text.progress}</span>
        <strong>{progressPercent}%</strong>
        {totalSteps > 0 && (
          <span>
            {currentStep.toLocaleString()} / {totalSteps.toLocaleString()}
          </span>
        )}
        <progress value={progressPercent} max={100} aria-label={text.progress} />
        {job.progress?.latestTrainLoss != null && (
          <span>
            {text.currentLoss} <strong>{formatNumber(job.progress.latestTrainLoss, 4)}</strong>
          </span>
        )}
      </div>
      <div className="tune-dates">
        <span>
          <StudioIcon name="clock" size={15} />
          {text.startedAt} · {formatDateTime(job.startedAt || job.createdAt)}
        </span>
        {job.completedAt && (
          <span>
            {job.status === "completed" ? text.completedAt : t("结束时间", "Ended", "結束時間", "종료", "終了")} · {formatDateTime(job.completedAt)}
          </span>
        )}
        {job.workerHeartbeatAt && (
          <span>
            {text.heartbeat} · {formatDateTime(job.workerHeartbeatAt)}
          </span>
        )}
      </div>
    </div>
  );
}
