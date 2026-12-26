"use client";

import { StudioIcon } from "@/components/layout/StudioIcon";
import { useTrainingText } from "@/features/finetune/use-training-text";
import type { AgentFineTuneJob, AgentFineTuneReportExport } from "@/lib/agent/types";
import styles from "./Reports.module.css";

type FineTuneLatestReportCardProps = {
  job: AgentFineTuneJob;
  latestReport?: AgentFineTuneReportExport | null;
  text: Record<string, string>;
  actionPending: Record<string, boolean>;
  copyValue: (value: string, message?: string) => void | Promise<void>;
  onOpenReports: (jobId: string) => void | Promise<void>;
  formatSignedNumber: (value?: number | null, digits?: number) => string;
  formatSignedDurationMs: (value?: number | null) => string;
  formatSignedInteger: (value?: number | null) => string;
};

function ReportValues({ entries }: { entries: [string, number | string][] }) {
  return (
    <dl className={styles.metrics}>
      {entries.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function FineTuneLatestReportCard({
  job,
  latestReport,
  text,
  actionPending,
  copyValue,
  onOpenReports,
  formatSignedNumber,
  formatSignedDurationMs,
  formatSignedInteger,
}: FineTuneLatestReportCardProps) {
  const t = useTrainingText();
  if (!latestReport) return null;
  const { runComparison: comparison, evidence, metricsSummary: metrics, format, filePath } = latestReport;
  const delta = comparison?.deltaToPrevious;
  const pending = Boolean(actionPending[`job-reports:${job.id}`]);
  const conclusions = {
    improved: text.lifecycleDiffImproved,
    regressed: text.lifecycleDiffRegressed,
    mixed: text.lifecycleDiffMixed,
    stable: text.lifecycleDiffStable,
    "insufficient-data": t("数据不足", "Insufficient data", "資料不足", "데이터 부족", "データ不足"),
  };
  const reportFormat = { markdown: "Markdown", "manifest-json": "JSON", "metrics-csv": "CSV" }[format];
  return (
    <article className={styles.report}>
      <header className={styles.header}>
        <h3><StudioIcon name="file" size={17} />{text.latestReport} · {reportFormat}</h3>
        <div className={styles.meta}>
          <span>{text.reportPoints} · {metrics.pointCount}</span>
          <span>{text.reportLatestStep} · {metrics.latestStep ?? "—"}</span>
        </div>
      </header>
      <p className={styles.path}>{text.reportPath} · <bdi>{filePath}</bdi></p>
      <div className={styles.files}>
        <a
          href={`/api/finetune?action=preview-report&id=${encodeURIComponent(job.id)}&reportFormat=${format}`}
          target="_blank"
          rel="noreferrer"
          className="mw-action"
        >
          <StudioIcon name="open" size={15} />{text.previewReport}
        </a>
        <a
          href={`/api/finetune?action=download-bundle&id=${encodeURIComponent(job.id)}`}
          download
          title={text.completeBundleHint}
          className="mw-action"
        >
          {text.downloadFullBundle}
        </a>
        <button type="button" onClick={() => void copyValue(filePath, text.copied)} className="mw-action">
          <StudioIcon name="copy" size={15} />{text.copyReportPath}
        </button>
        <button type="button" disabled={pending} onClick={() => void onOpenReports(job.id)} className="mw-action">
          {pending ? text.loading : text.openReports}
        </button>
      </div>
      {comparison && (
        <section>
          <header className={styles.header}>
            <h4>{text.runComparison}</h4>
            <bdi>{comparison.adapterName}</bdi>
          </header>
          <ReportValues entries={[
            [text.runsCompared, comparison.runCount],
            [text.bestValLoss, comparison.bestValidationLoss?.toFixed(4) ?? "—"],
            [text.latestValLoss, comparison.latestValidationLoss?.toFixed(4) ?? "—"],
          ]} />
        </section>
      )}
      {delta && (
        <section>
          <header className={styles.header}>
            <h4>{text.runDelta}</h4>
            <span>{text.deltaConclusion} · <strong>{conclusions[delta.conclusion]}</strong></span>
          </header>
          <p className={styles.path}>{text.previousRun} · <bdi>{delta.previousJobId}</bdi></p>
          <ReportValues entries={[
            [text.trainDelta, formatSignedNumber(delta.trainLatestDelta, 4)],
            [text.validDelta, formatSignedNumber(delta.validLatestDelta, 4)],
            [text.bestValidDelta, formatSignedNumber(delta.validBestDelta, 4)],
            [text.durationDelta, formatSignedDurationMs(delta.durationMsDelta)],
            [text.stepDelta, formatSignedInteger(delta.latestStepDelta)],
          ]} />
        </section>
      )}
      {evidence && (
        <section>
          <header className={styles.header}>
            <h4>{text.evidenceSummary}</h4>
            <span>{evidence.compareEvents.length || evidence.benchmarkRuns.length
              ? text.evidenceReady
              : text.evidenceMissing}</span>
          </header>
          <ReportValues entries={[
            [text.evidenceTimeline, evidence.timelineEvents.length],
            [text.evidenceCompare, evidence.compareEvents.length],
            [text.evidenceBenchmark, evidence.benchmarkEvents.length],
            [text.evidenceBenchmarkRuns, evidence.benchmarkRuns.length],
          ]} />
        </section>
      )}
    </article>
  );
}
