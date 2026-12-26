import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import type { WorkflowGraph } from "@/features/workflows/graph-contract";
import type { WorkflowExecutionState } from "@/features/workflows/execution-reducer";

const dir = mkdtempSync(path.join(tmpdir(), "studio-local-checkpoint-"));
process.env.LOCAL_AGENT_DATA_DIR = dir;
after(() => rmSync(dir, { recursive: true, force: true }));

function graph(id: string): WorkflowGraph {
  return {
    schemaVersion: "workflows.graph.v1", id, label: id, version: 1,
    nodes: [
      { id: "input", label: "Input", kind: "input", sideEffect: "none", resumePolicy: "replay-safe", config: {} },
      { id: "write", label: "Ticket", kind: "tool", sideEffect: "write", resumePolicy: "idempotency-key", config: { connector: "local" } },
      { id: "summary", label: "Summary", kind: "model", sideEffect: "none", resumePolicy: "replay-safe", config: {} },
      { id: "output", label: "Output", kind: "output", sideEffect: "none", resumePolicy: "replay-safe", config: {} },
    ],
    edges: [{ from: "input", to: "write" }, { from: "write", to: "summary" }, { from: "summary", to: "output" }],
  };
}

function changeStored(id: string, edit: (state: WorkflowExecutionState) => void) {
  const filename = path.join(dir, "workflow-executions.json");
  const text = readFileSync(filename, "utf8");
  const store = JSON.parse(text) as { executions: WorkflowExecutionState[] };
  edit(store.executions.find((state) => state.id === id)!);
  writeFileSync(filename, JSON.stringify(store));
  return () => writeFileSync(filename, text);
}

test("authorize v1, switch to v2, then fail with the original revision and node locator", async () => {
  const registry = await import("@/features/workflows/graph-registry");
  const keys = await import("@/features/workflows/deployment-access");
  const app = await import("@/features/workflows/deployment-application");
  const { dispatchPersistedWorkflowEvent, readWorkflowExecutionSummaries } = await import("@/features/workflows/execution-reducer");
  const { readWorkflowDebuggerClosureEvidence } = await import("@/features/workflows/debugger-closure-evidence");
  const slug = "local-ticket";
  const first = graph("ticket-workflow");
  registry.saveWorkflowDraft(first);
  const source = registry.publishWorkflowVersion({ graphId: first.id, graphVersion: 1, deploymentSlug: slug });
  const key = (version: number) => keys.issueWorkflowDeploymentKey({ workflowSlug: slug, version, scopes: ["invoke"] });
  const firstKey = key(1);
  const secondKey = key(2);
  const req = (token: string) => new Request("http://localhost", { headers: { authorization: "Bearer " + token } });
  const auth = app.authorizeWorkflowHttpRequest(req(firstKey.token), slug);
  const next = registry.cloneWorkflowVersion({ graphId: first.id, graphVersion: 1 });
  const change = { deploymentSlug: slug, graphId: first.id, graphVersion: 2, sourceDigest: source.graphDigest,
    sourceRevision: source.revision, expectedDigest: next.graphDigest, expectedRevision: next.revision, targetKey: secondKey.token };
  assert.throws(() => registry.switchWorkflowDeployment({ ...change, sourceRevision: 9 }), /revision/);
  assert.throws(() => registry.switchWorkflowDeployment({ ...change, targetKey: firstKey.token }), /valid key/);
  const second = registry.switchWorkflowDeployment(change);
  assert.throws(() => app.authorizeWorkflowHttpRequest(req(firstKey.token), slug), /key/);
  const result = app.invokeDeployedWorkflow(auth, { input: "private-input" });
  dispatchPersistedWorkflowEvent(result.execution.id, { type: "failed", error: "private-error" });
  const location = readWorkflowDebuggerClosureEvidence(result.execution.id);
  assert.equal(location.graph?.version, 1);
  assert.equal(location.graph?.digest, source.graphDigest);
  assert.deepEqual(location.execution?.deployment, { slug, revision: source.revision });
  assert.equal(location.trace[0].nodeId, "input");
  assert.doesNotMatch(JSON.stringify([location, readWorkflowExecutionSummaries()]), /private-input|private-error/);
  keys.revokeWorkflowDeploymentKey(firstKey.key.id);
  assert.throws(() => app.invokeDeployedWorkflow(auth, { input: "blocked" }), /key/);
  const rollback = { ...change, graphVersion: 1, sourceDigest: second.graphDigest, sourceRevision: second.revision,
    expectedDigest: source.graphDigest, expectedRevision: source.revision, targetKey: firstKey.token };
  assert.throws(() => registry.switchWorkflowDeployment(rollback), /valid key/);
  registry.switchWorkflowDeployment({ ...rollback, targetKey: key(1).token });
  assert.equal(registry.resolveDeployedWorkflow(slug)?.graph.version, 1);
  assert.equal(readWorkflowDebuggerClosureEvidence(result.execution.id).execution?.deployment?.revision, source.revision);
  const expanded = graph(first.id);
  expanded.version = 3;
  expanded.nodes[1].config.connector = "other";
  const draft = registry.saveWorkflowDraft(expanded);
  assert.throws(() => registry.switchWorkflowDeployment({ ...change, graphVersion: 3,
    sourceRevision: registry.resolveDeployedWorkflow(slug)!.revision,
    expectedDigest: draft.graphDigest, expectedRevision: draft.revision, targetKey: key(3).token }), /permissions/);
});

