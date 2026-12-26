import { randomUUID } from "crypto";
import os from "os";
import path from "path";
import { readDurableJsonStore, updateDurableJsonStore } from "@/features/persistence/durable-json-store";
import {
  createProtectedToolResumeGraph,
  type WorkflowGraph,
  type WorkflowNode,
} from "@/features/workflows/graph-contract";
import { workflowNodeHasBreakpoint } from "@/features/workflows/breakpoint-store";
import {
  buildRecoveryOrigin, checkpointIssue, digestInput, recoveryErrors, sealCheckpoint, type RecoveryOrigin,
} from "./recovery-policy";
import { digestWorkflowGraph, resolveWorkflowGraph } from "@/features/workflows/graph-registry";

export const WORKFLOW_EXECUTION_SCHEMA_VERSION = "workflows.execution.v1" as const;

export type WorkflowExecutionEvent = {
  id: string;
  type: "start" | "node-succeeded" | "approval-granted" | "approval-rejected" | "failed" | "resume" | "continue";
  at: string;
  nodeId?: string;
  condition?: string;
  idempotencyKey?: string;
  output?: string;
  error?: string;
};

export type WorkflowExecutionState = {
  schemaVersion: typeof WORKFLOW_EXECUTION_SCHEMA_VERSION;
  id: string;
  graphId: string;
  graphVersion: number;
  graphDigest?: string;
  inputDigest?: string;
  checkpointDigest?: string;
  deployment?: { slug: string; revision: number };
  resumedFrom?: RecoveryOrigin;
  status: "idle" | "running" | "waiting-approval" | "paused-breakpoint" | "completed" | "failed" | "rejected";
  currentNodeId: string;
  completedNodeIds: string[];
  usedIdempotencyKeys: string[];
  events: WorkflowExecutionEvent[];
  input: string;
  output?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
};

type WorkflowExecutionStore = {
  schemaVersion: "workflows.execution-store.v1";
  executions: WorkflowExecutionState[];
};

const DATA_DIR =
  process.env.LOCAL_AGENT_DATA_DIR ||
  path.join(os.homedir(), "Library", "Application Support", "local-agent-lab", "observability");
const STORE_FILE = path.join(DATA_DIR, "workflow-executions.json");
const STORE_SCHEMA_VERSION = "workflows.execution-store.v1" as const;

function nodeById(graph: WorkflowGraph, nodeId: string) {
  const node = graph.nodes.find((candidate) => candidate.id === nodeId);
  if (!node) throw new Error(`Workflow node ${nodeId} was not found.`);
  return node;
}

function nextNode(graph: WorkflowGraph, current: string, condition?: string) {
  const candidates = graph.edges.filter((edge) => edge.from === current);
  const edge = candidates.find((candidate) => candidate.condition === condition) ||
    candidates.find((candidate) => !candidate.condition);
  if (!edge && candidates.length) throw new Error("No workflow branch matches the node result.");
  return edge ? nodeById(graph, edge.to) : null;
}

function statusForNode(node: WorkflowNode | null) {
  if (!node) return "completed" as const;
  return node.kind === "approval" ? "waiting-approval" as const : "running" as const;
}

export function createWorkflowExecution(input: string, graph = createProtectedToolResumeGraph()): WorkflowExecutionState {
  const firstNode = graph.nodes.find((node) => node.kind === "input") || graph.nodes[0];
  if (!firstNode) throw new Error("Workflow graph has no entry node.");
  const now = new Date().toISOString();
  return sealCheckpoint({
    schemaVersion: WORKFLOW_EXECUTION_SCHEMA_VERSION,
    id: `workflow-run-${randomUUID()}`,
    graphId: graph.id,
    graphVersion: graph.version,
    graphDigest: digestWorkflowGraph(graph),
    inputDigest: digestInput(input),
    status: "idle",
    currentNodeId: firstNode.id,
    completedNodeIds: [],
    usedIdempotencyKeys: [],
    events: [],
    input,
    createdAt: now,
    updatedAt: now,
  });
}

export function reduceWorkflowExecution(
  state: WorkflowExecutionState,
  event: WorkflowExecutionEvent,
  graph = createProtectedToolResumeGraph(),
): WorkflowExecutionState {
  const issue = checkpointIssue(state, graph);
  if (issue) throw new Error(issue);
  if (state.events.some((entry) => entry.id === event.id)) return state;
  if (event.nodeId && event.nodeId !== state.currentNodeId) throw new Error("Workflow event node does not match the current node.");
  const next = transition(state, { ...event, nodeId: state.currentNodeId }, graph);
  return sealCheckpoint(next);
}

