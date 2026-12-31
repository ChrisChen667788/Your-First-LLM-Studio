import { portableTasks } from "./portable-sheet";
import { parsePortableResponses, stagePortableResponses, readResponseFile, ResponseError } from "./portable-responses";
import { appendPortable, type ScoredReply } from "./portable-review";
import type { PortablePlan, PortableSide, PortableStage } from "./portable-types";
import type { historyBudget } from "./portable-history";

export const queueLimit = 8;
type Slice = { side: PortableSide; lines: number[]; bytes: number; data: string; oversize: boolean };
// Preserve the original ID even when only one side is missing a reply.
export function splitBudget(
  plan: PortablePlan,
  budget: ReturnType<typeof historyBudget>,
  maxBytes: number,
  maxTasks: number,
) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0 || !Number.isSafeInteger(maxTasks) || maxTasks <= 0)
    throw Error("budget");
  const result: Slice[] = [];
  const encoder = new TextEncoder();
  for (const side of ["A", "B"] as const) {
    const wanted = new Set(budget[side]);
    let current: Slice | undefined;
    for (const task of plan.tasks) {
      if (!wanted.delete(task.line)) continue;
      const data = portableTasks({ ...plan, tasks: [task] });
      const bytes = encoder.encode(data).length;
      if (!current || current.lines.length >= maxTasks || current.bytes + bytes + 1 > maxBytes) {
        current = { side, lines: [], bytes: 0, data: "", oversize: bytes > maxBytes };
        result.push(current);
      }
      if (current.lines.length) {
        current.bytes++;
        current.data += "\n";
      }
      current.lines.push(task.line);
      current.bytes += bytes;
      current.data += data;
    }
    if (wanted.size) throw Error("mapping");
  }
  return result;
}

export function addImport(
  plan: PortablePlan,
  rows: ScoredReply[],
  side: PortableSide,
  stage: PortableStage,
  source: number,
  mode: "queue" | "preview" = "queue",
) {
  if (
    (mode === "queue" && (stage.unmatched || stage.conflicts)) ||
    !Number.isSafeInteger(source) ||
    source <= 0 ||
    rows.some((r) => r.reply.source === source)
  )
    return { issue: "mapping" } as const;
  return appendPortable(plan, rows, side, { ...stage, replies: stage.replies.map((r) => ({ ...r, source })) });
}
export function undoImport(rows: ScoredReply[]) {
  const source = rows.at(-1)?.reply.source;
  return source ? rows.filter((r) => r.reply.source !== source) : rows;
}
export type QueueItem = {
  number: number;
  issue?: "read" | "mixed" | "choose" | "conflict";
  stage?: PortableStage;
  line?: number;
};
export async function preflightFiles(plan: PortablePlan, files: File[], active: () => boolean) {
  if (!files.length || files.length > queueLimit) throw Error("count");
  const items: QueueItem[] = [];
  for (const file of files) {
    if (!active()) return;
    const number = items.length + 1;
    try {
      const data = await readResponseFile(file, active);
      if (data === undefined || !active()) return;
      const { stage, ready, rows } = stagePortableResponses(plan, parsePortableResponses(data));
      if (stage.unmatched)
        items.push({ number, issue: "mixed", line: rows.find((r) => r.info.id && !r.line)?.info.line });
      else if (stage.conflicts)
        items.push({ number, issue: "conflict", line: rows.find((r) => r.collision === "conflict")?.info.line });
      else if (!ready) items.push({ number, issue: "choose" });
      else items.push({ number, stage });
    } catch (error) {
      items.push({ number, issue: "read", line: error instanceof ResponseError ? error.line : undefined });
    }
  }
  return active() ? items : undefined;
}
