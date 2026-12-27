import { z } from "zod";
import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";
import type { DeviceRow } from "./device-breakdown";
import { runCoverage } from "./device-insights";
import { parseDeviceReceipt, type Receipt } from "./device-receipt";

const amount = z.number().int().min(0).max(1000000);
const issue = z.enum(["pressure", "sensor", "budget", "cancelled", "other"]);
const signal = z
  .strictObject({
    schema: z.literal("studio.stopped-run.v1"),
    cause: issue,
    planned: amount.min(1),
    notStarted: amount,
    notSent: amount,
    unfinished: amount,
    completed: amount,
    elapsedSeconds: amount.optional(),
  })
  .refine((x) => x.planned === x.notStarted + x.notSent + x.unfinished + x.completed);
export type StopNote = z.infer<typeof signal>;

export function stopNote(report: Receipt, duration = false): StopNote {
  if (!report.stopped) throw new Error("completed");
  const c = runCoverage(report);
  return signal.parse({
    schema: "studio.stopped-run.v1",
    cause:
      report.stopped === "memory-pressure"
        ? "pressure"
        : report.stopped === "sensor-missing" || report.stopped === "pressure-unavailable"
          ? "sensor"
          : report.stopped === "budget"
            ? "budget"
            : report.stopped === "cancelled"
              ? "cancelled"
              : "other",
    planned: c.timed,
    notStarted: c.unstarted,
    notSent: c.unsent,
    unfinished: c.failed,
    completed: c.passed + c.late + c.wrong,
    ...(duration ? { elapsedSeconds: Math.ceil(report.elapsedMs / 1000) } : {}),
  });
}

export async function readStopNote(file: File) {
  if (!file.size || file.size > 2048) throw new Error("size");
  const text = (await file.text()).replace(/^\uFEFF/, "");
  // This format has a single flat object of strings and nonnegative integers.
  let members = 0;
  const obj = JSON.parse(text, (k, v) => {
    if (k) members++;
    return v;
  });
  if (members !== countJsonMembers(text, true) || /[:]\s*[-+\d.eE]+[.eE]/.test(text))
    throw new Error("duplicate or invalid number");
  return signal.parse(obj);
}
export async function stopBatch(files: File[]) {
  if (!files.length || files.length > 50) throw new Error("size");
  const contents = await Promise.all(files.map(readStopNote));
  // Removing optional timing before comparison means two observations can
  // collide. These are distinct patterns, never counts of people or devices.
  const unique = new Map(contents.map((x) => [JSON.stringify({ ...x, elapsedSeconds: undefined }), x]));
  return {
    files: contents.length,
    unique: unique.size,
    pressure: [...unique.values()].filter((x) => x.cause === "pressure").length,
  };
}

export const interruptionSchema = z.strictObject({ cause: issue, retries: z.number().int().min(0).max(8) });
export type Interruption = z.infer<typeof interruptionSchema>;
export function reviewKey(report: Receipt) {
  return "studio.stopped-checklist.v1." + report.runId + "." + report.recipeSha256;
}
export const checks = ["files", "environment", "deferred"] as const;
export type Check = (typeof checks)[number];
export function restoreChecklist(report: Receipt, storage: Pick<Storage, "getItem">): Check[] {
  const saved = storage.getItem(reviewKey(report));
  if (!saved) return [];
  return Array.from(new Set(z.array(z.enum(checks)).max(3).parse(JSON.parse(saved))));
}

export function directRetry(origin: Receipt, next: Receipt) {
  if (
    !origin.stopped ||
    origin.artifact?.status === "changed" ||
    next.artifact?.status === "changed" ||
    origin.runId === next.runId ||
    origin.repeat?.originRunId === next.runId ||
    !next.repeat?.restart ||
    next.repeat.originRunId !== origin.runId ||
    origin.recipeSha256 !== next.recipeSha256 ||
    origin.modelHash !== next.modelHash ||
    origin.recipe.tasksSha256 !== next.recipe.tasksSha256
  )
    return false;
  if (origin.artifact?.status === "catalog-match" && next.artifact?.status === "catalog-match") {
    return (
      origin.artifact.digest === next.artifact.digest &&
      origin.artifact.version === next.artifact.version &&
      origin.artifact.quantization === next.artifact.quantization
    );
  }
  return true;
}
export async function retryGroup(files: File[]) {
  if (!files.length || files.length > 9) throw Error("size");
  const receipts = await Promise.all(files.map(parseDeviceReceipt));
  const runs = new Map<string, Receipt>();
  for (const r of receipts) {
    const seen = runs.get(r.runId);
    if (seen && JSON.stringify(seen) !== JSON.stringify(r)) throw Error("conflict");
    runs.set(r.runId, r);
  }
  const all = [...runs.values()];
  const artifacts = new Set(
    all.flatMap(({ artifact }) =>
      artifact?.status === "catalog-match"
        ? [JSON.stringify([artifact.digest, artifact.version, artifact.quantization])]
        : [],
    ),
  );
  if (artifacts.size > 1) throw Error("conflict");
  const bases = all.filter((r) => r.stopped && all.every((s) => s === r || directRetry(r, s)));
  if (bases.length !== 1) throw Error("unrelated");
  return { cause: stopNote(bases[0]).cause, retries: all.length - 1 } satisfies Interruption;
}

// These are public test indices only. Never turn a transport failure into an
// incorrect answer, or a successful replay into an automatic regression.
export function deferredChecks(origin: Receipt, details: DeviceRow[][], retry: Receipt, later: DeviceRow[][]) {
  if (
    !directRetry(origin, retry) ||
    retry.stopped ||
    origin.artifact?.status !== "catalog-match" ||
    retry.artifact?.status !== "catalog-match" ||
    !origin.stages.length ||
    details.length !== origin.stages.length ||
    later.length !== retry.stages.length
  )
    throw Error("unverified");
  const positions = origin.stages.flatMap((stage, i) => {
    const index = retry.stages.findIndex(
      (s) =>
        s.mode === stage.mode &&
        s.window === stage.window &&
        s.level === stage.level &&
        s.rate === stage.rate &&
        !s.incomplete,
    );
    const byId = new Map((later[index] ?? []).map((r) => [r.index, r]));
    return details[i].flatMap((row) => {
      if (row.dispatchedMs == null || row.status === "success") return [];
      const observed = byId.get(row.index);
      const state = observed?.status !== "success" ? "unverified" : observed.correct ? "ok" : "wrong";
      return [{ window: i + 1, task: row.index + 1, state }];
    });
  });
  return positions;
}
