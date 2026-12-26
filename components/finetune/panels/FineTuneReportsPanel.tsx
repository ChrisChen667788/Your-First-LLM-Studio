"use client";

import { useState } from "react";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { artifactLabel, metricLabel, operationSummary, operationTitle } from "@/features/finetune/report-copy";
import { trainingNotice, trainingStatus } from "@/features/finetune/training-status";
import { useTrainingText } from "@/features/finetune/use-training-text";
import type { AgentFineTuneOperation } from "@/lib/agent/types";
import { getFineTuneRecoveryStatus } from "@/features/finetune/job-control-state";
import styles from "./Reports.module.css";

type FineTuneReportsPanelProps = {
  operations: AgentFineTuneOperation[];
  text: Record<string, string>;
  formatDateTime: (value?: string) => string;
  copyValue: (value: string, message?: string) => void | Promise<void>;
};

const batch = 8;

export function FineTuneReportsPanel({
  operations,
  text,
  formatDateTime,
  copyValue,
}: FineTuneReportsPanelProps) {
  const t = useTrainingText();
  const [limit, setLimit] = useState(batch);
  const remaining = operations.length - limit;
  if (!operations.length) return <p className={styles.empty}>{text.operationHistoryEmpty}</p>;
  return (
    <div className={styles.history}>
      {operations.slice(0, limit).map((operation, index) => {
        const { name, subject } = operationTitle(t, operation);
        const recovery = getFineTuneRecoveryStatus(operation);
        const metrics = Object.entries(operation.metrics ?? {});
        const failed = operation.status === "failed";
        return (
          <article key={operation.id} className={styles.entry}>
            <header className={styles.header}>
              <h3>
                <StudioIcon name={failed ? "alert" : "file"} size={17} />
                {name}
                {subject && <span dir="auto">{subject}</span>}
              </h3>
              <div className={styles.meta}>
                <time dateTime={operation.updatedAt}>{formatDateTime(operation.updatedAt)}</time>
                <strong data-failed={failed}>{trainingStatus(t, operation.status)}</strong>
              </div>
            </header>
            <p dir="auto">{operationSummary(t, operation)}</p>
            {recovery && <p>{text[recovery]}</p>}
            {operation.errorMessage && (
              <p className={styles.warning} dir="auto">{trainingNotice(t, operation.errorMessage)}</p>
            )}
            {(metrics.length > 0 || operation.artifacts.length > 0) && (
              <details className={styles.disclosure} open={index === 0}>
                <summary>
                  {[
                    metrics.length > 0 && t("指标", "Metrics", "指標", "지표", "指標") + " (" + metrics.length + ")",
                    operation.artifacts.length > 0 && text.operationArtifacts + " (" + operation.artifacts.length + ")",
                  ].filter(Boolean).join(" · ")}
                </summary>
                {metrics.length > 0 && (
                  <dl className={styles.metrics}>
                    {metrics.map(([key, value]) => (
                      <div key={key}>
                        <dt>{metricLabel(t, key)}</dt>
                        <dd dir="auto">{typeof value === "boolean"
                          ? value ? t("是", "Yes", "是", "예", "はい") : t("否", "No", "否", "아니요", "いいえ")
                          : value ?? "—"}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {operation.artifacts.length > 0 && (
                  <div className={styles.files}>
                    {operation.artifacts.map((artifact) => (
                      <button
                        key={artifact.filePath}
                        type="button"
                        onClick={() => void copyValue(artifact.filePath, text.copied)}
                        className="mw-action"
                        title={artifact.filePath}
                      >
                        <StudioIcon name="copy" size={15} />
                        <span className="sr-only">{text.copyPath} · </span>
                        {artifactLabel(t, artifact.label)}
                      </button>
                    ))}
                  </div>
                )}
              </details>
            )}
          </article>
        );
      })}
      {operations.length > batch && (
        <div className={styles.footer}>
          <span role="status">{Math.min(limit, operations.length)} / {operations.length}</span>
          <button
            type="button"
            className="mw-action"
            onClick={() => setLimit(remaining > 0 ? limit + batch : batch)}
          >
            {remaining > 0
              ? t("查看更多记录", "Show more records", "顯示更多記錄", "기록 더 보기", "さらに表示")
              : t("收起较早记录", "Hide older records", "收合較早記錄", "이전 기록 접기", "古い履歴を折りたたむ")}
          </button>
        </div>
      )}
    </div>
  );
}
