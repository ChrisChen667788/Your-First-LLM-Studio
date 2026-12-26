import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AgentToolRunReviewCard } from "@/features/agent/agent-tool-run-review-card";
import { getAgentWorkbenchCopy } from "@/features/agent/workbench-copy";
import { after, test, type TestContext } from "node:test";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { runAgentToolDecision } from "@/features/agent/tool-decision-application";
import { canResumeToolRun, mergeToolDecision, publicToolDetails } from "@/features/agent/tool-operation-view";
import { registerToolOperation } from "@/lib/agent/tool-operation-ledger";
import { currentToolApprovalScope, withToolApprovalScope } from "@/lib/agent/tool-approval-scope";
import { runWorkspaceTool } from "@/lib/agent/server-tools";
import type { AgentToolDecisionRequest, AgentToolRun } from "@/lib/agent/types";

const status = (run: AgentToolRun) => JSON.parse(run.output).status;
const targetId = "anthropic-claude";
const receipts = mkdtempSync(join(tmpdir(), "studio-receipts-"));
process.env.LOCAL_AGENT_DATA_DIR = receipts;
after(() => rmSync(receipts, { recursive: true, force: true }));
async function proposal(t: TestContext, signal?: AbortSignal) {
  const root = "output/test-tools";
  mkdirSync(root, { recursive: true });
  const directory = mkdtempSync(join(root, "operation-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "new", "notes.txt");
  const input = { path, content: "one", mode: "append" };
  const toolName = "write_file";
  const run = registerToolOperation(await runWorkspaceTool(toolName, input, signal), targetId, "workspace", signal);
  assert.equal(status(run), "confirmation_required");
  assert.equal(existsSync(join(directory, "new")), false);
  const { confirmationToken } = JSON.parse(run.output);
  const request: AgentToolDecisionRequest = { targetId, input, toolName, confirmationToken, action: "approve" };
  return { path, run, request };
}

test("one append survives lost response, double click, late reject and status lookup", async t => {
  const { path, run, request } = await proposal(t);
  const lookup = { ...request, action: "status" as const };
  const pending = (await runAgentToolDecision(lookup)).toolRun;
  assert.equal(status(pending), "pending");
  assert.equal(existsSync(path), false);
  const link = new AbortController();
  const first = runAgentToolDecision(request, link.signal);
  link.abort();
  const simultaneous = (await runAgentToolDecision(request)).toolRun;
  assert.equal(status(simultaneous), "executing");
  await first;
  const receipt = (await runAgentToolDecision(lookup)).toolRun;
  assert.equal(status(receipt), "written");
  assert.deepEqual((await runAgentToolDecision(request)).toolRun, receipt);
  assert.deepEqual((await runAgentToolDecision({ ...request, action: "reject" })).toolRun, receipt);
  assert.equal(readFileSync(path, "utf8"), "one");
  assert.equal(JSON.stringify(receipt).includes(request.confirmationToken), false);
  assert.equal(publicToolDetails(JSON.parse(run.output)).includes(request.confirmationToken), false);
  const merge = (current: AgentToolRun, next: AgentToolRun | null) => mergeToolDecision(current, request.confirmationToken, next);
  const lost = merge(run, null);
  assert.equal(JSON.parse(lost.output).decisionState, "unknown");
  assert.equal(canResumeToolRun(lost), false);
  const active = merge(lost, simultaneous);
  assert.equal(merge(active, pending), active);
  const terminal = merge(active, receipt);
  assert.equal(canResumeToolRun(terminal), true);
  assert.equal(merge(terminal, pending), terminal);
  assert.equal(merge(terminal, null), terminal);
  assert.equal(mergeToolDecision(run, randomUUID(), receipt), run);
  assert.equal(merge(run, { ...receipt, output: JSON.stringify({ operationId: randomUUID(), status: "written" }) }), run);
});

test("actor, workspace and target changes cannot inspect or claim the proposal", async t => {
  const { request, path } = await proposal(t);
  for (const field of ["actorDigest", "workspaceDigest"]) {
    await withToolApprovalScope({ ...currentToolApprovalScope(), [field]: randomUUID() }, async () => {
      await assert.rejects(runAgentToolDecision(request), /does not match/);
      assert.equal(status((await runAgentToolDecision({ ...request, action: "status" })).toolRun), "unknown");
    });
  }
  await assert.rejects(runAgentToolDecision({ ...request, targetId: "local-qwen35-4b-4bit" }), /does not match/);
  const rejected = (await runAgentToolDecision({ ...request, action: "reject" })).toolRun;
  assert.equal(status(rejected), "rejected_by_user");
  assert.equal(canResumeToolRun(rejected), false);
  assert.deepEqual((await runAgentToolDecision(request)).toolRun, rejected);
  assert.equal(existsSync(path), false);
});

test("changed arguments require a fresh review, even for directory creation flags", async t => {
  const { request, path } = await proposal(t);
  const changed = { ...request, input: { ...request.input, createDirectories: false } };
  assert.equal(status((await runAgentToolDecision({ ...changed, action: "status" })).toolRun), "unknown");
  assert.equal(status((await runAgentToolDecision({ ...request, action: "status" })).toolRun), "pending");
  await assert.rejects(runAgentToolDecision(changed), /does not match/);
  await assert.rejects(runAgentToolDecision(request), /cancelled/);
  assert.equal(existsSync(path), false);
  const fresh = registerToolOperation(await runWorkspaceTool("write_file", request.input), targetId, "workspace");
  const token = JSON.parse(fresh.output).confirmationToken;
  assert.notEqual(token, request.confirmationToken);
  assert.equal(status((await runAgentToolDecision({ ...request, confirmationToken: token })).toolRun), "written");
});

test("changed file contents, cancellation and expiry prevent stale writes", async t => {
  const original = await proposal(t);
  mkdirSync(join(original.path, ".."));
  writeFileSync(original.path, "external");
  const changed = (await runAgentToolDecision(original.request)).toolRun;
  assert.equal(status(changed), "error");
  assert.equal(readFileSync(original.path, "utf8"), "external");
  const controller = new AbortController();
  const cancelled = await proposal(t, controller.signal);
  controller.abort();
  await assert.rejects(runAgentToolDecision(cancelled.request), /cancelled/);
  assert.equal(status((await runAgentToolDecision({ ...cancelled.request, action: "status" })).toolRun), "cancelled");
  const expired = await proposal(t);
  const now = Date.now();
  t.mock.method(Date, "now", () => now + 15 * 60_000);
  await assert.rejects(runAgentToolDecision(expired.request), /expired/);
  assert.equal(status((await runAgentToolDecision({ ...expired.request, action: "status" })).toolRun), "expired");
  assert.equal(existsSync(expired.path), false);
});

test("gateway transport failure stays unknown and is never retried by status or duplicate approval", async t => {
  const id = "local-qwen35-4b-4bit";
  const url = "http://127.0.0.1:45678/v1";
  const before = process.env.LOCAL_AGENT_BASE_URL;
  process.env.LOCAL_AGENT_BASE_URL = url;
  t.after(() => { if (before === undefined) delete process.env.LOCAL_AGENT_BASE_URL; else process.env.LOCAL_AGENT_BASE_URL = before; });
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; throw new Error("Disconnected"); });
  const request: AgentToolDecisionRequest = {
    targetId: id, toolName: "write_file", input: { path: "mock.txt", content: "one" },
    action: "approve", confirmationToken: randomUUID(),
  };
  const registered = registerToolOperation({ name: request.toolName, input: request.input, output: JSON.stringify({
    confirmationToken: request.confirmationToken, status: "confirmation_required", expiresAt: Date.now() + 60000,
  }) }, id, "gateway", undefined, url);
  assert.equal(registered.output.includes(request.confirmationToken), false);
  request.confirmationToken = JSON.parse(registered.output).confirmationToken;
  for (const action of ["approve", "status", "approve", "reject"] as const) {
    assert.equal(status((await runAgentToolDecision({ ...request, action })).toolRun), "unknown");
  }
  assert.equal(calls, 1);
});

