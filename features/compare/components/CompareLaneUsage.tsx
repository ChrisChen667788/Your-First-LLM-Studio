import type { AgentCompareLaneResult } from "@/lib/agent/types";

export function CompareLaneUsage({
  copy,
  usage,
  subdued = false,
}: {
  copy: Record<string, string>;
  usage: NonNullable<AgentCompareLaneResult["usage"]>;
  subdued?: boolean;
}) {
  const textClass = subdued ? "text-slate-400" : "text-slate-300";
  return (
    <div className={`mt-3 flex flex-wrap gap-2 text-[11px] ${textClass}`}>
      <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1">
        {copy.usage}
      </span>
      <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1">
        {copy.promptTokens} {usage.promptTokens}
      </span>
      <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1">
        {copy.completionTokens} {usage.completionTokens}
      </span>
      <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1">
        {copy.totalTokens} {usage.totalTokens}
      </span>
    </div>
  );
}
