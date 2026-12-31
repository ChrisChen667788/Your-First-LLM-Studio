import { z } from "zod";
import { publicWaitPlan } from "./capture-sample";
import { parseTiming, timingDigest, type Timing } from "./portable-client-clock";
import { readObject } from "./portable-service-parser";
import { validTrialName, validTrialQuant } from "./trial-profile";
import { contextLimit, outputLimit, keepAlive, maxLog, sampleLimit } from "./public-capture-contract";
import { captureTiming, readGenerateFrame, type PublicReceipt } from "./public-capture";
import type { StreamPreview } from "./portable-stream";

export const receiptPrefix = "studio.public-observation.";
const format = "studio.public-observation.v1";
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const point = z.number().int().min(0).max(86_400_000);
const resident = z.enum(["absent", "resident", "unknown"]);
const context = z.number().int().positive().max(1_000_000_000).nullable();
const shape = z
  .object({
    format: z.literal(format),
    origin: z.literal("click-ms"),
    recipe: z.literal("publicWait.v1"),
    session: digest.nullable(),
    response: digest,
    timing: digest,
    prompt: digest,
    template: digest.nullable(),
    model: z.string().refine(validTrialName),
    artifact: digest,
    quant: z.string().refine(validTrialQuant),
    bytes: z.number().int().positive().max(sampleLimit),
    engine: z.string().regex(/^\d{1,5}\.\d{1,5}\.\d{1,5}$/),
    context: z.number().int().positive().max(1_000_000_000),
    maxOutput: z.number().int().positive().max(65536),
    temperature: z.number().min(0).max(10),
    think: z.boolean(),
    json: z.boolean(),
    keepAlive: z.literal(keepAlive),
    before: resident,
    beforeAge: point.nullable(),
    beforeContext: context,
    after: z.enum(["absent", "resident", "changed", "unknown"]),
    afterAge: point.nullable(),
    afterContext: context,
    shared: z.boolean().nullable(),
    rendered: point.nullable(),
    graded: point.nullable(),
    ready: point.nullable(),
    status: z.enum(["pass", "fail"]),
  })
  .strict();
export type SavedObservation = z.infer<typeof shape>;

// The seal catches accidental edits. These files carry no operator credentials,
// signature or claim of independent execution.
export async function encodeObservation(input: SavedObservation) {
  const data = shape.parse(input);
  return JSON.stringify({ ...data, check: await timingDigest(JSON.stringify(data)) }, null, 2);
}
export async function parseObservation(raw: string) {
  if (raw.length > 8192) throw Error("size");
  const { check, ...candidate } = readObject(raw.replace(/^\uFEFF/, ""));
  const data = shape.parse(candidate);
  if (
    check !== (await timingDigest(JSON.stringify(data))) ||
    data.prompt !== (await timingDigest(publicWaitPlan().tasks[0].prompt))
  )
    throw Error("binding");
  if (
    (data.before !== "resident" && data.beforeContext !== null) ||
    (data.after !== "resident" && data.afterContext !== null)
  )
    throw Error("context");
  return data;
}

// Call after generic stream validation. Keep the result, never the original
// lines or reasoning. Non-native logs are still available for manual review.
export function generateOnly(raw: string, bytes: number, model?: string) {
  if (!model || bytes > maxLog) return false;
  try {
    for (const line of raw.split(/\r\n?|\n/)) if (line.trim()) readGenerateFrame(line, model);
    return true;
  } catch {
    return false;
  }
}

export function validLink(
  r: SavedObservation,
  log: StreamPreview,
  clockHash: string,
  t: Timing,
  pass: boolean | null,
  native: boolean,
) {
  if (
    !native ||
    log.protocol !== "ollama" ||
    log.result.status !== "complete" ||
    r.model !== log.result.model ||
    r.response !== log.logDigest ||
    t.digest !== r.response ||
    clockHash !== r.timing ||
    t.frameCount !== log.frames ||
    !captureTiming(t) ||
    pass === null ||
    pass !== (r.status === "pass")
  )
    return false;
  if (r.rendered !== null && (t.visible === null || r.rendered < t.visible)) return false;
  if (r.graded !== null && r.graded < t.ended) return false;
  if (r.ready !== null && r.ready < (r.graded ?? t.ended)) return false;
  return true;
}

export async function saveObservation(r: PublicReceipt) {
  if ((r.status !== "pass" && r.status !== "fail") || !r.timing || !r.run || !r.run.complete)
    throw Error("incomplete");
  const raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(r.bytes);
  const clock = await parseTiming(raw, r.timing);
  const hash = clock.digest;
  if (
    hash !== r.run.digest ||
    !generateOnly(raw, r.bytes.byteLength, r.model.label) ||
    !captureTiming(clock) ||
    clock.request !== r.run.request ||
    clock.clock !== r.run.clock ||
    clock.sent !== r.times.sent ||
    clock.firstByte !== r.times.firstByte ||
    clock.visible !== r.run.visible ||
    clock.ended !== r.times.end
  )
    throw Error("log");
  const after = r.post;
  return encodeObservation({
    format,
    origin: "click-ms",
    recipe: "publicWait.v1",
    session: r.session ?? null,
    response: hash,
    timing: await timingDigest(r.timing),
    prompt: await timingDigest(publicWaitPlan().tasks[0].prompt),
    template: r.template ?? null,
    model: r.model.label,
    artifact: r.model.digest,
    quant: r.model.quantization,
    bytes: r.model.bytes,
    engine: r.model.version,
    context: contextLimit,
    maxOutput: outputLimit,
    temperature: 0,
    think: false,
    json: true,
    keepAlive,
    before: r.resident ?? "unknown",
    beforeAge: r.beforeAge ?? null,
    beforeContext: r.beforeContext ?? null,
    after: after?.state ?? "unknown",
    afterAge: after?.age ?? null,
    afterContext: after?.context ?? null,
    shared: after?.shared ?? null,
    rendered: r.times.render ?? null,
    graded: r.times.graded ?? null,
    ready: r.times.ready ?? null,
    status: r.status,
  });
}
