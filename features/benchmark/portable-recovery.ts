import { readPartitionFiles } from "./portable-partitions";
import { classifyAttempts, type AttemptEvent } from "./portable-attempts";
import type { IntakeProps } from "./portable-intake";
import type { PortablePlan, PortableSide } from "./portable-types";
import type { ScoredReply } from "./portable-review";

export type RecoveryInput = Pick<IntakeProps, "active" | "plan" | "rows">;
export const states = ["received", "unsent", "unknown"] as const;
export const causes = ["missing", "duplicate", "template", "role", "document", "prompt", "extra"] as const;
type Cause = (typeof causes)[number];
export type SourceRow = { line: number; raw: string; reasons: Cause[] };
export type RecoverySource = SourceRow[];

// Only the two fields from portableTasks belong in a re-export. Keep the
// original JSON token spelling and order, even with CRLF or escaped text.
export async function recoverySource(plan: PortablePlan, file: Blob): Promise<RecoverySource> {
  const groups = await readPartitionFiles([file]);
  if (!groups) throw Error("read");
  const map = new Map(plan.tasks.map((t) => [t.id, t]));
  return groups
    .map((group) => {
      const task = map.get(group.id);
      if (!task) throw Error("batch");
      const first = group.rows[0],
        obj = JSON.parse(first.raw),
        reasons: Cause[] = [];
      if (group.rows.length !== 1 || group.copies) reasons.push("duplicate");
      if ("template" in obj || "chat_template" in obj) reasons.push("template");
      if ("role" in obj || "messages" in obj) reasons.push("role");
      if ("documents" in obj || "attachments" in obj || "document" in obj) reasons.push("document");
      if (obj.prompt !== task.prompt) reasons.push("prompt");
      if (
        first.sensitive ||
        obj.custom_id !== task.id ||
        first.keys.some(
          (k) =>
            ![
              "custom_id",
              "prompt",
              "role",
              "messages",
              "template",
              "chat_template",
              "document",
              "documents",
              "attachments",
            ].includes(k),
        )
      )
        reasons.push("extra");
      return { line: task.line, raw: reasons.length ? "" : first.raw, reasons, position: first.location.start };
    })
    .sort((a, b) => a.position - b.position);
}
export function recoveryPlan(
  { active, plan, rows }: RecoveryInput,
  events: AttemptEvent[],
  side: PortableSide,
  source?: RecoverySource,
) {
  const slots = classifyAttempts(active, rows, events);
  const counts = Object.fromEntries(states.map((k) => [k, slots.filter((s) => s.status === k).length])) as Record<
    (typeof states)[number],
    number
  >;
  const matches =
    source ??
    plan.tasks.map((t) => ({
      line: t.line,
      raw: JSON.stringify({ custom_id: t.id, prompt: t.prompt }),
      reasons: [] as Cause[],
    }));
  const needed = slots.filter((s) => s.status === "unsent" && s.side === side).map((s) => s.line);
  const usable = matches.filter((m) => needed.includes(m.line) && !m.reasons.length);
  const blocked = needed.flatMap((line) => {
    const reasons = matches.find((m) => m.line === line)?.reasons ?? ["missing" as const];
    return reasons.length ? [{ line, reasons }] : [];
  });
  return { counts, slots, usable, blocked };
}
export function recoverBatch(usable: RecoverySource, limit: number, exclude: number[]) {
  if (!Number.isSafeInteger(limit) || limit < 0 || limit > 12) throw Error("limit");
  const next = usable.filter((m) => m.raw && !m.reasons.length && !exclude.includes(m.line)).slice(0, limit);
  return { lines: next.map((m) => m.line), content: next.map((m) => m.raw).join("\n") };
}
export function replayCounts(rows: ScoredReply[]) {
  const complete = rows.filter((r) => r.reply.state === "complete");
  return {
    completed: new Set(complete.map((r) => r.side + ":" + r.original)).size,
    attempts: rows.length,
    scored: rows.filter((r) => r.verdict !== "pending").length,
  };
}
