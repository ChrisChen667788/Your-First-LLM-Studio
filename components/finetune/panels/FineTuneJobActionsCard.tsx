import { StudioIcon } from "@/components/layout/StudioIcon";
import type { AgentFineTuneJob } from "@/lib/agent/types";
import { getFineTuneJobControls } from "@/features/finetune/job-control-state";

type FineTuneJobActionsCardProps = {
  job: AgentFineTuneJob;
  text: Record<string, string>;
  canStart: boolean;
  pending?: boolean;
  hasSourceUrl: boolean;
  actionPending: Record<string, boolean>;
  onStartJob: (jobId: string) => void;
  onRerunJob: (jobId: string) => void;
  onCancelJob: (jobId: string) => void;
  onOpenOutput: (jobId: string) => void;
  onOpenBundle: (jobId: string) => void;
  onCopyOutputDir: (outputDir: string) => void;
  onOpenSource: (jobId: string) => void;
  onExportMarkdownReport: (jobId: string, copyContent: boolean) => void;
  onExportManifestJson: (jobId: string) => void;
  onExportMetricsCsv: (jobId: string) => void;
};

export function FineTuneJobActionsCard({
  job,
  text,
  canStart,
  pending = false,
  hasSourceUrl,
  actionPending,
  onStartJob,
  onRerunJob,
  onCancelJob,
  onOpenOutput,
  onOpenBundle,
  onCopyOutputDir,
  onOpenSource,
  onExportMarkdownReport,
  onExportManifestJson,
  onExportMetricsCsv,
}: FineTuneJobActionsCardProps) {
  const controls = getFineTuneJobControls(job, pending);
  return (
    <>
      <div className="tune-run-tools mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!canStart || !controls.canStart}
          title={!controls.canStart ? text.freshJobRequired : undefined}
          onClick={() => onStartJob(job.id)}
          className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3 py-1.5 text-[11px] font-semibold text-cyan-100 transition enabled:hover:bg-cyan-400/15 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <StudioIcon name="play" size={15}/>
          {text.startJob}
        </button>
        <button
          type="button"
          disabled
          title={text.resumeUnavailable}
          aria-describedby={`resume-boundary-${job.id}`}
          className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-slate-300 opacity-40 cursor-not-allowed"
        >
          {text.resumeJob}
        </button>
        {controls.showRerun ? (
          <button
            type="button"
            disabled={!controls.canRerun}
            onClick={() => onRerunJob(job.id)}
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/30 bg-amber-300/10 px-3 py-1.5 text-[11px] font-semibold text-amber-100 transition enabled:hover:bg-amber-300/15 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <StudioIcon name="refresh" size={15}/>
            {text.rerunJob}
          </button>
        ) : null}
        <button
          type="button"
          disabled={job.status !== "queued" && job.status !== "running"}
          onClick={() => onCancelJob(job.id)}
          className="rounded-full border border-rose-400/30 bg-rose-400/10 px-3 py-1.5 text-[11px] font-semibold text-rose-100 transition enabled:hover:bg-rose-400/15 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {text.cancelJob}
        </button>
      </div>
      <div className="tune-run-tools">
        <button
          type="button"
          onClick={() => onOpenOutput(job.id)}
          className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-slate-100 transition hover:bg-white/10"
        >
          <StudioIcon name="open" size={15}/>{actionPending[`job-output:${job.id}`] ? text.loading : text.openDir}
        </button>
        <button
          type="button"
          onClick={() => onOpenBundle(job.id)}
          className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-slate-100 transition hover:bg-white/10"
        >
          {actionPending[`job-bundle:${job.id}`]
            ? text.loading
            : text.openBundle}
        </button>
        <button
          type="button"
          onClick={() => onCopyOutputDir(job.outputDir)}
          className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-slate-100 transition hover:bg-white/10"
        >
          <StudioIcon name="copy" size={15}/>{text.copyPath}
        </button>
        <button
          type="button"
          disabled={!hasSourceUrl}
          onClick={() => onOpenSource(job.id)}
          className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-slate-100 transition enabled:hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {actionPending[`job-source:${job.id}`]
            ? text.loading
            : text.openSource}
        </button>
        <button
          type="button"
          onClick={() => onExportMarkdownReport(job.id, true)}
          className="rounded-full border border-emerald-400/25 bg-emerald-400/10 px-3 py-1.5 text-[11px] font-semibold text-emerald-100 transition hover:bg-emerald-400/15"
        >
          {text.exportMarkdownReport}
        </button>
        <a
          href={`/api/finetune?action=preview-report&id=${encodeURIComponent(job.id)}&reportFormat=markdown`}
          target="_blank"
          rel="noreferrer"
          className="rounded-full border border-cyan-400/25 bg-cyan-400/10 px-3 py-1.5 text-[11px] font-semibold text-cyan-100 transition hover:bg-cyan-400/15"
        >
          {text.previewReport}
        </a>
        <a
          href={`/api/finetune?action=download-bundle&id=${encodeURIComponent(job.id)}`}
          download
          title={text.completeBundleHint}
          className="rounded-full border border-violet-300/25 bg-violet-300/10 px-3 py-1.5 text-[11px] font-semibold text-violet-100 transition hover:bg-violet-300/15"
        >
          {text.downloadFullBundle}
        </a>
        <button
          type="button"
          onClick={() => onExportManifestJson(job.id)}
          className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-slate-100 transition hover:bg-white/10"
        >
          {text.exportManifestJson}
        </button>
        <button
          type="button"
          onClick={() => onExportMetricsCsv(job.id)}
          className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-slate-100 transition hover:bg-white/10"
        >
          {text.exportMetricsCsv}
        </button>
      </div>
      <p id={`resume-boundary-${job.id}`} className="mt-2 break-words text-[11px] leading-5 text-slate-400">
        {text.resumeUnavailable}
      </p>
      <p className="mt-2 rounded-2xl border border-violet-200/15 bg-violet-300/[0.06] px-3 py-2 text-[11px] leading-5 text-violet-50/75">
        {text.completeBundleHint}
      </p>
    </>
  );
}
