import { digestWorkflowGraph } from "@/features/workflows/graph-registry";
import assert from "node:assert/strict";
import test from "node:test";

import {
  buildWorkflowDebuggerClosureState,
  redactWorkflowDebuggerValue,
} from "@/features/workflows/debugger-closure-evidence";
import {
  WORKFLOW_GRAPH_SCHEMA_VERSION,
  type WorkflowGraph,
} from "@/features/workflows/graph-contract";
import {
  createWorkflowExecution,
  reduceWorkflowExecution,
  type WorkflowExecutionState,
} from "@/features/workflows/execution-reducer";

const graph: WorkflowGraph = {
  schemaVersion: WORKFLOW_GRAPH_SCHEMA_VERSION,
  id: "debugger-fixture",
  version: 1,
  label: "Debugger fixture",
  nodes: [
    { id: "input", kind: "input", label: "Input", config: {}, sideEffect: "none", resumePolicy: "replay-safe" },
    { id: "output", kind: "output", label: "Output", config: {}, sideEffect: "none", resumePolicy: "replay-safe" },
  ],
  edges: [{ from: "input", to: "output" }],
};

const started = reduceWorkflowExecution(createWorkflowExecution("Authorization: Bearer input-demo-secret", graph),
  { id: "start", type: "start", at: "2026-08-21T00:00:00.000Z" }, graph);
const execution: WorkflowExecutionState = reduceWorkflowExecution(started,
  { id: "failure", type: "failed", at: "2026-08-21T00:00:01.000Z", error: "Authorization: Bearer error-demo-secret" }, graph);

test("legacy failures retain their own locator, but cannot borrow a newer graph's checkpoint", () => {
  const state = buildWorkflowDebuggerClosureState({
    execution: { ...execution, graphDigest: undefined }, graph, graphDigest: digestWorkflowGraph(graph),
    immutablePublishedVersion: true,
  });
  assert.equal(state.execution?.nodeId, "input");
  assert.equal(state.node, null);
  assert.equal(state.recovery.canResume, false);
  assert.equal(state.recovery.canForkReplay, false);
  assert.equal(state.localStatus, "hold");
});

test("debugger cards retain digest locators without exposing captured secrets", () => {
  const card = redactWorkflowDebuggerValue(execution.error, "error");
  assert.equal(card.state, "redacted");
  assert.ok(card.digest?.startsWith("sha256:"));
  assert.equal(card.display.includes("error-demo-secret"), false);
  assert.deepEqual(card.classifications, ["bearer-token"]);
});

test("node locator only passes with matching graph, replay fork, and breakpoint state diff", () => {
  const state = buildWorkflowDebuggerClosureState({
    execution,
    graph,
    graphDigest: digestWorkflowGraph(graph),
    immutablePublishedVersion: true,
    replay: { id: "replay-1", replayExecutionId: "replay-run-1", copiedSideEffects: false },
    stateDiff: { id: "diff-1", status: "pass", checks: { breakpointPausedReplay: true } },
  });

  assert.equal(state.localStatus, "pass");
  assert.equal(state.productionStatus, "hold");
  assert.equal(state.node?.id, "input");
  assert.equal(state.recovery.canResume, false); // The supplied replay is already linked.
  const pending = buildWorkflowDebuggerClosureState({ execution, graph, graphDigest: digestWorkflowGraph(graph), immutablePublishedVersion: true });
  assert.equal(pending.recovery.canResume, true);
  assert.equal(state.cards.input.display.includes("input-demo-secret"), false);

  const draftVersion = buildWorkflowDebuggerClosureState({
    execution,
    graph,
    graphDigest: digestWorkflowGraph(graph),
    immutablePublishedVersion: false,
    replay: { id: "replay-1", replayExecutionId: "replay-run-1", copiedSideEffects: false },
    stateDiff: { id: "diff-1", status: "pass", checks: { breakpointPausedReplay: true } },
  });
  assert.equal(draftVersion.localStatus, "hold");
  assert.ok(draftVersion.blockers.some((blocker) => blocker.includes("published immutable graph")));
});
