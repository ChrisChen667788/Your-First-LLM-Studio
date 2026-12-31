import type { IntakeProps } from "./portable-intake";
import type { Timing } from "./portable-client-clock";
import type { WaitRun } from "./portable-wait";
import { matchingLog, streamOrigin, streamStage, type StreamPreview } from "./portable-stream";
import { repairTrial } from "./portable-repair";
import type { PortableSide } from "./portable-types";

export const waitLimit = 128;
export type TimedAttempt = WaitRun & {
  status: StreamPreview["result"]["status"] | "blocked" | "timeout";
  protocol: StreamPreview["protocol"] | "none";
  responseId?: string;
  pauses?: Timing["pauses"];
  visibleLine: number | null;
  reasoningLine: number | null;
  issueLine?: number;
};

export function attemptProblem(previous: TimedAttempt[], next: TimedAttempt) {
  if (
    previous.some(
      (r) =>
        r.request === next.request ||
        (next.protocol !== "none" && r.digest === next.digest) ||
        (next.responseId && r.responseId === next.responseId),
    )
  )
    return "duplicate";
  if (previous.length >= waitLimit) return "limit";
}

// A manual association can measure a response even after it was added to the
// queue. Never overwrite that response or use a different task's recorded ID.
export function bindWait(
  { plan, active, rows }: Omit<IntakeProps, "accept">,
  preview: StreamPreview | undefined,
  timing: Timing,
  side: PortableSide,
  line: number,
  input: number | null,
): TimedAttempt | undefined {
  const task = plan.tasks.find((t) => t.line === line);
  if (
    (preview?.frames ?? 0) !== timing.frameCount ||
    !task ||
    !active[side].includes(line) ||
    (timing.preflight && preview)
  )
    return;
  if (preview?.logDigest && preview.logDigest !== timing.digest) return;
  const prior = matchingLog(rows, timing.digest);
  if (prior && (prior.reply.retest !== active.scope || prior.side !== side || prior.original !== line)) return;
  const result = preview?.result;
  const complete = result?.status === "complete";
  if (result?.status === "conflict") return;
  if (
    preview?.id &&
    rows.some(
      (r) =>
        r.reply.responseId === preview.id &&
        (r.reply.retest !== active.scope || r.side !== side || r.original !== line),
    )
  )
    return;
  const recorded = rows.filter((r) => r.reply.retest === active.scope && r.side === side && r.original === line);
  if (
    complete &&
    recorded.some(
      (r) =>
        (streamOrigin in r.reply && r.reply[streamOrigin] !== timing.digest) ||
        r.reply.text !== result.text ||
        (r.reply.model && r.reply.model !== result.model) ||
        (r.reply.responseId && r.reply.responseId !== preview?.id),
    )
  )
    return;
  const trial =
    complete && preview ? streamStage({ plan, active, rows: [] }, preview, side, line)?.row : undefined;
  if (complete && !trial) return;
  const repaired = trial?.verdict === "fail" && repairTrial(plan, trial, active.kinds).outcome === "repaired";
  const {
    clock,
    request,
    digest,
    started,
    sent,
    firstByte,
    reasoning,
    visible,
    ended,
    upstream,
    manual,
    queue,
    cache,
    preflight,
    visibleLine,
    reasoningLine,
  } = timing;
  return {
    side,
    line,
    critical: task.draft.critical,
    clock,
    request,
    digest,
    started,
    sent,
    firstByte,
    reasoning,
    visible,
    ended,
    upstream,
    manual,
    queue,
    cache,
    preflight,
    visibleLine,
    reasoningLine,
    pauses: timing.pauses,
    protocol: preview?.protocol ?? "none",
    status: result?.status ?? (preflight ? "blocked" : "timeout"),
    issueLine: result?.issueLine,
    responseId: preview?.id,
    input,
    complete,
    pass: trial?.verdict === "pass",
    repaired,
  };
}