function render(run: AgentToolRun) {
  return renderToStaticMarkup(createElement(AgentToolRunReviewCard, {
    locale: "zh-CN", uiText: getAgentWorkbenchCopy("zh-CN"), turnId: "turn-1", turnIndex: 0, turnTargetId: targetId,
    toolRunIndex: 0, toolRun: run, pending: false, toolDecisionBusyKey: "", toolDecisionStatusByToken: {},
    onToolDecision: () => assert.fail("render must not dispatch"), onResumeAgent: () => assert.fail("render must not resume"),
  }));
}

test("review card shows location and effective parameters without the credential, and only lookup after disconnect", async t => {
  const { run, path, request } = await proposal(t);
  const html = render(run);
  for (const phrase of ["待批准", path, "createDirectories", "批准并执行", "查询结果", "操作编号", targetId]) assert.ok(html.includes(phrase), phrase);
  assert.ok(!html.includes(request.confirmationToken));
  assert.doesNotMatch(html, /confirmationToken|从该步骤继续/);
  const disconnected = render(mergeToolDecision(run, request.confirmationToken, null));
  assert.match(disconnected, /结果未知/);
  assert.match(disconnected, /查询结果/);
  assert.doesNotMatch(disconnected, /批准并执行|仅总结执行结果/);
  const expired = render({ ...run, output: JSON.stringify({ ...JSON.parse(run.output), expiresAt: Date.now() - 10 }) });
  assert.match(expired, /审批已过期/);
  assert.doesNotMatch(expired, /批准并执行/);
  const approved = render((await runAgentToolDecision(request)).toolRun);
  assert.match(approved, /已写入/);
  assert.match(approved, /仅总结执行结果/);
  assert.doesNotMatch(approved, /批准并执行|查询结果/);
});

