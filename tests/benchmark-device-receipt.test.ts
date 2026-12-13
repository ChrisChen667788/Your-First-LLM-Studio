import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { UpgradeDetail } from "@/features/benchmark/upgrade-session";

test("30B MoE same-base Q4/Q5 and dense versus MoE use optional endpoint observations and yield a portable return", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "lab-large-device-"));
  const old = process.env.LOCAL_AGENT_DATA_DIR;
  process.env.LOCAL_AGENT_DATA_DIR = dir;
  t.after(() => {
    if (old === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR = old;
    rmSync(dir, { force: true, recursive: true });
  });
  const models = [
    {
      id: "fixture-moe-q4",
      base_repository: "Qwen/Qwen3-30B-A3B",
      quantization: "Q4_K_M",
      artifact_revision: "a".repeat(64),
    },
    {
      id: "fixture-moe-q5",
      base_repository: "Qwen/Qwen3-30B-A3B",
      quantization: "Q5_K_M",
      artifact_revision: "b".repeat(64),
    },
    {
      id: "fixture-dense-q4",
      base_repository: "Qwen/Qwen3-32B",
      quantization: "Q4_K_M",
      artifact_revision: "c".repeat(64),
    },
  ];
  let generations = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("/models")) return Response.json({ data: models });
    assert.ok(url.endsWith("/chat/completions"));
    const body = JSON.parse(String(init.body));
    const m = models.find((x) => x.id === body.model)!;
    assert.ok(m);
    generations++;
    const chunk = {
      model: m.id,
      artifact_revision: m.artifact_revision,
      quantization: m.quantization,
      effective_context_window: 4096,
      effective_thinking_mode: "standard",
      measurement: {
        total_parameters: m === models[2] ? 32000000000 : 30000000000,
        active_parameters: m === models[2] ? 32000000000 : 3000000000,
      },
      usage: { prompt_tokens: 32, completion_tokens: 6, total_tokens: 38 },
      choices: [{ delta: { content: '{"amount":29}' }, finish_reason: "stop" }],
    };
    return new Response("data: " + JSON.stringify(chunk) + "\n\ndata: [DONE]\n\n", {
      headers: { "content-type": "text/event-stream" },
    });
  });
  const { discoverUserManagedEndpoint, listUserManagedTargets } =
    await import("@/features/runtime/user-managed-endpoints");
  const { defaultUpgradePolicy } = await import("@/features/benchmark/upgrade-report");
  const { POST } = await import("@/app/api/benchmarks/upgrade/route");
  const { POST: portable } = await import("@/app/api/benchmarks/upgrade/portable/route");
  const { inspectPackage } = await import("@/features/benchmark/upgrade-portable");
  await discoverUserManagedEndpoint("http://127.0.0.1:11995/v1");
  const targets = listUserManagedTargets(),
    policy = { ...defaultUpgradePolicy(), minSources: 1 };
  const full = JSON.parse(readFileSync("public/benchmark-packs/chinese-device-comparison.json", "utf8"));
  const pack = { ...full, cases: [full.cases[0]] };
  const req = (body: unknown, suffix = "") =>
    new Request("http://localhost/api/benchmarks/upgrade" + suffix, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-first-llm-operator-key": process.env.FIRST_LLM_OPERATOR_TOKEN || "",
      },
      body: JSON.stringify(body),
    });
  for (const index of [1, 2]) {
    const id = randomUUID();
    const settings = {
      changeKind: index === 1 ? "quantization" : "model",
      contextWindow: 4096,
      maxTokens: 64,
      thinkingMode: "standard",
    };
    const plan = {
      input: {
        pack,
        baselineId: targets[0].id,
        candidateId: targets[index].id,
        rounds: 1,
        seed: "fixed",
        mode: "stratified",
        holdoutPercent: 100,
        subset: "all",
        budget: { kind: "calls", calls: 2 },
      },
    };
    assert.equal((await POST(req({ action: "freeze", id, settings, plan, policy }))).status, 200);
    const run = await POST(req({ action: "run", id, stage: "evaluation" }));
    assert.equal(run.status, 200);
    const d: UpgradeDetail = await run.json();
    assert.equal(d.session.jobs.evaluation?.status, "completed");
    const { reportInput } = await import("@/features/benchmark/upgrade-session");
    const { buildUpgradeReport } = await import("@/features/benchmark/upgrade-report");
    assert.equal(
      buildUpgradeReport(reportInput(d.session, d.evaluation!), policy, []).scenarios[0].scoredPairs,
      1,
    );
    const file = await portable(
      req({ sessionId: id, kind: "receipt", deviceClass: "discrete-gpu" }, "/portable?action=export"),
    );
    assert.equal(file.status, 200);
    const content = await file.json();
    const checked = inspectPackage(content);
    if (checked.kind !== "receipt") assert.fail();
    assert.deepEqual(
      checked.data.rows.map((x) => x.quantization),
      ["Q4_K_M", models[index].quantization],
    );
    assert.equal(checked.data.rows[1].activeParameters, index === 1 ? 3000000000 : 32000000000);
    assert.ok(checked.data.rows.every((r) => r.state === "pass" && r.artifact && r.context === 4096));
    const restored = await portable(req(content, "/portable?action=import"));
    assert.equal(restored.status, 200);
    const denied = await portable(req({ sessionId: id, kind: "private" }, "/portable?action=export"));
    assert.equal(denied.status, 400);
  }
  assert.equal(generations, 4);
});
