import { StudioIcon } from "@/components/layout/StudioIcon";
import { workerMessage } from "@/features/finetune/report-copy";
import { trainingNotice } from "@/features/finetune/training-status";
import { useTrainingText } from "@/features/finetune/use-training-text";
import type { AgentFineTuneJob } from "@/lib/agent/types";
import styles from "./Reports.module.css";

type FineTuneWorkerLogCardProps = {
  job: AgentFineTuneJob;
  text: Record<string, string>;
};

export function FineTuneWorkerLogCard({ job, text }: FineTuneWorkerLogCardProps) {
  const t = useTrainingText();
  const failed = job.status === "failed";
  const messages = [...new Set([job.errorMessage, job.latestMessage])].filter((message): message is string => !!message);
  const logs = job.recentLogLines ?? [];
  return (
    <>
      {messages.length > 0 && (
        <div className={styles.notice}>
          <StudioIcon name={failed ? "alert" : "activity"} size={17} />
          <div>
            {messages.map((message) => (
              <p key={message} dir="auto">{trainingNotice(t, workerMessage(t, message))}</p>
            ))}
          </div>
        </div>
      )}
      {logs.length > 0 && (
        <details className={`mw-disclosure ${styles.log}`}>
          <summary>{text.workerLog} · {logs.length}</summary>
          <pre dir="auto" tabIndex={0} role="region" aria-label={text.workerLog}>{logs.join("\n")}</pre>
        </details>
      )}
    </>
  );
}