test("resume after a local ticket write without copying dispatch events or issuing a second write", async () => {
  const { saveWorkflowDraft } = await import("@/features/workflows/graph-registry");
  const { dispatchPersistedWorkflowEvent: send, createPersistedWorkflowExecution: create } = await import("@/features/workflows/execution-reducer");
  const { forkWorkflowExecutionForReplay: fork } = await import("@/features/workflows/replay-service");
  const { runWorkflowSafeWorker: worker } = await import("@/features/workflows/worker-service");
  const { buildWorkflowUpstreamContext } = await import("@/features/workflows/node-execution-contract");
  const graphA = graph("local-write");
  saveWorkflowDraft(graphA);
  const { id } = create("create one ticket", graphA);
  const attempt = () => fork({ sourceExecutionId: id });
  assert.equal((await worker({ executionId: id })).receipt.outcome, "protected-side-effect");
  assert.throws(attempt, /ticket/);
  const ticket = "ticket-932";
  writeFileSync(path.join(dir, ticket), "write once", { flag: "wx" });
  send(id, { type: "node-succeeded", nodeId: "write", idempotencyKey: ticket, output: "recorded ticket" });
  const result = await worker({ executionId: id }, { runModelNode: async () => { throw new Error("summary failed"); } });
  assert.equal(result.execution?.currentNodeId, "summary");
  assert.equal(result.execution?.status, "failed");
  assert.throws(() => send(id, { type: "resume" }), /checkpoint/);
  assert.throws(() => fork({ sourceExecutionId: id, inputOverride: "another ticket" }), /Input/);
  assert.throws(() => fork({ sourceExecutionId: id, expectedCheckpoint: "stale" }), /Checkpoint/);
  for (const edit of [
    (run: WorkflowExecutionState) => { run.usedIdempotencyKeys = []; },
    (run: WorkflowExecutionState) => { run.events = run.events.filter((event) => event.nodeId !== "write"); },
    (run: WorkflowExecutionState) => { run.events[2].idempotencyKey = "wrong-key"; },
  ]) {
    const restore = changeStored(id, edit);
    assert.throws(attempt, /ticket/);
    restore();
  }
  const restore = changeStored(id, (run) => { run.events[1].output = "altered"; });
  assert.throws(attempt, /Checkpoint/);
  restore();
  const resumed = attempt().replay;
  assert.equal(resumed.resumedFrom?.executionId, id);
  assert.equal(resumed.resumedFrom?.confirmedActions.length, 1);
  assert.equal(resumed.currentNodeId, "summary");
  assert.deepEqual(resumed.events, []);
  assert.deepEqual(resumed.usedIdempotencyKeys, []);
  assert.throws(attempt, /already exists/);
  const finished = await worker({ executionId: resumed.id }, { runModelNode: async ({ state }) => {
    assert.match(buildWorkflowUpstreamContext(state, graphA), /recorded ticket/);
    return { output: "ticket summary" };
  } });
  assert.equal(finished.execution?.status, "completed");
  assert.equal(finished.execution?.output, "ticket summary");
  assert.deepEqual(finished.receipt.executedNodes?.map((entry) => entry.nodeId), ["summary", "output"]);
  assert.deepEqual(readdirSync(dir).filter((name) => name.startsWith("ticket-")), [ticket]);
});

