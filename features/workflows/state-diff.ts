import { randomUUID } from "crypto";
import os from "os";
import path from "path";
import { readDurableJsonStore, updateDurableJsonStore } from "@/features/persistence/durable-json-store";
import { dispatchPersistedWorkflowEvent, readWorkflowExecutions } from "@/features/workflows/execution-reducer";
import { resolveWorkflowGraph } from "./graph-registry";
import { checkpointIssue, recoveryIssue } from "./recovery-policy";

export const WORKFLOW_STATE_DIFF_SCHEMA_VERSION = "workflows.state-diff.v1" as const;
type Receipt = { id: string; generatedAt: string; status: "pass" | "failed"; sourceExecutionId: string; replayExecutionId: string; checks: Record<string, boolean>; diff: { sourceStatus: string; replayStatus: string; eventsAtFork: number; idempotencyKeysAtFork: number; replayEventsAfterBreakpoint: number; completedNodeDelta: number }; error?: string };
type Store = { schemaVersion: typeof WORKFLOW_STATE_DIFF_SCHEMA_VERSION; receipts: Receipt[] };
const DATA_DIR = process.env.LOCAL_AGENT_DATA_DIR || path.join(os.homedir(), "Library", "Application Support", "local-agent-lab", "observability"); const STORE_FILE = path.join(DATA_DIR, "workflow-state-diffs.json");
function isStore(value: unknown): value is Store { if (!value || typeof value !== "object") return false; const candidate = value as Partial<Store>; return candidate.schemaVersion === WORKFLOW_STATE_DIFF_SCHEMA_VERSION && Array.isArray(candidate.receipts); }
const storeOptions = { filePath: STORE_FILE, initial: (): Store => ({ schemaVersion: WORKFLOW_STATE_DIFF_SCHEMA_VERSION, receipts: [] }), validate: isStore };
function readReceipts() { return readDurableJsonStore(storeOptions).receipts; }
function persist(receipt: Receipt) { updateDurableJsonStore(storeOptions, (store) => ({ ...store, receipts: [receipt, ...store.receipts].slice(0, 200) })); }
export function rehearseWorkflowStateDiff(input: { sourceExecutionId: string; replayExecutionId: string }) {
  const store = readWorkflowExecutions();
  const source = store.executions.find((entry) => entry.id === input.sourceExecutionId);
  let replay = store.executions.find((entry) => entry.id === input.replayExecutionId);
  if (!source || !replay) throw new Error("Source and replay workflow executions are required.");
  const origin = replay.resumedFrom;
  const graph = resolveWorkflowGraph(source.graphId, source.graphVersion);
  const alreadyPaused = replay.status === "paused-breakpoint" && replay.events.length === 1 &&
    replay.events[0].type === "start" && replay.events[0].nodeId === replay.currentNodeId;
  const eventsAtFork = alreadyPaused ? 0 : replay.events.length;
  const idempotencyKeysAtFork = replay.usedIdempotencyKeys.length;
  const checks = {
    sameGraphVersion: source.graphId === replay.graphId && source.graphVersion === replay.graphVersion &&
      !!source.graphDigest && source.graphDigest === replay.graphDigest,
    linkedCheckpoint: source.id !== replay.id && origin?.executionId === source.id &&
      source.checkpointDigest === origin.checkpointDigest && source.currentNodeId === origin.nodeId &&
      origin.nodeId === replay.currentNodeId && !recoveryIssue(source, graph) && !checkpointIssue(replay, graph),
    inputPreserved: source.input === replay.input,
    noEventsCopied: eventsAtFork === 0,
    noIdempotencyKeysCopied: idempotencyKeysAtFork === 0,
    breakpointPausedReplay: alreadyPaused,
    sourceStatePreserved: true,
  };
  let error: string | undefined;
  const valid = checks.sameGraphVersion && checks.linkedCheckpoint && checks.inputPreserved &&
    checks.noEventsCopied && checks.noIdempotencyKeysCopied && (alreadyPaused || replay.status === "idle");
  if (!valid) {
    error = "Select a matching replay at its original checkpoint.";
  } else if (!alreadyPaused) {
    try {
      replay = dispatchPersistedWorkflowEvent(replay.id, { type: "start" },
        { sourceExecutionId: source.id, replayCheckpoint: replay.checkpointDigest! });
      checks.breakpointPausedReplay = replay.status === "paused-breakpoint";
      checks.sourceStatePreserved = readWorkflowExecutions().executions
        .find((entry) => entry.id === source.id)?.checkpointDigest === source.checkpointDigest;
    } catch (caught) {
      error = caught instanceof Error ? caught.message : "Workflow state diff failed.";
    }
  }
  const receipt: Receipt = {
    id: `workflow-diff-${randomUUID()}`, generatedAt: new Date().toISOString(),
    status: !error && Object.values(checks).every(Boolean) ? "pass" : "failed",
    sourceExecutionId: source.id, replayExecutionId: replay.id, checks,
    diff: {
      sourceStatus: source.status, replayStatus: replay.status, eventsAtFork, idempotencyKeysAtFork,
      replayEventsAfterBreakpoint: replay.events.length,
      completedNodeDelta: source.completedNodeIds.length - replay.completedNodeIds.length,
    },
    error,
  };
  if (receipt.status === "pass" && !alreadyPaused) persist(receipt);
  return receipt;
}
export function readWorkflowStateDiffEvidence() { const receipts = readReceipts(); return { ok: true as const, schemaVersion: WORKFLOW_STATE_DIFF_SCHEMA_VERSION, generatedAt: new Date().toISOString(), receipts, latestPassing: receipts.find((entry) => entry.status === "pass") || null, path: STORE_FILE }; }
