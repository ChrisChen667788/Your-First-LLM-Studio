import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import type { AddressInfo } from "node:net";
import type { UpgradeDetail } from "@/features/benchmark/upgrade-session";

test(
  "wall-time budget finishes the in-flight SSE answer, keeps unattempted calls missing and reopens the partial log",
  { timeout: 20_000 },
  async (t) => {
    const dir = mkdtempSync(path.join(tmpdir(), "upgrade-wall-budget-"));
    const prior = process.env.LOCAL_AGENT_DATA_DIR;
    process.env.LOCAL_AGENT_DATA_DIR = dir;
    t.after(() => {
      if (prior === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
      else process.env.LOCAL_AGENT_DATA_DIR = prior;
      rmSync(dir, { recursive: true, force: true });
    });
    const calls: { model: string; prompt: string }[] = [];
    let streamEnded = false;
    let budgetTime = Date.now();
    t.mock.method(Date,"now",()=>budgetTime);
    const { discoverUserManagedEndpoint, listUserManagedTargets } =
      await import("@/features/runtime/user-managed-endpoints");
    const { defaultUpgradePolicy } = await import("@/features/benchmark/upgrade-report");
    const { POST, GET } = await import("@/app/api/benchmarks/upgrade/route");
    const { readBenchmarkProgress } = await import("@/lib/agent/benchmark-progress-store");
    for (const model of ["fixture-old", "fixture-new"]) {
      const provider = createServer(async (req, res) => {
        if (req.url === "/v1/models" && req.method === "GET") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ data: [{ id: model }] }));
          return;
        }
        if (req.url !== "/v1/chat/completions" || req.method !== "POST") {
          res.writeHead(404);
          res.end();
          return;
        }
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(Buffer.from(chunk));
        const body = JSON.parse(Buffer.concat(chunks).toString());
        calls.push({ model: body.model, prompt: body.messages.at(-1).content });
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        const event = (data: object) => "data: " + JSON.stringify(data) + "\n\n";
        res.write(event({ model, choices: [{ delta: { content: "收到" } }] }));
        // Advance only when the actual provider has received this request.
        // Host load before the first dispatch cannot consume the simulated 600 ms.
        budgetTime += 850;
        res.write(event({ model, choices: [{ delta: { content: "了。" }, finish_reason: "stop" }] }));
        res.end("data: [DONE]\n\n");
        streamEnded = true;
      });
      provider.listen(0, "127.0.0.1");
      await once(provider, "listening");
      t.after(async () => {
        provider.closeAllConnections();
        const closed = once(provider, "close");
        provider.close();
        await closed;
      });
      await discoverUserManagedEndpoint("http://127.0.0.1:" + (provider.address() as AddressInfo).port);
    }
    const [base, candidate] = listUserManagedTargets();
    const id = randomUUID();
    const post = (action: string, data: object) =>
      POST(
        new Request("http://localhost/api/benchmarks/upgrade", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, id, ...data }),
        }),
      );
    const pack = {
      label: "机时截止",
      cases: Array.from({ length: 3 }, (_, i) => ({
        caseId: "t-" + i,
        sourceGroupId: "s-" + i,
        source: "合成短消息",
        scenario: "给熟人回消息",
        prompt: "帮我回消息 " + i,
        stratum: "日常",
      })),
    };
    const freeze = await post("freeze", {
      plan: {
        input: {
          pack,
          baselineId: base.id,
          candidateId: candidate.id,
          rounds: 1,
          seed: "budget",
          mode: "stratified",
          holdoutPercent: 0,
          subset: "all",
          budget: { kind: "minutes", minutes: 0.01, secondsPerCall: 0.01 },
        },
      },
      settings: { changeKind: "model", contextWindow: 4096, thinkingMode: "standard", maxTokens: 64 },
      policy: defaultUpgradePolicy(),
    });
    assert.equal(freeze.status, 200);
    const frozen: UpgradeDetail = await freeze.json();
    assert.equal(frozen.session.plan.totalCalls, 6);
    const run = await post("run", { stage: "evaluation" });
    assert.equal(run.status, 200);
    const live: UpgradeDetail = await run.json();
    const result = live.session.jobs.evaluation!;
    assert.equal(result.status, "completed", result.message);
    assert.match(result.message!, /机时上限/);
    assert.equal(streamEnded, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].model, base.modelDefault);
    assert.ok(calls[0].prompt.includes(frozen.session.plan.selected[0].prompt));
    const reopened: UpgradeDetail = await GET(
      new Request("http://localhost/api/benchmarks/upgrade?id=" + id),
    ).json();
    const saved = reopened.evaluation!;
    assert.deepEqual(saved, live.evaluation);
    assert.equal(saved.personalCaseSnapshot!.length, 3);
    const samples = saved.results.flatMap((g) => g.samples);
    assert.equal(samples.length, 1);
    assert.equal(samples[0].ok, true);
    assert.equal(samples[0].outputText, "收到了。");
    const progress = readBenchmarkProgress(result.runId)!;
    assert.equal(progress.totalSamples, 6);
    assert.equal(progress.completedSamples, 1);
    assert.equal(progress.failedSamples, 0);
    assert.equal((await post("run", { stage: "evaluation" })).status, 200);
    assert.equal(calls.length, 1);

    const { executeBenchmarkRunRequest } = await import("@/features/benchmark/run-execution");
    const { createBenchmarkRunLifecycleRuntime } = await import("@/features/benchmark/run-lifecycle");
    const zeroId = randomUUID(), lifecycle = createBenchmarkRunLifecycleRuntime(zeroId);
    try {
      const {payload} = await executeBenchmarkRunRequest({
        lifecycle, executionBudget:{deadlineMs:budgetTime-1},
        body:{runId:zeroId,benchmarkMode:"prompt",promptSetId:saved.promptSetId,runs:1,
          targetIds:[base.id,candidate.id],maxTokens:64,contextWindow:4096},
      });
      assert.ok(!("error" in payload));
      assert.equal(payload.ok,true);
      assert.match(payload.warning!,/尚未派发/);
      const idle = readBenchmarkProgress(zeroId)!;
      assert.equal(idle.status,"completed");
      assert.equal(idle.completedSamples,0);
      assert.equal(idle.failedSamples,0);
      assert.equal(idle.totalSamples,6);
      assert.equal(calls.length,1);
    } finally { lifecycle.cleanup(); }
  },
);
