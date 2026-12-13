import type { CompareReviewRow } from "../review-view-model";
import type { CompareReviewDrawerProps } from "./CompareReviewDrawer";
import { CompareLaneUsage } from "./CompareLaneUsage";
import type { ReactNode } from "react";
import { formatContextWindowLabel } from "./compare-utils";

type CompareBaseLaneResultProps = Pick<
  CompareReviewDrawerProps,
  | "locale"
  | "copy"
  | "copyState"
  | "comparePending"
  | "onRerunLane"
  | "onCopy"
  | "onExportLaneMarkdown"
  | "onPreviewLaneMarkdown"
> & { row: CompareReviewRow; fairnessFingerprint: string };

export function CompareBaseLaneResult({
  locale,
  copy,
  copyState,
  comparePending,
  onRerunLane,
  onCopy,
  onExportLaneMarkdown,
  onPreviewLaneMarkdown,
  row,
  fairnessFingerprint,
}: CompareBaseLaneResultProps) {
  const { lane } = row;
  return (
    <article className="rounded-[26px] border border-cyan-400/15 bg-[linear-gradient(135deg,rgba(15,23,42,0.92),rgba(2,6,23,0.88))] px-4 py-4 shadow-[0_24px_70px_rgba(2,6,23,0.35)]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[11px] uppercase tracking-[0.22em] text-cyan-200/80">
            {copy.primaryResult}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <p className="text-base font-semibold text-white">
              {lane.targetLabel}
            </p>
            <span className="rounded-full bg-cyan-400/10 px-2 py-[3px] text-[10px] uppercase tracking-[0.18em] text-cyan-100">
              {copy.baseLaneTag}
            </span>
            <span
              className={`rounded-full px-2 py-[3px] text-[10px] uppercase tracking-[0.18em] ${
                lane.ok
                  ? "bg-emerald-400/10 text-emerald-200"
                  : "bg-rose-400/10 text-rose-200"
              }`}
            >
              {lane.ok ? copy.laneOk : copy.laneFailed}
            </span>
          </div>
          <p className="mt-2 text-xs leading-6 text-slate-400">
            {lane.providerLabel} · {lane.resolvedModel}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onRerunLane(lane.targetId)}
            disabled={comparePending}
            className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {copy.rerunLane}
          </button>
          <button
            type="button"
            onClick={() =>
              onCopy(
                lane.content || lane.warning || "",
                `compare:${lane.targetId}`,
              )
            }
            className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:bg-white/10"
          >
            {copyState === `compare:${lane.targetId}`
              ? copy.copied
              : copy.copyOutput}
          </button>
          <button
            type="button"
            onClick={() => onExportLaneMarkdown(lane.targetId)}
            className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:bg-white/10"
          >
            {copy.exportLane}
          </button>
          <button
            type="button"
            onClick={() => onPreviewLaneMarkdown(lane.targetId)}
            className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:bg-white/10"
          >
            {copy.previewLane}
          </button>
        </div>
      </div>

      <div className="mt-4 grid gap-4 2xl:grid-cols-[minmax(0,1.2fr)_minmax(320px,0.8fr)]">
        <pre className="min-h-[220px] max-h-[420px] overflow-auto whitespace-pre-wrap break-words rounded-2xl border border-white/10 bg-black/25 px-4 py-4 text-xs leading-6 text-slate-100">
          {lane.content || lane.warning || "—"}
        </pre>
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <ReviewMetric label={copy.actualContext}>
              {formatContextWindowLabel(lane.contextWindow)}
            </ReviewMetric>
            <ReviewMetric label={locale.startsWith("en") ? "Latency" : "耗时"}>
              {lane.latencyMs.toFixed(1)} ms
            </ReviewMetric>
            <ReviewMetric label={copy.overlap}>
              {(row.overlap * 100).toFixed(0)}%
            </ReviewMetric>
            <ReviewMetric label={copy.schema}>{row.schemaStatus}</ReviewMetric>
          </div>
          {lane.usage ? (
            <CompareLaneUsage copy={copy} usage={lane.usage} />
          ) : null}
          <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-3">
            <p className="text-[10px] uppercase tracking-[0.18em] text-slate-500">
              {copy.fairnessFingerprint}
            </p>
            <p className="mt-2 text-xs leading-6 text-slate-300">
              {fairnessFingerprint}
            </p>
          </div>
          {lane.warning ? (
            <div className="rounded-2xl border border-amber-300/20 bg-amber-300/10 px-3 py-3 text-xs leading-6 text-amber-100">
              <span className="font-semibold">{copy.warning}: </span>
              {lane.warning}
            </div>
          ) : null}
        </div>
      </div>
    </article>
  );
}

function ReviewMetric({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-3">
      <p className="text-[10px] uppercase tracking-[0.18em] text-slate-500">
        {label}
      </p>
      <p className="mt-2 text-sm font-semibold text-white">{children}</p>
    </div>
  );
}
