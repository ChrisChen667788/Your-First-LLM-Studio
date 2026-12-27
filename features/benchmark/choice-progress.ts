import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";
import type { ChoiceTrial, ReviewQueue } from "./choice-review";

const schema = "studio.choice-progress.v1" as const;
export const maxChoiceProgressBytes = 4096;
export type ProgressContext = {
  evidence: ChoiceTrial;
  runId?: string;
  queue: ReviewQueue;
  required: ReadonlySet<string>;
  pivots: ReadonlySet<string>;
};
export type ProgressFile = {
  schema: typeof schema;
  salt: string;
  scope: string;
  binding: string;
  total: number;
  checked: number[];
};

function ensure(value: unknown): asserts value {
  if (!value) throw Error("Invalid review progress");
}

function hex(data: Uint8Array) {
  return Array.from(data, (n) => n.toString(16).padStart(2, "0")).join("");
}

async function hash(value: unknown) {
  const bytes = new TextEncoder().encode(
    JSON.stringify(value, (_key, item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return item;
      return Object.fromEntries(
        Object.keys(item)
          .sort()
          .map((key) => [key, item[key]]),
      );
    }),
  );
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
}

// Bound only to this scene. Hash small batches so a large report does not
// duplicate all prompts and answers in one string. No per-task hashes leave memory.
async function scopeOf(context: ProgressContext, salt: string, active: () => boolean) {
  const { scene, criteria, pairs, runs, votes } = context.evidence;
  ensure(scene.rows.length > 0 && scene.rows.length <= 2560 && context.queue.length > 0 && context.queue.length <= 256);
  const ids = new Set(scene.rows.map((r) => r.pairId));
  ensure(ids.size === scene.rows.length);
  const chunks: string[] = [];
  for (let start = 0; start < scene.rows.length; start += 16) {
    ensure(active());
    const rows = scene.rows.slice(start, start + 16).map((row) => {
      const pair = pairs.get(row.pairId);
      ensure(pair && pair.scenario === scene.scenario && pair.caseId === row.caseId && pair.round === row.round);
      return [row, pair];
    });
    chunks.push(await hash([schema, salt, start, rows]));
  }
  const { rows: _rows, ...summary } = scene;
  return hash([schema, salt, context.runId, summary, criteria, runs, votes.filter((v) => ids.has(v.pairId)), chunks]);
}
function queueOrder(queue: ReviewQueue) {
  return queue.map((q) => [q.task.ordinal, q.task.id, q.focus, q.reason]);
}
function queueKey({ queue, required, pivots }: ProgressContext, scope: string, checked: number[]) {
  ensure(new Set(queue.map((q) => q.task.ordinal)).size === queue.length);
  return hash([schema, scope, queueOrder(queue), [...required].sort(), [...pivots].sort(), checked]);
}

export function parseChoiceProgress(raw: string): ProgressFile {
  ensure(raw.length > 0 && new TextEncoder().encode(raw).byteLength <= maxChoiceProgressBytes);
  const text = raw.replace(/^\uFEFF/, "");
  const data = JSON.parse(text) as ProgressFile;
  ensure(data && data.schema === schema && Object.keys(data).length === 6 && countJsonMembers(text, true) === 6);
  ensure(typeof data.salt === "string" && /^[a-f0-9]{32}$/.test(data.salt));
  for (const value of [data.scope, data.binding]) ensure(typeof value === "string" && /^[a-f0-9]{64}$/.test(value));
  // Accept only unsigned decimal integer tokens, not strings or fractional
  // numbers that may round to an integer during JSON parsing.
  const outside = text.replace(/"(?:\\.|[^"\\])*"/gu, "");
  ensure(!/[.Ee-]/.test(outside));
  ensure(Number.isSafeInteger(data.total) && data.total >= 1 && data.total <= 256);
  ensure(Array.isArray(data.checked) && data.checked.length <= data.total);
  let last = 0;
  for (const ordinal of data.checked) {
    ensure(Number.isSafeInteger(ordinal) && ordinal > last && ordinal <= 256);
    last = ordinal;
  }
  return data;
}

export function progressIndices(queue: ReviewQueue, checked: ReadonlySet<string>) {
  return queue
    .filter((q) => checked.has(q.task.id))
    .map((q) => q.task.ordinal)
    .sort((a, b) => a - b);
}

// This is a consistency check, not authentication. The salt is intentionally
// fresh per file and public. Keep progress files private.
export async function makeChoiceProgress(
  context: ProgressContext,
  done: ReadonlySet<string>,
  active = () => true,
): Promise<ProgressFile> {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  const checked = progressIndices(context.queue, done);
  const scope = await scopeOf(context, salt, active);
  const binding = await queueKey(context, scope, checked);
  ensure(active());
  return { schema, salt, scope, binding, total: context.queue.length, checked };
}

export async function previewChoiceProgress(
  raw: string,
  context: ProgressContext,
  done: ReadonlySet<string>,
  active = () => true,
) {
  const file = parseChoiceProgress(raw);
  const actual = await scopeOf(context, file.salt, active);
  ensure(active());
  if (actual !== file.scope) return { status: "scope" } as const;
  if (file.total !== context.queue.length || (await queueKey(context, actual, file.checked)) !== file.binding)
    return { status: "queue" } as const;
  ensure(active());
  const selected = new Set(file.checked);
  const members = context.queue.filter((q) => selected.has(q.task.ordinal));
  ensure(members.length === selected.size);
  const additions = members.filter((q) => !done.has(q.task.id)).length;
  const removals = context.queue.filter((q) => done.has(q.task.id) && !selected.has(q.task.ordinal)).length;
  return {
    status: "matched",
    additions,
    removals,
    total: file.total,
    checked: file.checked,
    queue: JSON.stringify(queueOrder(context.queue)),
  } as const;
}

export type ProgressPreview = Awaited<ReturnType<typeof previewChoiceProgress>>;
export function restoreChecked(preview: ProgressPreview, queue: ReviewQueue) {
  ensure(
    preview.status === "matched" && preview.total === queue.length && preview.queue === JSON.stringify(queueOrder(queue)),
  );
  const selected = new Set(preview.checked);
  const restored = new Map<string, string>();
  for (const q of queue) if (selected.has(q.task.ordinal)) restored.set(q.task.id, q.reason);
  ensure(restored.size === selected.size);
  return restored;
}
export function nextOpenTask(queue: ReviewQueue, done: ReadonlySet<string>) {
  return queue.find((q) => !done.has(q.task.id))?.task.ordinal;
}