function transition(state: WorkflowExecutionState, event: WorkflowExecutionEvent, graph: WorkflowGraph): WorkflowExecutionState {
  if (state.graphId !== graph.id || state.graphVersion !== graph.version) {
    throw new Error("Workflow execution graph version does not match the reducer graph.");
  }
  const current = nodeById(graph, state.currentNodeId);
  const base = { ...state, events: [...state.events, event], updatedAt: event.at };
  if (event.type === "start") {
    if (state.status !== "idle") throw new Error(`Cannot start a ${state.status} workflow.`);
    return { ...base, status: "running" };
  }
  if (event.type === "continue") {
    if (state.status !== "paused-breakpoint") throw new Error("Workflow is not paused at a breakpoint.");
    return { ...base, status: current.kind === "approval" ? "waiting-approval" : "running" };
  }
  if (event.type === "failed") {
    if (!["running", "paused-breakpoint"].includes(state.status)) throw new Error(`Cannot fail a ${state.status} workflow.`);
    return { ...base, status: "failed", error: event.error || "Workflow node failed." };
  }
  if (event.type === "resume") {
    throw new Error("Use checkpoint recovery to preserve the failed run.");
  }
  if (event.type === "approval-rejected") {
    if (state.status !== "waiting-approval" || current.kind !== "approval") throw new Error("Workflow is not waiting for approval.");
    return { ...base, status: "rejected", error: event.error || "Protected action was rejected." };
  }
  if (event.type === "approval-granted") {
    if (state.status !== "waiting-approval" || current.kind !== "approval") throw new Error("Workflow is not waiting for approval.");
    const target = nextNode(graph, current.id, event.condition || "approved");
    return {
      ...base,
      status: statusForNode(target),
      currentNodeId: target?.id || current.id,
      completedNodeIds: [...new Set([...state.completedNodeIds, current.id])],
    };
  }
  if (event.type === "node-succeeded") {
    if (state.status !== "running") throw new Error(`Cannot complete a node while workflow is ${state.status}.`);
    if (current.sideEffect === "write" || current.sideEffect === "external") {
      if (state.completedNodeIds.includes(current.id)) throw new Error(recoveryErrors.unknown);
      if (!event.idempotencyKey?.trim()) throw new Error(`Node ${current.id} requires an idempotency key.`);
      if (state.usedIdempotencyKeys.includes(event.idempotencyKey)) return state;
    }
    const target = nextNode(graph, current.id, event.condition);
    return {
      ...base,
      status: statusForNode(target),
      currentNodeId: target?.id || current.id,
      completedNodeIds: [...new Set([...state.completedNodeIds, current.id])],
      usedIdempotencyKeys: event.idempotencyKey
        ? [...new Set([...state.usedIdempotencyKeys, event.idempotencyKey])]
        : state.usedIdempotencyKeys,
      output: target ? state.output : event.output || state.output,
    };
  }
  throw new Error("Unsupported workflow event.");
}

function isExecutionStore(value: unknown): value is WorkflowExecutionStore {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<WorkflowExecutionStore>;
  return candidate.schemaVersion === STORE_SCHEMA_VERSION && Array.isArray(candidate.executions);
}

const storeOptions = {
  filePath: STORE_FILE,
  initial: (): WorkflowExecutionStore => ({ schemaVersion: STORE_SCHEMA_VERSION, executions: [] }),
  validate: isExecutionStore,
};

function readStore() {
  return readDurableJsonStore(storeOptions);
}

export function readWorkflowExecutions() {
  const store = readStore();
  return {
    schemaVersion: STORE_SCHEMA_VERSION,
    executions: store.executions.slice(0, 100),
    path: STORE_FILE,
  };
}

export function createPersistedWorkflowExecution(
  input: string, graph = createProtectedToolResumeGraph(), deployment?: WorkflowExecutionState["deployment"],
) {
  const execution = sealCheckpoint({ ...createWorkflowExecution(input, graph), deployment });
  updateDurableJsonStore(storeOptions, (store) => ({ ...store, executions: [execution, ...store.executions].slice(0, 100) }));
  return execution;
}

