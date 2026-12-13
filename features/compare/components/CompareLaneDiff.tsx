import type { CompareReviewRow } from "../review-view-model";
import type { CompareReviewDrawerProps } from "./CompareReviewDrawer";
import { CompareLaneUsage } from "./CompareLaneUsage";

type CompareLaneDiffProps = Pick<
  CompareReviewDrawerProps,
  | "locale"
  | "copy"
  | "copyState"
  | "comparePending"
  | "onRerunLane"
  | "onSetBaseLane"
  | "onCopy"
  | "onExportLaneMarkdown"
  | "onPreviewLaneMarkdown"
  | "onCopyLaneMarkdown"
  | "onCopyLaneReviewSummary"
> & { row: CompareReviewRow };

export function CompareLaneDiff({
  locale,
  copy,
  copyState,
  comparePending,
  onRerunLane,
  onSetBaseLane,
  onCopy,
  onExportLaneMarkdown,
  onPreviewLaneMarkdown,
  onCopyLaneMarkdown,
  onCopyLaneReviewSummary,
  row,
}: CompareLaneDiffProps) {
  const { lane, overlap, lengthDelta, schemaStatus } = row;
  return (
    <details className="rounded-2xl border border-white/10 bg-slate-950/75 px-4 py-4">
      <summary className="cursor-pointer list-none">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-medium text-white">
                {lane.targetLabel}
              </p>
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
          <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] font-semibold text-slate-200">
            {copy.openDrawer}
          </span>
        </div>
        <div className="mt-4 grid gap-2 text-xs leading-6 text-slate-300 sm:grid-cols-2">
          <p>
            {copy.overlap}: {(overlap * 100).toFixed(0)}%
          </p>
          <p>
            {copy.lengthDelta}:{" "}
            {lengthDelta >= 0 ? `+${lengthDelta}` : `${lengthDelta}`}
          </p>
          <p>
            {copy.schema}: {schemaStatus}
          </p>
          <p>
            {locale.startsWith("en") ? "Latency" : "耗时"}:{" "}
            {lane.latencyMs.toFixed(1)} ms
          </p>
        </div>
      </summary>

      <div className="mt-4 border-t border-white/10 pt-4">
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
            onClick={() => onSetBaseLane(lane.targetId)}
            className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:bg-white/10"
          >
            {copy.setBaseLane}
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
          <button
            type="button"
            onClick={() => onCopyLaneMarkdown(lane.targetId)}
            className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:bg-white/10"
          >
            {copyState === `compare:lane-markdown:${lane.targetId}`
              ? copy.copied
              : copy.copyLaneMarkdown}
          </button>
          <button
            type="button"
            onClick={() => onCopyLaneReviewSummary(lane.targetId)}
            className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:bg-white/10"
          >
            {copyState === `compare:lane-summary:${lane.targetId}`
              ? copy.copied
              : copy.copyLaneReviewSummary}
          </button>
        </div>

        {lane.warning ? (
          <div className="mt-3 rounded-xl border border-amber-300/20 bg-amber-300/10 px-3 py-3 text-xs leading-6 text-amber-100">
            <span className="font-semibold">{copy.warning}: </span>
            {lane.warning}
          </div>
        ) : null}

        {lane.usage ? (
          <CompareLaneUsage copy={copy} usage={lane.usage} subdued />
        ) : null}

        <p className="mt-3 text-[11px] uppercase tracking-[0.18em] text-slate-500">
          {copy.drawerNotes}
        </p>
        <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-white/10 bg-black/20 px-3 py-3 text-xs leading-6 text-slate-200">
          {lane.content || lane.warning || "—"}
        </pre>
      </div>
    </details>
  );
}
