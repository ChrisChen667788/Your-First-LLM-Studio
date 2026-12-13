import { useMemo } from "react";
import type { AgentCompareOutputShape } from "@/lib/agent/types";
import {
  buildCompareBenchmarkPrompt,
  buildCompareBenchmarkPromptDiff,
} from "@/lib/agent/compare-share";

export type CompareBenchmarkHandoffProps = {
  copy: Record<string, string>;
  copyState: string;
  canSend: boolean;
  benchmarkPending: boolean;
  input: string;
  systemPrompt: string;
  compareOutputShape: AgentCompareOutputShape;
  compareBenchmarkUseOutputContract: boolean;
  compareBenchmarkPreviewDiffOnly: boolean;
  onCompareBenchmarkUseOutputContractChange: (value: boolean) => void;
  onCompareBenchmarkPreviewDiffOnlyChange: (value: boolean) => void;
  onSendToBenchmark: () => void;
  onCopy: (text: string, key: string) => void;
};

export function CompareBenchmarkHandoff({
  copy,
  copyState,
  canSend,
  benchmarkPending,
  input,
  systemPrompt,
  compareOutputShape,
  compareBenchmarkUseOutputContract,
  compareBenchmarkPreviewDiffOnly,
  onSendToBenchmark,
  onCompareBenchmarkUseOutputContractChange,
  onCompareBenchmarkPreviewDiffOnlyChange,
  onCopy,
}: CompareBenchmarkHandoffProps) {
  const benchmarkPrompt = useMemo(() => {
    const buildPreview = compareBenchmarkPreviewDiffOnly
      ? buildCompareBenchmarkPromptDiff
      : buildCompareBenchmarkPrompt;
    return buildPreview({
      input,
      systemPrompt,
      compareOutputShape,
      compareBenchmarkUseOutputContract,
    });
  }, [
    input,
    systemPrompt,
    compareOutputShape,
    compareBenchmarkUseOutputContract,
    compareBenchmarkPreviewDiffOnly,
  ]);

  return (
    <>
      <button
        type="button"
        disabled={!canSend}
        onClick={onSendToBenchmark}
        className="w-full rounded-2xl border border-violet-400/20 bg-violet-400/10 px-4 py-3 text-left text-sm text-violet-100 transition hover:bg-violet-400/15 disabled:cursor-not-allowed disabled:opacity-60"
      >
        <span className="block font-medium">
          {benchmarkPending ? copy.benchmarkPending : copy.benchmarkAction}
        </span>
        <span className="mt-1 block text-xs leading-6 text-violet-100/80">
          {copy.benchmarkHint}
        </span>
      </button>
      <label className="flex items-start gap-3 rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-sm text-slate-200">
        <input
          type="checkbox"
          checked={compareBenchmarkUseOutputContract}
          onChange={(event) =>
            onCompareBenchmarkUseOutputContractChange(event.target.checked)
          }
          className="mt-1 rounded border-white/20 bg-slate-950"
        />
        <span>
          <span className="block font-medium">
            {copy.benchmarkContractToggle}
          </span>
          <span className="mt-1 block text-xs leading-6 text-slate-400">
            {copy.benchmarkContractHint}
          </span>
        </span>
      </label>
      <div className="rounded-2xl border border-white/10 bg-black/20 px-4 py-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] uppercase tracking-[0.22em] text-slate-500">
              {copy.benchmarkPromptPreview}
            </p>
            <p className="mt-2 text-xs leading-6 text-slate-400">
              {copy.benchmarkPromptPreviewHint}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] text-slate-200">
              <input
                type="checkbox"
                checked={compareBenchmarkPreviewDiffOnly}
                onChange={(event) =>
                  onCompareBenchmarkPreviewDiffOnlyChange(event.target.checked)
                }
                className="rounded border-white/20 bg-slate-950"
              />
              {copy.benchmarkPromptDiffOnly}
            </label>
            <button
              type="button"
              onClick={() =>
                onCopy(benchmarkPrompt, "compare:benchmark-prompt")
              }
              className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:bg-white/10"
            >
              {copyState === "compare:benchmark-prompt"
                ? copy.copied
                : copy.benchmarkPromptCopy}
            </button>
          </div>
        </div>
        <textarea
          readOnly
          value={benchmarkPrompt}
          rows={6}
          className="mt-3 w-full resize-none rounded-2xl border border-white/10 bg-slate-950/90 px-4 py-3 font-mono text-xs leading-6 text-slate-200 outline-none"
        />
      </div>
    </>
  );
}
