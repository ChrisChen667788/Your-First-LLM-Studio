import { z } from "zod";
import { callStates, grades } from "./upgrade-accounting";
import { normalizePersonalJsonRule } from "@/lib/agent/benchmark-personal-json";
import { parseUpgradePolicy } from "./upgrade-report";

export const portableLimit = 16 * 1024 * 1024;
export const packageKinds = ["summary", "receipt", "private"] as const;
export const devices = ["unknown", "apple-silicon", "discrete-gpu", "cpu", "other"] as const;
export type PackageKind = (typeof packageKinds)[number];
const id = z.string().min(1).max(8192);
const text = z.string().max(2 * 1024 * 1024);
const uint = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const metric = z.number().nonnegative();
const context = uint.positive();
const thinking = z.enum(["standard", "thinking"]);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const verdict = z.enum(["retain", "replace", "both-fail", "insufficient"]);
const bounded = <T extends z.ZodType>(schema: T, max = 256) => z.array(schema).max(max);
const optionalString = z
  .string()
  .max(8192)
  .nullish()
  .transform((v) => v ?? undefined);
const caseFields = { caseId: id, prompt: text, sourceGroupId: id, scenario: id };
const reportCase = z.object({
  ...caseFields,
  stratum: id,
  critical: z.boolean(),
  holdout: z.boolean(),
  regressionId: optionalString,
  contextProbe: z.literal("verbatim-v1").optional(),
});
const snapshot = z.object({
  ...caseFields,
  itemId: id,
  source: id,
  contextProbe: z.literal("verbatim-v1").optional(),
  jsonRule: z
    .unknown()
    .optional()
    .transform((v) => (v === undefined ? undefined : normalizePersonalJsonRule(v))),
});
const identity = z.object({
  variantKey: id,
  requestedModel: id,
  provider: id,
  repository: optionalString,
  quantization: optionalString,
  artifactRevision: optionalString,
  adapterDigest: optionalString,
  adapterId: optionalString,
  requestedContextWindow: context,
  requestedThinkingMode: thinking,
  actualModel: id.nullable(),
  actualQuantization: optionalString.transform((v) => v ?? null),
  actualArtifactRevision: optionalString.transform((v) => v ?? null),
  effectiveContextWindow: context.nullable(),
  effectiveThinkingMode: thinking.nullable(),
});
const evidence = z.object({
  runtimeFingerprint: optionalString,
  actualModel: optionalString,
  actualArtifactRevision: optionalString,
  actualQuantization: optionalString,
  actualAdapterDigest: z.string().nullable().optional(),
  actualAdapterId: z.string().nullable().optional(),
  effectiveThinkingMode: thinking.optional(),
  effectiveContextWindow: context.optional(),
  inputTokens: uint.optional(),
  inputTruncated: z.boolean().optional(),
  submittedInputTokens: uint.optional(),
  totalParameters: uint.optional(),
  activeParameters: uint.optional(),
  mlxPeakBytes: uint.optional(),
  weightFileBytes: uint.optional(),
  nativeDecodeTokensPerSecond: metric.optional(),
});
const sample = z.object({
  itemId: id,
  run: context,
  ok: z.boolean(),
  skipped: z.boolean().optional(),
  resumedFromCheckpoint: z.boolean().optional(),
  dispatched: z.boolean().optional(),
  latencyMs: metric,
  firstTokenLatencyMs: metric.nullable(),
  completionTokens: uint,
  totalTokens: uint,
  tokenThroughputTps: metric.nullable(),
  outputBudgetTokens: uint.optional(),
  outputText: text.optional(),
  outputTruncated: z.boolean().optional(),
  warning: text.optional(),
  finishReason: optionalString,
  legacyIdentityUnverified: z.boolean().optional(),
  runtimeEvidence: evidence.optional(),
});
const percentiles = z.object({ p50: metric, p95: metric, p99: metric });
const group = z.object({
  targetId: id,
  targetLabel: id,
  resolvedModel: id,
  contextWindow: context,
  runs: uint,
  okRuns: uint,
  avgFirstTokenLatencyMs: metric,
  avgLatencyMs: metric,
  avgTokenThroughputTps: metric,
  firstTokenLatencyPercentiles: percentiles,
  totalLatencyPercentiles: percentiles,
  tokenThroughputPercentiles: percentiles,
  modelIdentity: identity.optional(),
  samples: bounded(sample, 2560),
});
export const privateDataSchema = z.object({
  label: id,
  scope: z.object({ projectId: id.max(256), lineageId: id.max(256) }).optional(),
  seed: id,
  maxTokens: context,
  contextWindow: context,
  thinkingMode: thinking,
  policy: z.unknown().transform(parseUpgradePolicy),
  votes: bounded(
    z.object({
      pairId: id,
      choice: z.enum(["baseline", "candidate", "tie", "both-bad", "skip"]),
      reason: z.string().max(1000),
    }),
    2560,
  ),
  frozenVerdicts: bounded(z.object({ scenario: id, verdict, reason: text, decidingIds: bounded(id, 2560) })),
  input: z.object({
    baselineId: id,
    candidateId: id,
    baselineVariantKey: id,
    candidateVariantKey: id,
    runs: context.max(10),
    changeKind: z.enum(["model", "quantization", "lora"]).optional(),
    mode: z.enum(["quick", "stratified"]).optional(),
    requiredStrata: bounded(z.object({ scenario: id, stratum: id })).optional(),
    loraTemplates: z.object({
      baseline: z.string().regex(/^[a-f0-9]{64}$/i).nullable(),
      candidate: z.string().regex(/^[a-f0-9]{64}$/i).nullable(),
    }).optional(),
    actualAdapters: z.object({ baseline: z.string().nullable(), candidate: z.string().nullable() }).optional(),
    cases: bounded(reportCase).min(1),
    log: z.object({
      kind: z.literal("benchmark"),
      id,
      generatedAt: id,
      prompt: text,
      runs: context.max(10),
      contextWindow: context,
      ok: z.boolean(),
      personalCaseSnapshot: bounded(snapshot).min(1),
      results: bounded(group, 2),
    }),
  }),
});
export type PrivateData = z.infer<typeof privateDataSchema>;
const count = uint.max(5120);
const sideAccounting = z.strictObject({
  planned: count, attempted: count, completed: count, reused: count,
  failed: count, skipped: count, missing: count, unknown: count,
  timeouts: count, oom: count, cancelled: count,
  rulePlanned: count, scored: count, strictPassed: count,
  successfulRequestMs: metric.nullable(), failedRequestMs: metric.nullable(), attemptedRequestMs: metric.nullable(),
}).refine(a => {
  const known = !a.unknown && !a.missing && a.attempted > 0 &&
    (!a.completed || a.successfulRequestMs !== null) && (!a.failed || a.failedRequestMs !== null);
  return a.attempted === a.completed + a.failed &&
    a.planned === a.attempted + a.reused + a.skipped + a.missing + a.unknown &&
    a.timeouts + a.oom + a.cancelled <= a.failed &&
    a.strictPassed <= a.scored && a.scored <= Math.min(a.completed + a.reused, a.rulePlanned) &&
    a.rulePlanned <= a.planned && (a.completed > 0 || a.successfulRequestMs === null) &&
    (a.failed > 0 || a.failedRequestMs === null) &&
    a.attemptedRequestMs === (known ? (a.successfulRequestMs ?? 0) + (a.failedRequestMs ?? 0) : null);
}, "摘要中的请求计数或等待时间不一致。");
export const summarySchema = z.strictObject({
  scenarios: bounded(
    z.strictObject({
      number: context.max(256),
      verdict,
      pairs: count,
      scored: count,
      sources: count,
      reviewed: count,
      missing: count,
      improved: count,
      tied: count,
      regressed: count,
      bothFailed: count,
      rawBothFailed: count,
      accounting: z.strictObject({ baseline: sideAccounting, candidate: sideAccounting }).optional(),
    }),
  ),
});
const sampleState = z.enum(["missing", "skipped", "oom", "failed", "truncated", "wrong", "pass", "unscored"]);
export const receiptSchema = z.strictObject({
  deviceClass: z.enum(devices),
  configs: z.tuple([digest, digest]),
  rounds: context.max(10),
  rows: bounded(
    z.strictObject({
      task: digest,
      taskVersion: z.literal(1).optional(),
      scorerVersion: z
        .string()
        .regex(/^\d{1,3}(?:\.\d{1,3}){0,2}$/)
        .nullable()
        .optional(),
      rule: digest.nullable(),
      ruleVersion: z.literal(1).nullable(),
      round: context.max(10),
      side: z.enum(["baseline", "candidate"]),
      state: sampleState,
      execution: z.enum(callStates).optional(),
      grade: z.enum(grades).optional(),
      errors: bounded(z.enum(["parse", "keys", "value", "amount", "type"]), 5),
      artifact: digest.nullable(),
      quantization: z.enum(["Q4_K_M", "Q5_K_M", "Q4_0", "Q8_0", "4BIT", "8BIT", "OTHER"]).nullable(),
      context: context.nullable(),
      thinking: thinking.nullable(),
      inputTokens: uint.nullable(),
      submittedInputTokens: uint.nullable(),
      inputTruncated: z.boolean().nullable(),
      outputLimit: uint.nullable(),
      adapter: digest.nullable(),
      elapsedMs: metric.nullable(),
      totalParameters: uint.nullable(),
      activeParameters: uint.nullable(),
    }),
    5120,
  ),
});
export type ReceiptData = z.infer<typeof receiptSchema>;
export const envelopeSchema = z.strictObject({
  format: z.literal("local-llm-lab/upgrade"),
  version: z.literal(1),
  kind: z.enum(packageKinds),
  sha256: digest,
  data: z.unknown(),
});
