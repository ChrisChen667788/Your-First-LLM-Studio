import { createHash } from "node:crypto";
import type { WorkflowExecutionState } from "./execution-reducer";
import type { WorkflowGraph, WorkflowNode } from "./graph-contract";
import { digestWorkflowGraph } from "./graph-registry";

export type RecoveryOrigin = {
  executionId: string;
  nodeId: string;
  checkpointDigest: string;
  confirmedActions: { nodeId: string; eventId: string; executionId: string }[];
  // Prior outputs are context only, never dispatchable events or reusable keys.
  outputs: { nodeId: string; output: string }[];
};

export const recoveryErrors = {
  legacy: "Missing checkpoint. Review the original run before starting a new one.",
  revision: "Workflow revision changed. Review the original run before starting a new one.",
  input: "Input has changed. Start a separate run.",
  receipt: "Write receipt missing. Check the original ticket before proceeding.",
  unknown: "Write outcome unknown. Check the original ticket. Replay is blocked.",
  invalid: "Checkpoint mismatch. Review the original run.",
  manual: "This node requires manual review.",
  active: "Select a failed run or a completed output to replay.",
  forked: "A recovery run already exists. Open it to continue.",
} as const;

export function digestInput(input: string) {
  return "sha256:" + createHash("sha256").update(input).digest("hex");
}

function checkpointDigest(state: WorkflowExecutionState) {
  const { checkpointDigest: _digest, ...data } = state;
  return digestInput(JSON.stringify(data));
}

export function sealCheckpoint(state: WorkflowExecutionState): WorkflowExecutionState {
  return { ...state, checkpointDigest: checkpointDigest(state) };
}

function protectedNode(node: WorkflowNode) {
  return node.sideEffect === "write" || node.sideEffect === "external";
}

/** A local registration is a success event paired with the same recorded operation key.
 * It does not assert that a remote system independently confirmed the write. */
export function confirmedActions(state: WorkflowExecutionState, graph: WorkflowGraph) {
  const actions = [...(state.resumedFrom?.confirmedActions || [])];
  for (const event of state.events) {
    if (event.type !== "node-succeeded" || !event.idempotencyKey?.trim() ||
        !state.usedIdempotencyKeys.includes(event.idempotencyKey)) continue;
    const node = graph.nodes.find((entry) => entry.id === event.nodeId);
    if (node && protectedNode(node)) {
      actions.push({ executionId: state.id, eventId: event.id, nodeId: node.id });
    }
  }
  return actions;
}

export function checkpointIssue(state: WorkflowExecutionState, graph: WorkflowGraph | null) {
  if (!state.graphDigest || !state.checkpointDigest || !state.inputDigest) return recoveryErrors.legacy;
  if (!graph || state.graphId !== graph.id || state.graphVersion !== graph.version ||
      state.graphDigest !== digestWorkflowGraph(graph)) return recoveryErrors.revision;
  if (state.inputDigest !== digestInput(state.input)) return recoveryErrors.input;
  if (!graph.nodes.some((node) => node.id === state.currentNodeId)) return recoveryErrors.invalid;
  const actions = confirmedActions(state, graph);
  for (const node of graph.nodes) {
    if (!protectedNode(node) || !state.completedNodeIds.includes(node.id)) continue;
    if (actions.filter((action) => action.nodeId === node.id).length !== 1) return recoveryErrors.receipt;
  }
  if (checkpointDigest(state) !== state.checkpointDigest) return recoveryErrors.invalid;
  return null;
}

export function recoveryIssue(state: WorkflowExecutionState, graph: WorkflowGraph | null) {
  const issue = checkpointIssue(state, graph);
  if (issue) return issue;
  const node = graph?.nodes.find((entry) => entry.id === state.currentNodeId);
  if (!node) return recoveryErrors.invalid;
  if (protectedNode(node)) return recoveryErrors.unknown;
  if (node.resumePolicy !== "replay-safe" || node.kind === "approval") return recoveryErrors.manual;
  // The older acceptance endpoint replays final output rendering only.
  if (state.status === "completed" && node.kind === "output") return null;
  if (state.status !== "failed") return recoveryErrors.active;
  const failure = state.events.at(-1);
  if (failure?.type !== "failed" || failure.nodeId !== node.id ||
      state.completedNodeIds.includes(node.id)) return recoveryErrors.invalid;
  return null;
}

export function buildRecoveryOrigin(state: WorkflowExecutionState, graph: WorkflowGraph): RecoveryOrigin {
  const issue = recoveryIssue(state, graph);
  if (issue) throw new Error(issue);
  return {
    executionId: state.id,
    checkpointDigest: state.checkpointDigest!,
    nodeId: state.currentNodeId,
    confirmedActions: confirmedActions(state, graph),
    outputs: [
      ...(state.resumedFrom?.outputs || []),
      ...state.events.flatMap((event) =>
        event.type === "node-succeeded" && event.nodeId && event.nodeId !== state.currentNodeId && event.output
          ? [{ nodeId: event.nodeId, output: event.output }] : []),
    ],
  };
}
