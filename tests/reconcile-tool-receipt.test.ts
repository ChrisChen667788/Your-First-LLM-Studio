import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { POST } from "@/app/api/agent/tool/reconcile/route";
import { isToolReceiptOverview } from "@/features/agent/reconcile-tool-receipt";
import { runAgentToolDecision } from "@/features/agent/tool-decision-application";
import { createToolApprovalScope, withToolApprovalScope } from "@/lib/agent/tool-approval-scope";
import { findToolOperation, readToolReceiptOverview, registerToolOperation } from "@/lib/agent/tool-operation-ledger";

function request(body: unknown, actor = "first") {
  return new Request("http://localhost/api/agent/tool/reconcile", {
    method: "POST", headers: { "content-type": "application/json", cookie: "fixture=" + actor },
    body: JSON.stringify(body),
  });
}

async function deny(body: unknown, actor?: string) {
  const response = await POST(request(body, actor));
  assert.equal(response.status, 404);
  assert.match(response.headers.get("cache-control")!, /no-store/);
  assert.equal(await response.text(), "");
}

function fixture(t: TestContext, result: "success" | "failure" | "reject" | "lost") {
  const root = mkdtempSync(join(tmpdir(), "studio-review-"));
  const path = join(root, "tool-outcomes.json");
  const env = { LOCAL_AGENT_DATA_DIR: root, LOCAL_AGENT_BASE_URL: "http://127.0.0.1:45453/v1" };
  for (const [key, value] of Object.entries(env)) {
    const old = process.env[key];
    process.env[key] = value;
    t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; });
  }
  t.after(() => rmSync(root, { recursive: true, force: true }));
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    if (result === "lost") throw new Error("private gateway error");
    if (result === "reject") {
      return Response.json({ name: "confirmation_reject", output: JSON.stringify({ status: "rejected_by_user", cancelled: true }) });
    }
    const reply = result === "failure" ? { status: "blocked" }
      : { status: "ok", command: "private command", confirmationUsed: true, exitCode: 0, stdout: "private reply" };
    return Response.json({ name: "execute_command", output: JSON.stringify(reply) });
  });

  const scope = createToolApprovalScope(request({}));
  const targetId = "local-qwen35-4b-4bit", toolName = "execute_command";
  const input = { command: "private command" };
  const run = withToolApprovalScope(scope, () => registerToolOperation({
    name: toolName, input, output: JSON.stringify({
      confirmationToken: randomUUID(), status: "confirmation_required", expiresAt: Date.now() + 60_000,
    }),
  }, targetId, "gateway", undefined, env.LOCAL_AGENT_BASE_URL));
  const { operationId, confirmationToken } = JSON.parse(run.output);
  const lookup = { operationId };
  const decision = { confirmationToken, targetId, toolName, input, action: result === "reject" ? "reject" as const : "approve" as const };
  const owners = globalThis as typeof globalThis & { studioToolOperations: Map<string, { id: string }> };
  function forget() {
    for (const [key, op] of owners.studioToolOperations) if (op.id === operationId) owners.studioToolOperations.delete(key);
  }
  t.after(forget);

  return {
    path, root, lookup, scope, forget,
    dispatch: () => withToolApprovalScope(scope, () => runAgentToolDecision(decision)),
    state: () => withToolApprovalScope(scope, () => findToolOperation({ ...decision, action: "status" })?.state),
    read: async () => {
      const response = await POST(request(lookup));
      assert.equal(response.status, 200);
      assert.match(response.headers.get("cache-control")!, /no-store/);
      return response.json();
    },
    calls: () => calls,
  };
}

test("9.221 · a scoped read never decides, retries, or returns private fields", async t => {
  const f = fixture(t, "success");
  await deny(f.lookup);
  assert.equal(f.state(), "pending");
  assert.equal(existsSync(f.path), false);
  assert.equal(f.calls(), 0);
  const running = f.dispatch();
  assert.equal(f.state(), "executing");
  assert.deepEqual(withToolApprovalScope(f.scope, () => readToolReceiptOverview(f.lookup.operationId)),
    { host: "executing", decision: "approve", source: "live" });
  await running;

  const before = readFileSync(f.path, "utf8");
  assert.doesNotMatch(before, /private|127\.0\.0\.1|confirmationToken|fixture|execute_command/);
  assert.ok(!before.includes(f.scope.actorDigest) && !before.includes(f.scope.workspaceDigest));
  for (const source of ["live", "recovered"]) {
    if (source === "recovered") f.forget();
    for (let i = 0; i < 2; i++) {
      assert.deepEqual(await f.read(), { host: "success", decision: "approve", source });
    }
    await deny(f.lookup, "other");
    const scope = { ...f.scope, workspaceDigest: randomUUID() };
    assert.equal(withToolApprovalScope(scope, () => readToolReceiptOverview(f.lookup.operationId)), undefined);
    assert.ok(readFileSync(f.path, "utf8") === before);
    assert.equal(f.calls(), 1);
  }
  await deny({ ...f.lookup, action: "approve" });
  await deny({ ...f.lookup, workspaceDigest: "other" });
  await deny({ operationId: randomUUID() });
  await deny({ operationId: "invalid" });
  await deny([]);
  await deny(null);
  const now = Date.now();
  t.mock.method(Date, "now", () => now + 61 * 60000);
  await deny(f.lookup);
  assert.equal(f.calls(), 1);
});

for (const [outcome, host] of [["failure", "failure"], ["lost", "unknown"], ["reject", "rejected"]] as const) {
  test("9.221 · separate host result from the decision for " + outcome, async t => {
    const f = fixture(t, outcome);
    await f.dispatch();
    const decision = outcome === "reject" ? "reject" : "approve";
    assert.deepEqual(await f.read(), { host, decision, source: "live" });
    f.forget();
    assert.deepEqual(await f.read(), { host, decision, source: "recovered" });
    assert.equal(f.calls(), 1);
  });
}

test("9.221 · no fallback to chat output, memory, backups or unbound legacy records", async t => {
  const f = fixture(t, "success");
  await f.dispatch();
  const original = readFileSync(f.path, "utf8");
  writeFileSync(f.path + ".bak", original);
  const old = JSON.parse(original);
  delete old.receipts[0].review;
  const changed = JSON.parse(original);
  changed.receipts[0].status = "error";
  for (const raw of [JSON.stringify(old), JSON.stringify(changed), "{", '{"version":1,"receipts":[]}']) {
    writeFileSync(f.path, raw);
    await deny(f.lookup);
    assert.ok(readFileSync(f.path, "utf8") === raw);
  }
  rmSync(f.path);
  await deny(f.lookup);
  assert.deepEqual(readdirSync(f.root), ["tool-outcomes.json.bak"]);
  assert.equal(f.calls(), 1);
});

test("9.221 · client allows only public, consistent categories", () => {
  const known = { decision: "approve", host: "success", source: "live" };
  assert.equal(isToolReceiptOverview(known), true);
  for (const record of [null, {}, { ...known, host: "committed" }, { ...known, host: "rejected" },
    { ...known, source: "recovered", host: "executing" }, { ...known, tokenHash: "private" },
    { ...known, destination: "private" }]) assert.equal(isToolReceiptOverview(record), false);
});
