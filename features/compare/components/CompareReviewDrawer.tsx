import { UpgradeRegressionControl } from "@/features/benchmark/UpgradeRegressionControl";
import { useMemo } from "react";
import { buildCompareReviewRows } from "../review-view-model";
import type {
  AgentCompareResponse,
  AgentCompareReviewSummaryDetail,
  AgentCompareReviewSummaryTone,
} from "@/lib/agent/types";
import { CompareLaneDiff } from "./CompareLaneDiff";
import { CompareBaseLaneResult } from "./CompareBaseLaneResult";

export type { CompareReviewRow } from "../review-view-model";

export type CompareReviewDrawerProps = {
  locale: string;
  copy: Record<string, string>;
  copyState: string;
  comparePending: boolean;
  compareResult: AgentCompareResponse | null;
  compareReviewSummaryTone: AgentCompareReviewSummaryTone;
  compareReviewSummaryDetail: AgentCompareReviewSummaryDetail;
  compareBaseTargetId: string;
  onRerunLane: (targetId: string) => void;
  onSetBaseLane: (targetId: string) => void;
  onCopy: (text: string, key: string) => void;
  onExportLaneMarkdown: (targetId: string) => void;
  onPreviewLaneMarkdown: (targetId: string) => void;
  onCopyLaneMarkdown: (targetId: string) => void;
  onCopyLaneReviewSummary: (targetId: string) => void;
  onCompareReviewSummaryToneChange: (
    value: AgentCompareReviewSummaryTone,
  ) => void;
  onCompareReviewSummaryDetailChange: (
    value: AgentCompareReviewSummaryDetail,
  ) => void;
};

export function CompareReviewDrawer(props: CompareReviewDrawerProps) {
  const {
    copy,
    compareResult,
    compareReviewSummaryTone,
    compareReviewSummaryDetail,
    compareBaseTargetId,
    onCompareReviewSummaryToneChange,
    onCompareReviewSummaryDetailChange,
  } = props;
  const baseResult = useMemo(
    () =>
      compareResult?.results.find(
        (lane) => lane.targetId === compareBaseTargetId,
      ) ||
      compareResult?.results[0] ||
      null,
    [compareBaseTargetId, compareResult?.results],
  );
  const reviewRows = useMemo(
    () =>
      buildCompareReviewRows({
        results: compareResult?.results,
        baseResult,
        schemaUnavailableLabel: copy.schemaUnavailable,
        schemaMatchLabel: copy.schemaMatch,
        schemaMismatchLabel: copy.schemaMismatch,
      }),
    [
      baseResult,
      compareResult?.results,
      copy.schemaMatch,
      copy.schemaMismatch,
      copy.schemaUnavailable,
    ],
  );
  const primaryReviewRow =
    reviewRows.find((row) => row.isBase) || reviewRows[0] || null;
  const secondaryReviewRows = reviewRows.filter((row) => !row.isBase);

  return (
    <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.22em] text-slate-500">
            {copy.resultReview}
          </p>
          <p className="mt-2 text-sm leading-6 text-slate-400">
            {copy.resultReviewHint}
          </p>
        </div>
        <div className="flex flex-wrap items-start gap-3">
          <div className="rounded-2xl border border-white/10 bg-black/20 px-3 py-2">
            <p className="text-[10px] uppercase tracking-[0.18em] text-slate-500">
              {copy.reviewSummaryTone}
            </p>
            <p className="mt-1 text-[11px] leading-5 text-slate-400">
              {copy.reviewSummaryToneHint}
            </p>
            <div className="mt-2 inline-flex rounded-full border border-white/10 bg-white/[0.04] p-1">
              {(
                [
                  ["issue", copy.reviewSummaryToneIssue],
                  ["pr", copy.reviewSummaryTonePr],
                  ["chat", copy.reviewSummaryToneChat],
                ] as Array<[AgentCompareReviewSummaryTone, string]>
              ).map(([tone, label]) => (
                <button
                  key={tone}
                  type="button"
                  onClick={() => onCompareReviewSummaryToneChange(tone)}
                  className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${
                    compareReviewSummaryTone === tone
                      ? "bg-cyan-400/15 text-cyan-50"
                      : "text-slate-300 hover:bg-white/[0.06]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="rounded-2xl border border-white/10 bg-black/20 px-3 py-2">
            <p className="text-[10px] uppercase tracking-[0.18em] text-slate-500">
              {copy.reviewSummaryDetail}
            </p>
            <p className="mt-1 text-[11px] leading-5 text-slate-400">
              {copy.reviewSummaryDetailHint}
            </p>
            <div className="mt-2 inline-flex rounded-full border border-white/10 bg-white/[0.04] p-1">
              {(
                [
                  ["compact", copy.reviewSummaryDetailCompact],
                  ["strict-review", copy.reviewSummaryDetailStrict],
                  ["friendly-report", copy.reviewSummaryDetailFriendly],
                ] as Array<[AgentCompareReviewSummaryDetail, string]>
              ).map(([detail, label]) => (
                <button
                  key={detail}
                  type="button"
                  onClick={() => onCompareReviewSummaryDetailChange(detail)}
                  className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${
                    compareReviewSummaryDetail === detail
                      ? "bg-violet-400/15 text-violet-50"
                      : "text-slate-300 hover:bg-white/[0.06]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {compareResult ? (
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2 text-right">
              <p className="text-[10px] uppercase tracking-[0.18em] text-slate-500">
                {copy.latestRun}
              </p>
              <p className="mt-1 text-xs text-white">
                {new Date(compareResult.generatedAt).toLocaleString()}
              </p>
            </div>
          ) : null}
        </div>
      </div>

      {!compareResult ? (
        <div className="mt-4 rounded-2xl border border-dashed border-white/10 bg-black/20 px-4 py-4 text-sm leading-6 text-slate-400">
          {copy.noResults}
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          {primaryReviewRow ? (
            <CompareBaseLaneResult
              {...props}
              row={primaryReviewRow}
              fairnessFingerprint={compareResult.fairnessFingerprint}
            />
          ) : null}

          {secondaryReviewRows.length ? (
            <div className="rounded-2xl border border-white/10 bg-black/20 px-4 py-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] uppercase tracking-[0.22em] text-slate-500">
                    {copy.secondaryDiffs}
                  </p>
                  <p className="mt-2 text-sm leading-6 text-slate-400">
                    {copy.secondaryDiffsHint}
                  </p>
                </div>
                <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] text-slate-300">
                  {secondaryReviewRows.length}
                </span>
              </div>
              <div className="mt-4 grid gap-3 2xl:grid-cols-2">
                {secondaryReviewRows.map((row) => (
                  <CompareLaneDiff
                    key={`${compareResult.runId}:${row.lane.targetId}`}
                    {...props}
                    row={row}
                  />
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}
      {compareResult?.results.filter(l=>l.ok && l.content && l.sourceInput).map(l=>
        <div key={l.sourceInput!.requestId + ":" + l.targetId} className="mt-2">
          <span className="text-xs text-slate-400">{l.targetLabel}</span>
          <UpgradeRegressionControl source={{action:"compare",runId:l.sourceInput!.requestId,targetId:l.targetId,prompt:l.sourceInput!.prompt,output:l.content}}/>
        </div>)}
    </section>
  );
}