test("a failed preview only permits the exact reviewed repair and leaves existing reject files intact", async t => {
  const { path } = await proposal(t);
  mkdirSync(join(path, ".."));
  writeFileSync(path, "old\n");
  writeFileSync(path + ".rej", "existing");
  const patch = ["--- a/" + path, "+++ b/" + path, "@@ -1,99 +1,99 @@", "-old", "+new", ""].join("\n");
  const disabled = await runWorkspaceTool("apply_patch", { patch, attemptAutoRepair: false });
  assert.equal(status(disabled), "dry_run_failed");
  const toolName = "apply_patch";
  const input = { patch };
  const run = registerToolOperation(await runWorkspaceTool(toolName, input), targetId, "workspace");
  const { confirmationToken, repairPatch } = JSON.parse(run.output);
  assert.equal(status(run), "confirmation_required");
  assert.match(repairPatch, /\+new/);
  assert.match(render(run), /批准修复并写入/);
  assert.equal(readFileSync(path, "utf8"), "old\n");
  const result = await runAgentToolDecision({ targetId, toolName, input, confirmationToken, action: "approve" });
  assert.equal(status(result.toolRun), "patched_after_repair");
  assert.equal(readFileSync(path, "utf8"), "new\n");
  assert.equal(readFileSync(path + ".rej", "utf8"), "existing");
});

test("inspection or build prefixes cannot silently activate write flags", async () => {
  for (const command of ["sed -i -e s/red/blue/ task.txt", "eslint src --fix", "git branch example"]) {
    const run = await runWorkspaceTool("execute_command", { command });
    assert.equal(status(run), "confirmation_required");
  }
});