export function restorePersistedWorkflowCheckpoint(input: {
  sourceExecutionId: string;
  inputOverride?: string;
  expectedCheckpoint?: string;
}) {
  const store = updateDurableJsonStore(storeOptions, (current) => {
    const source = current.executions.find((entry) => entry.id === input.sourceExecutionId);
    if (!source) throw new Error("Source workflow execution was not found.");
    if (input.inputOverride !== undefined && input.inputOverride !== source.input) throw new Error(recoveryErrors.input);
    if (input.expectedCheckpoint !== undefined && input.expectedCheckpoint !== source.checkpointDigest) {
      throw new Error(recoveryErrors.invalid);
    }
    const graph = resolveWorkflowGraph(source.graphId, source.graphVersion);
    if (!graph) throw new Error(recoveryErrors.revision);
    const origin = buildRecoveryOrigin(source, graph);
    const existing = current.executions.find((entry) => entry.resumedFrom?.executionId === source.id);
    if (existing) throw new Error(recoveryErrors.forked);
    const restored = sealCheckpoint({
      ...createWorkflowExecution(source.input, graph),
      currentNodeId: origin.nodeId,
      completedNodeIds: source.completedNodeIds.filter((id) => id !== origin.nodeId),
      deployment: source.deployment,
      resumedFrom: origin,
    });
    return { ...current, executions: [restored, source, ...current.executions.filter((run) => run.id !== source.id)].slice(0, 100) };
  });
  return store.executions[0];
}

export function dispatchPersistedWorkflowEvent(
  executionId: string,
  event: Omit<WorkflowExecutionEvent, "id" | "at"> & { id?: string; at?: string },
  pauseRecovery?: { sourceExecutionId: string; replayCheckpoint: string },
  workerGuard?: { checkpoint: string; assertLease: () => void },
) {
  const store = updateDurableJsonStore(storeOptions, (currentStore) => {
    const current = currentStore.executions.find((execution) => execution.id === executionId);
    if (!current) throw new Error("Workflow execution was not found.");
    // Check after acquiring the execution-store lock. While a model was
    // running another worker may have resumed or an operator stopped the run.
    if (workerGuard) {
      if (current.checkpointDigest !== workerGuard.checkpoint) throw new Error(recoveryErrors.invalid);
      workerGuard.assertLease();
    }
    const graph = resolveWorkflowGraph(current.graphId, current.graphVersion);
    if (!graph) throw new Error("Workflow execution graph is no longer available.");
    // Recheck both sides under the execution-store lock. A debugger pause must
    // never install a graph-wide breakpoint or advance an unrelated execution.
    if (pauseRecovery) {
      const source = currentStore.executions.find((entry) => entry.id === pauseRecovery.sourceExecutionId);
      const origin = current.resumedFrom;
      if (event.type !== "start" || current.status !== "idle" || !origin || !source ||
          source.id !== origin.executionId || source.id === current.id ||
          source.checkpointDigest !== origin.checkpointDigest || current.checkpointDigest !== pauseRecovery.replayCheckpoint ||
          current.currentNodeId !== source.currentNodeId || origin.nodeId !== current.currentNodeId ||
          source.input !== current.input || checkpointIssue(source, graph)) throw new Error(recoveryErrors.invalid);
    }
    let next = reduceWorkflowExecution(current, {
      ...event,
      id: event.id || randomUUID(),
      at: event.at || new Date().toISOString(),
    }, graph);
    const moved = next.currentNodeId !== current.currentNodeId || event.type === "start";
    if (
      moved &&
      next.status !== "completed" &&
      next.status !== "failed" &&
      next.status !== "rejected" &&
      (pauseRecovery || workflowNodeHasBreakpoint(next.graphId, next.graphVersion, next.currentNodeId))
    ) {
      next = { ...next, status: "paused-breakpoint", updatedAt: new Date().toISOString() };
    }
    next = sealCheckpoint(next);
    return { ...currentStore, executions: currentStore.executions.map((execution) => execution.id === executionId ? next : execution) };
  });
  const persisted = store.executions.find((execution) => execution.id === executionId);
  if (!persisted) throw new Error("Workflow execution event was not persisted.");
  return persisted;
}


/** History is visible from the studio. Raw prompts, outputs, errors and operation keys stay in the store. */
export function summarizeWorkflowExecution(state: WorkflowExecutionState) {
  return {
    id: state.id, graphId: state.graphId, graphVersion: state.graphVersion, graphDigest: state.graphDigest,
    deployment: state.deployment, resumedFrom: state.resumedFrom?.executionId,
    currentNodeId: state.currentNodeId, completedNodeIds: state.completedNodeIds, status: state.status,
    updatedAt: state.updatedAt, events: state.events.map(({ type, at, nodeId }) => ({ type, at, nodeId })),
  };
}

export function readWorkflowExecutionSummaries() {
  const { schemaVersion, executions } = readWorkflowExecutions();
  return { schemaVersion, executions: executions.map(summarizeWorkflowExecution) };
}
