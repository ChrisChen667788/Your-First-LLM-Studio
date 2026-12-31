import { z } from "zod";
import { readObject } from "./portable-service-parser";
import { content, readTurnFiles, type TurnFile } from "./handover-files";
import { hash, ReceiptError } from "./lineage-receipt";
import { timingDigest } from "./portable-client-clock";
import type { Loaded } from "./recheck-review";

export const roles = ["receipt", "query", "trace"] as const;
export type Role = (typeof roles)[number];
export type Attachments = Partial<Record<Role, TurnFile>>;
export type Choice = { index: number; files: Attachments; pointer?: string; missing?: Role[] };
const prefs = z.strictObject({
  format: z.literal("studio.execution-check.v1"),
  operation: z.enum(["unknown", "read", "write"]),
  audit: z.boolean(),
  trace: z.boolean(),
});
export type Preferences = z.infer<typeof prefs>;
export const defaults: Preferences = {
  format: "studio.execution-check.v1",
  operation: "unknown",
  audit: true,
  trace: false,
};
export function loadPreferences(raw: string) {
  return prefs.parse(readObject(raw));
}
const plan = z.strictObject({
  format: z.literal("studio.execution-files.v1"),
  source: hash,
  request: hash.nullable(),
  index: z.number().int().nonnegative(),
  receipt: hash.nullable(),
  query: hash.nullable(),
  trace: hash.nullable(),
});
export async function localMap(source: Loaded, c: Choice) {
  const file = plan.parse({
    format: "studio.execution-files.v1",
    source: source.digest,
    request: source.requestDigest ?? null,
    index: c.index,
    receipt: c.files.receipt?.digest ?? null,
    query: c.files.query?.digest ?? null,
    trace: c.files.trace?.digest ?? null,
  });
  return JSON.stringify({ ...file, check: await timingDigest(JSON.stringify(file)) }, null, 2);
}
export async function restoreMap(source: Loaded, files: TurnFile[]): Promise<Choice> {
  const docs = files.flatMap((f) => {
    try {
      const obj = readObject(content(f));
      return obj.format === "studio.execution-files.v1" ? [obj] : [];
    } catch {
      return [];
    }
  });
  if (docs.length !== 1) throw new ReceiptError("restore");
  const { check, ...data } = docs[0],
    file = plan.parse(data);
  const refs = roles.map((k) => file[k]).filter(Boolean);
  if (
    !refs.length ||
    refs.length !== new Set(refs).size ||
    file.source !== source.digest ||
    file.request !== (source.requestDigest ?? null) ||
    !source.trace.calls[file.index] ||
    check !== (await timingDigest(JSON.stringify(file)))
  )
    throw new ReceiptError("restore");
  const result: Attachments = {},
    missing: Role[] = [];
  for (const k of roles) {
    if (!file[k]) continue;
    const f = files.find((v) => v.digest === file[k]);
    if (f) result[k] = f;
    else missing.push(k);
  }
  if (missing.length === refs.length) throw new ReceiptError("restore");
  return { index: file.index, files: result, missing };
}
export async function pickFiles(files: File[], current: () => boolean) {
  if (!files.length || files.length > 4 || files.some((f) => f.size > 131072)) throw new ReceiptError("limit");
  return readTurnFiles(files, current);
}
