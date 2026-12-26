import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { readPreviewIdentity } from "@/features/desktop/preview-identity";
import type { AgentBenchmarkSample, BenchmarkRuntimeEvidence } from "@/lib/agent/types";
import { environmentSchema, type Environment } from "./public-environment";
import { prepareRecoveryFiles, describeRecoveryTargets } from "./upgrade-recovery";
import { getEvaluationTarget, resolveEvaluationTarget } from "./evaluation-targets";
import { buildUpgradePairs } from "./upgrade-report";
import { reportInput, type UpgradeDetail } from "./upgrade-session";

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export function buildDigest() {
  const preview = readPreviewIdentity();
  if (preview) return hash(preview.buildId);
  try {
    const id = readFileSync(resolve(process.cwd(), ".next-build", "BUILD_ID"), "utf8").trim();
    return id ? hash(id) : null;
  } catch {
    return null;
  }
}
export function endpointKind(origin?: string) {
  if (!origin) return null;
  try {
    return /^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(origin).hostname)
      ? ("loopback" as const)
      : ("network" as const);
  } catch {
    return null;
  }
}
function engine(provider: string) {
  return (
    (["MLX", "Ollama", "LM Studio", "llama.cpp", "vLLM", "OpenAI-compatible"] as const).find((e) =>
      provider.split(" · ")[0].toLowerCase().includes(e.toLowerCase()),
    ) ?? null
  );
}
function quantization(value?: string | null) {
  const clean = value?.toLowerCase().replace(/^(\d+)\s*-?\s*bits?$/, "$1-bit");
  return clean && /^(?:[1-9][0-9]?-bit|[ibf]?fp(?:8|16|32)|q[2-8](?:_[0-9kms]){0,3})$/.test(clean)
    ? clean
    : null;
}
function fingerprint(s?: string | null) {
  return s ? hash(s) : null;
}
type Descriptor = NonNullable<UpgradeDetail["session"]["recovery"]>["targets"][number];
function describe(
  identity: { provider: string; quantization?: string; adapterId?: string },
  location: ReturnType<typeof endpointKind>,
  target: Descriptor | undefined,
  samples: AgentBenchmarkSample[],
  planned: boolean,
  expected: number,
) {
  function stable<K extends keyof BenchmarkRuntimeEvidence>(key: K) {
    const value = samples[0]?.runtimeEvidence?.[key];
    return value != null && samples.every((s) => s.runtimeEvidence?.[key] === value) ? value : null;
  }
  // Never serialize labels, locations, request headers, paths or arbitrary strings returned by a backend.
  return {
    backend: engine(identity.provider),
    location,
    files: fingerprint(target?.files),
    adapter: target?.adapter ? hash(target.adapter) : !identity.adapterId && target?.files ? "none" : null,
    actualAdapter:
      samples.length &&
      samples.every(
        (s) => s.runtimeEvidence?.actualAdapterId === null && s.runtimeEvidence?.actualAdapterDigest === null,
      )
        ? "none"
        : fingerprint(stable("actualAdapterDigest")),
    runtime: fingerprint(target?.runtime),
    templateFiles: fingerprint(target?.template),
    quantization: quantization(identity.quantization),
    actualTemplate: fingerprint(stable("templateSha256")),
    actualRuntime: fingerprint(stable("runtimeFingerprint")),
    actualQuantization: quantization(stable("actualQuantization")),
    actualContext: stable("effectiveContextWindow"),
    actualLimit: stable("actualOutputBudget"),
    actualMode: stable("effectiveThinkingMode"),
    cache: null,
    sampling: null,
    evidence: planned
      ? "planned"
      : !samples.length
        ? "no-answers"
        : samples.length === expected
          ? "observed"
          : "incomplete",
  };
}
export function frozenEnvironment(detail: UpgradeDetail, selection: string): Environment {
  const { session: s, evaluation } = detail;
  const { plan, settings } = s,
    budget = plan.input.budget;
  const measured = s.jobs.evaluation;
  const pairs =
    measured && evaluation && evaluation.runId === measured.runId && s.plan.manifestDigest
      ? buildUpgradePairs(reportInput(s, evaluation)).filter((row) => row.choiceRule && !row.regressionId)
      : [];
  const expected =
    s.plan.selected.filter((row) => row.choiceRule && !row.regressionId).length * s.plan.rounds;
  return environmentSchema.parse({
    format: "first-llm-studio/public-environment/1",
    selection,
    build: s.buildDigest ?? null,
    context: settings.contextWindow,
    limit: settings.maxTokens,
    mode: settings.thinkingMode,
    rounds: plan.rounds,
    budgetUnit: budget.kind,
    secondsPerCall: budget.kind === "minutes" ? budget.secondsPerCall : null,
    budget: budget.kind === "calls" ? budget.calls : budget.minutes,
    sides: [plan.baselineId, plan.candidateId].map((id, i) => {
      const samples = pairs.flatMap((pair) => {
        const sample = i ? pair.candidate : pair.baseline;
        const verified = i ? pair.candidateVerified : pair.baselineVerified;
        return verified && sample?.dispatched === true && !sample.resumedFromCheckpoint ? [sample] : [];
      });
      return describe(
        s.identities[i],
        s.endpointKinds?.[i] ?? null,
        s.recovery?.targets.find((t) => t.targetId === id),
        samples,
        !measured,
        expected,
      );
    }),
  });
}

const request = z
  .object({
    targets: z.array(z.string().min(1).max(1024)).length(2),
    settings: z
      .object({
        contextWindow: z.number().int().positive(),
        maxTokens: z.number().int().positive(),
        thinkingMode: z.enum(["standard", "thinking"]),
        changeKind: z.enum(["model", "quantization", "lora"]),
      })
      .strict(),
    rounds: z.number().int().positive(),
    secondsPerCall: z.number().positive().nullable(),
    budgetUnit: z.enum(["calls", "minutes"]),
    budget: z.number().positive(),
  })
  .strict();

export async function localEnvironment(raw: unknown, selection: string) {
  const { targets, settings, rounds, budgetUnit, budget, secondsPerCall } = request.parse(raw);
  if (targets[0] === targets[1]) throw Error("Select two different targets");
  const resolved = targets.map((id) => {
    const entry = getEvaluationTarget(id);
    if (!entry || entry.execution !== "local") throw Error("Missing local target");
    return resolveEvaluationTarget(entry, settings.thinkingMode);
  });
  await prepareRecoveryFiles(resolved);
  const descriptors = describeRecoveryTargets(resolved);
  return environmentSchema.parse({
    format: "first-llm-studio/public-environment/1",
    selection,
    build: buildDigest(),
    context: settings.contextWindow,
    limit: settings.maxTokens,
    mode: settings.thinkingMode,
    rounds,
    budgetUnit,
    budget,
    secondsPerCall,
    sides: resolved.map((t, i) =>
      describe(
        { provider: t.providerLabel, quantization: t.quantizationLabel, adapterId: t.adapterId },
        endpointKind(t.resolvedBaseUrl),
        descriptors[i],
        [],
        true,
        0,
      ),
    ),
  });
}