test("a failed write, changed graph or unknown checkpoint can never advance automatically", async () => {
  const { saveWorkflowDraft } = await import("@/features/workflows/graph-registry");
  const { dispatchPersistedWorkflowEvent: send, createPersistedWorkflowExecution: create } = await import("@/features/workflows/execution-reducer");
  const { forkWorkflowExecutionForReplay: fork } = await import("@/features/workflows/replay-service");
  const { runWorkflowSafeWorker: worker } = await import("@/features/workflows/worker-service");
  const g = graph("unsafe");
  saveWorkflowDraft(g);
  const failed = create("private", g);
  await worker({ executionId: failed.id });
  send(failed.id, { type: "failed", error: "unknown write" });
  assert.throws(() => fork({ sourceExecutionId: failed.id }), /outcome unknown/);
  const running = create("private", g);
  send(running.id, { type: "start" });
  assert.throws(() => fork({ sourceExecutionId: running.id }), /failed run/);
  const missing = changeStored(running.id, (state) => { delete state.checkpointDigest; });
  assert.throws(() => fork({ sourceExecutionId: running.id }), /Missing checkpoint/);
  missing();
  saveWorkflowDraft({ ...g, label: "edited draft" });
  assert.throws(() => send(running.id, { type: "node-succeeded" }), /revision/);
  assert.throws(() => fork({ sourceExecutionId: failed.id }), /revision/);
  const blocked = await worker({ executionId: running.id }, { executeNode: async () => { throw new Error("must never run"); } });
  assert.match(blocked.receipt.error || "", /revision/);
  assert.equal(blocked.receipt.steps, 0);
});

test("state diff cannot start unrelated runs, clear user breakpoints or re-run a paused replay", async () => {
  const { saveWorkflowDraft } = await import("@/features/workflows/graph-registry");
  const { dispatchPersistedWorkflowEvent: send, createPersistedWorkflowExecution: create, readWorkflowExecutions } =
    await import("@/features/workflows/execution-reducer");
  const { forkWorkflowExecutionForReplay: fork } = await import("@/features/workflows/replay-service");
  const { rehearseWorkflowStateDiff: diff } = await import("@/features/workflows/state-diff");
  const { setWorkflowBreakpoint, readWorkflowBreakpoints } = await import("@/features/workflows/breakpoint-store");
  const g = graph("replay-owner");
  const other = graph("different-graph");
  saveWorkflowDraft(g);
  saveWorkflowDraft(other);
  const source = create("same", g);
  send(source.id, { type: "start" });
  const failed = send(source.id, { type: "failed" });
  const sameGraph = create("same", g);
  const otherGraph = create("same", other);
  const replay = fork({ sourceExecutionId: source.id }).replay;
  for (const id of [g.id, other.id]) {
    setWorkflowBreakpoint({ graphId: id, graphVersion: 1, nodeId: "input", enabled: true });
  }
  const before = readWorkflowExecutions();
  const points = readWorkflowBreakpoints().breakpoints;
  for (const candidate of [otherGraph.id, sameGraph.id, source.id]) {
    assert.equal(diff({ sourceExecutionId: source.id, replayExecutionId: candidate }).status, "failed");
  }
  assert.deepEqual(readWorkflowExecutions(), before);
  assert.deepEqual(readWorkflowBreakpoints().breakpoints, points);
  const pair = { sourceExecutionId: source.id, replayExecutionId: replay.id };
  const undo = changeStored(source.id, (run) => { run.input = "modified"; });
  assert.equal(diff(pair).status, "failed");
  undo();
  assert.deepEqual(readWorkflowExecutions(), before);
  assert.equal(diff(pair).status, "pass");
  const paused = readWorkflowExecutions();
  assert.deepEqual(paused.executions.find((run) => run.id === source.id), failed);
  assert.equal(paused.executions.find((run) => run.id === replay.id)?.status, "paused-breakpoint");
  assert.equal(diff(pair).status, "pass");
  assert.deepEqual(readWorkflowExecutions(), paused);
  assert.deepEqual(readWorkflowBreakpoints().breakpoints, points);
});

