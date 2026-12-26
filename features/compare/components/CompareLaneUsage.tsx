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
  return (
    <dl className="cc-usage" data-subdued={subdued} aria-label={copy.usage}>
      <div>
        <dt>{copy.promptTokens}</dt>
        <dd>{usage.promptTokens ?? "—"}</dd>
      </div>
      <div>
        <dt>{copy.completionTokens}</dt>
        <dd>{usage.completionTokens ?? "—"}</dd>
      </div>
      <div>
        <dt>{copy.totalTokens}</dt>
        <dd>{usage.totalTokens ?? "—"}</dd>
      </div>
    </dl>
  );
}
