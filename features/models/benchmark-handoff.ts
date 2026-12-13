import { randomUUID } from "crypto";
import os from "os";
import path from "path";
import { getEvaluationTarget } from "@/features/benchmark/evaluation-targets";
import { readModelCompatibilityEvidence } from "@/features/models/compatibility-manifest";
import { prependDurableReceipt, readDurableReceipts } from "@/features/persistence/durable-receipt-store";
import { getBenchmarkMilestoneSuite } from "@/lib/agent/benchmark-datasets";
import { getManagedBenchmarkPromptSet } from "@/lib/agent/benchmark-prompt-set-store";

export const MODEL_BENCHMARK_HANDOFF_SCHEMA_VERSION = "models.benchmark-handoff.v1" as const;
type Handoff = { modelId: string; targetId: string; promptSetId?: string; runs?: number; contextWindow?: number };
type Receipt = {
  id: string; generatedAt: string; status: "ready" | "hold"; modelId: string; targetId: string;
  promptSetId: string; compatibilityReceiptId?: string; blockers: string[];
  benchmarkRequest: {
    targetIds: string[]; benchmarkMode: "suite" | "prompt"; promptSetId?: string; suiteId?: string; runs: number; contextWindow: number;
  };
};
const DATA_DIR = process.env.LOCAL_AGENT_DATA_DIR || path.join(os.homedir(), "Library", "Application Support", "local-agent-lab", "observability");
const STORE_FILE = path.join(DATA_DIR, "model-benchmark-handoffs.json");

export function createModelBenchmarkHandoff(input: Handoff) {
  const compatibility = readModelCompatibilityEvidence().receipts.find((entry) => entry.modelId === input.modelId && entry.status === "pass");
  const blockers = compatibility ? [] : ["A passing compatibility manifest is required before benchmark handoff."];
  const promptSetId = input.promptSetId?.trim() || "milestone-formal";
  const suite = getBenchmarkMilestoneSuite(promptSetId);
  if (!suite && !getManagedBenchmarkPromptSet(promptSetId)) blockers.push(`Unknown prompt set: ${promptSetId}`);
  if (!getEvaluationTarget(input.targetId)) blockers.push(`Unknown benchmark target: ${input.targetId}`);
  const receipt: Receipt = {
    id: `model-benchmark-${randomUUID()}`, generatedAt: new Date().toISOString(),
    status: blockers.length ? "hold" : "ready", modelId: input.modelId, targetId: input.targetId,
    promptSetId, compatibilityReceiptId: compatibility?.id, blockers,
    benchmarkRequest: {
      targetIds: [input.targetId], ...(suite ? { benchmarkMode: "suite", suiteId: suite.id } as const : { benchmarkMode: "prompt", promptSetId } as const),
      runs: Math.max(1, Math.min(input.runs || 1, 5)), contextWindow: Math.max(2048, Math.min(input.contextWindow || 4096, 131072)),
    },
  };
  prependDurableReceipt(STORE_FILE, MODEL_BENCHMARK_HANDOFF_SCHEMA_VERSION, receipt, 200);
  return receipt;
}

export function readModelBenchmarkHandoffEvidence() {
  const receipts = readDurableReceipts<Receipt>(STORE_FILE, MODEL_BENCHMARK_HANDOFF_SCHEMA_VERSION);
  return { ok: true as const, schemaVersion: MODEL_BENCHMARK_HANDOFF_SCHEMA_VERSION, generatedAt: new Date().toISOString(), receipts, latestReady: receipts.find((entry) => entry.status === "ready") || null, path: STORE_FILE };
}