test("double clicks and late workers cannot overwrite a replacement or mark it failed", async t => {
  const { saveWorkflowDraft } = await import("@/features/workflows/graph-registry");
  const { createPersistedWorkflowExecution, readWorkflowExecutions } = await import("@/features/workflows/execution-reducer");
  const { runWorkflowSafeWorker: worker, readWorkflowWorkerEvidence } = await import("@/features/workflows/worker-service");
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const g = graph("ticket-arbitration");
  saveWorkflowDraft(g);
  for (const fail of [false, true]) {
    const { id } = createPersistedWorkflowExecution("one", g);
    const request = { executionId: id, workerId: "first" };
    const deferred = Promise.withResolvers<void>();
    const first = worker(request, { executeNode: async () => {
      await deferred.promise;
      if (fail) throw new Error("stale failure");
      return { output: "stale", executorId: "old" };
    } });
    await assert.rejects(worker(request), /leased by/);
    now += 31_000;
    const replacement = Promise.withResolvers<void>();
    const second = worker({ executionId: id, workerId: "next" }, { executeNode: async () => {
      await replacement.promise;
      return { output: "current", executorId: "current" };
    } });
    deferred.resolve();
    const old = await first;
    assert.equal(old.receipt.status, "failed");
    assert.equal(old.receipt.leaseReleased, false);
    assert.equal(readWorkflowWorkerEvidence().leases.find(l => l.executionId === id)?.workerId, "next");
    const interim = readWorkflowExecutions().executions.find(e => e.id === id)!;
    assert.equal(interim.status, "running");
    assert.equal(interim.currentNodeId, "input");
    assert.equal(interim.events.length, 1);
    replacement.resolve();
    const current = await second;
    assert.equal(current.receipt.recoveryCount, 1);
    assert.equal(current.receipt.outcome, "protected-side-effect");
    assert.equal(current.execution?.events.at(-1)?.output, "current");
  }
});

test("an unknown branch cannot silently finish a workflow before the protected action", async () => {
  const { saveWorkflowDraft } = await import("@/features/workflows/graph-registry");
  const { createPersistedWorkflowExecution } = await import("@/features/workflows/execution-reducer");
  const { runWorkflowSafeWorker } = await import("@/features/workflows/worker-service");
  const g = graph("ticket-condition");
  g.edges[0].condition = "approved";
  saveWorkflowDraft(g);
  const { id } = createPersistedWorkflowExecution("one", g);
  const { execution } = await runWorkflowSafeWorker({ executionId: id }, {
    executeNode: async () => ({ condition: "unrecognized", output: "unexpected", executorId: "test" }),
  });
  assert.equal(execution?.status, "failed");
  assert.equal(execution?.currentNodeId, "input");
  assert.deepEqual(execution?.completedNodeIds, []);
  assert.match(execution?.error || "", /No workflow branch/);
});