test("a fresh Node process can look up a minimal receipt, but cannot rerun it", async t => {
  const { path, request } = await proposal(t);
  const done = (await runAgentToolDecision(request)).toolRun;
  const journal = readFileSync(join(receipts, "tool-outcomes.json"), "utf8");
  for (const confidential of [request.confirmationToken, path, "content", "notes.txt", "confirmationToken"]) {
    assert.equal(journal.includes(confidential), false);
  }
  const program = `
    const {runAgentToolDecision: decide} = require('./features/agent/tool-decision-application.ts');
    const req = JSON.parse(require('node:fs').readFileSync(0,'utf8'));
    (async () => {
      const lookup = input => decide({...req,input,action:'status'}).then(x=>x.toolRun);
      const recovered = await lookup(req.input);
      const changed = await lookup({...req.input,content:"other"});
      const blocked = await decide(req).then(()=>false,e=>e.status===409);
      const time = Date.now();
      Date.now = () => time + 61 * 60000;
      const expired = await lookup(req.input);
      console.log(JSON.stringify({ recovered, changed, blocked, expired }));
    })();
  `;
  const output = execFileSync(process.execPath, ["--import", "tsx", "-e", program], {
    input: JSON.stringify(request), encoding: "utf8", timeout: 20_000,
  });
  const result = JSON.parse(output.trim().split("\n").at(-1)!);
  const state = JSON.parse(result.recovered.output);
  assert.equal(state.status, "written");
  assert.equal(state.operationId, JSON.parse(done.output).operationId);
  assert.equal(state.recovered, true);
  assert.equal(state.contentPreview, undefined);
  assert.equal(canResumeToolRun(result.recovered), false);
  assert.match(render(result.recovered), /回执不含原始输出/);
  assert.equal(status(result.changed), "unknown");
  assert.equal(result.blocked, true);
  assert.equal(status(result.expired), "unknown");
  assert.equal(readFileSync(path, "utf8"), "one");
});

test("inconsistent gateway success is not a receipt and a reused execution token cannot write again", async t => {
  const id = "local-qwen35-4b-4bit";
  const url = "http://127.0.0.1:45678/v1";
  const previous = process.env.LOCAL_AGENT_BASE_URL;
  process.env.LOCAL_AGENT_BASE_URL = url;
  t.after(() => {
    if (previous === undefined) delete process.env.LOCAL_AGENT_BASE_URL;
    else process.env.LOCAL_AGENT_BASE_URL = previous;
  });
  let count = 0;
  const input = { path: "simulation.txt", content: "one" };
  const name = "write_file";
  const output = JSON.stringify({ status: "confirmation_required", confirmationToken: randomUUID(), expiresAt: Date.now() + 60_000 });
  const register = () => {
    const run = registerToolOperation({ name, input, output }, id, "gateway", undefined, url);
    return { targetId: id, input, toolName: name, action: "approve" as const,
      confirmationToken: JSON.parse(run.output).confirmationToken };
  };
  t.mock.method(globalThis, "fetch", async () => {
    count++;
    return Response.json({ name, output: JSON.stringify({ status: "written", verified: false }) });
  });
  const first = register();
  assert.equal(status((await runAgentToolDecision(first)).toolRun), "unknown");
  const map = (globalThis as typeof globalThis & { studioToolOperations: Map<string, unknown> }).studioToolOperations;
  map.clear(); // emulate a restarted decision route
  assert.equal(status((await runAgentToolDecision({ ...first, action: "status" })).toolRun), "unknown");
  const again = register();
  await assert.rejects(runAgentToolDecision(again), /Nothing was dispatched/);
  assert.equal(count, 1);
});

test("a write larger than the verification window never mutates the original file", async t => {
  const { path } = await proposal(t);
  mkdirSync(join(path, ".."));
  const old = "a".repeat(65535);
  writeFileSync(path, old);
  const tooLong = await runWorkspaceTool("write_file", { path, mode: "append", content: "中" });
  assert.equal(status(tooLong), "error");
  assert.equal(readFileSync(path, "utf8"), old);
});
