import { readObject, isRecord } from "./portable-service-parser";
import type { Resolution } from "./reconcile-review";

const stages = [
  "proposal",
  "reply",
  "request",
  "interrupted",
  "trace",
  "approval",
  "dispatch",
  "returned",
  "query",
  "unknown",
] as const;
export const sampleFormat = "studio.reconcile.sample.v1";
export type Example = {
  format: typeof sampleFormat;
  rows: { stage: (typeof stages)[number]; group: number; ref: string | null }[];
};
// One random namespace per export. Nothing stable is derived from private IDs.
// Shared aliases show only an observed relation inside the selected group.
export function share(report: Resolution) {
  const names = new Map<string, string>();
  const groups = new Map<number, number>();
  const rows = report.linked.map((r) => {
    if (!groups.has(r.file)) groups.set(r.file, groups.size + 1);
    const identity = r.operationId ? ["operation", r.operationId] : r.callId ? ["call", r.callId] : undefined;
    const key = identity && JSON.stringify([r.service, r.instance, r.runId, ...identity]);
    if (key && !names.has(key)) names.set(key, crypto.randomUUID());
    return { stage: r.stage, group: groups.get(r.file)!, ref: key ? names.get(key)! : null };
  });
  const raw = JSON.stringify({ format: sampleFormat, rows });
  verifyExample(raw);
  return raw;
}
export function verifyExample(raw: string): Example {
  const fail = (): never => {
    throw Error("sample");
  };
  const v = readObject(raw);
  if (v.format !== sampleFormat || !Array.isArray(v.rows) || !v.rows.length || v.rows.length > 2048) return fail();
  const rows = v.rows.map((r) => {
    if (
      !isRecord(r) ||
      !Number.isInteger(r.group) ||
      typeof r.group !== "number" ||
      r.group < 1 ||
      r.group > 12 ||
      (r.ref !== null &&
        (typeof r.ref !== "string" ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(r.ref)))
    )
      return fail();
    const stage = stages.find((s) => s === r.stage);
    if (!stage) return fail();
    return { stage, group: r.group, ref: r.ref };
  });
  const sample = { format: sampleFormat, rows } as const;
  if (raw !== JSON.stringify(sample)) return fail();
  return sample;
}
export async function checkedDownload(raw: string) {
  const bytes = await new Blob([raw]).arrayBuffer();
  const copy = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (copy !== raw) throw Error("sample");
  verifyExample(copy);
  return copy;
}
