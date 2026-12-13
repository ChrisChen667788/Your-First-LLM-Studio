import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, statSync, utimesSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { UpgradeDetail } from "../features/benchmark/upgrade-session";

test(
  "a stopped local run verifies the frozen disk and runtime then resumes only outstanding samples",
  { timeout: 30000 },
  async (t) => {
    const root = mkdtempSync(path.join(tmpdir(), "upgrade-recovery-"));
    const model = path.join(root, "model");
    mkdirSync(model);
    for (const f of ["config.json", "tokenizer_config.json", "model.safetensors"])
      writeFileSync(path.join(model, f), "fixture");
    const models = ["restore-first", "restore-second"];
    let runtime = "engine-1",
      resident = "",
      stopAt = 2,
      failureAt = 0;
    const generated: string[] = [];
    let stop: () => Promise<void> = async () => {};
    const server = createServer(async (req, res) => {
      const end = (value: object) => {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(value));
      };
      if (req.url === "/v1/models")
        return end({
          data: models.map((id) => ({
            id,
            source_path: model,
            repo: model,
            artifact_revision: "immutable-snapshot",
            runtime_fingerprint: runtime,
          })),
        });
      if (req.url === "/health") return end({ status: "ok", loaded_alias: resident || null });
      let text = "";
      for await (const chunk of req) text += chunk;
      const body = JSON.parse(text || "{}");
      if (req.url === "/v1/models/prewarm") {
        resident = body.model;
        return end({ ok: true });
      }
      if (req.url === "/v1/models/release") {
        resident = "";
        return end({ ok: true });
      }
      if (req.url !== "/v1/chat/completions/stream") {
        res.statusCode = 404;
        return end({});
      }
      generated.push(body.model + ":" + body.messages[1].content);
      if (generated.length === stopAt) {
        await stop();
        return end({});
      }
      if (generated.length === failureAt) {
        res.statusCode = 503;
        return end({ detail: "fixture transient" });
      }
      res.setHeader("content-type", "application/x-ndjson");
      res.end(
        JSON.stringify({ type: "delta", delta: "答" }) +
          "\n" +
          JSON.stringify({
            type: "done",
            model: body.model,
            artifact_revision: "immutable-snapshot",
            runtime_fingerprint: runtime,
            effective_context_window: body.context_window,
            effective_thinking_mode: "standard",
            content: "答",
            measurement: { adapter_id: null, adapter_digest: null, input_tokens: 5 },
            finish_reason: "stop",
            usage: { prompt_tokens: 5, completion_tokens: 1 },
          }) +
          "\n",
      );
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const oldBase = process.env.LOCAL_AGENT_BASE_URL,
      oldDir = process.env.LOCAL_AGENT_DATA_DIR;
    process.env.LOCAL_AGENT_BASE_URL = "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/v1";
    process.env.LOCAL_AGENT_DATA_DIR = path.join(root, "data");
    t.after(() => {
      server.closeAllConnections();
      server.close();
      if (oldBase !== undefined) process.env.LOCAL_AGENT_BASE_URL = oldBase;
      else delete process.env.LOCAL_AGENT_BASE_URL;
      if (oldDir !== undefined) process.env.LOCAL_AGENT_DATA_DIR = oldDir;
      else delete process.env.LOCAL_AGENT_DATA_DIR;
      rmSync(root, { recursive: true, force: true });
    });
    const { syncDiscoveredLocalTargetsFromGateway } = await import("../lib/agent/server-targets");
    const { POST } = await import("../app/api/benchmarks/upgrade/route");
    const { defaultUpgradePolicy } = await import("../features/benchmark/upgrade-report");
    await syncDiscoveredLocalTargetsFromGateway();
    const id = randomUUID();
    const post = (action: string, data: object = {}) =>
      POST(
        new Request("http://localhost/api/benchmarks/upgrade", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action, id, ...data }),
        }),
      );
    const pack = {
      label: "测试恢复",
      cases: [1, 2, 3].map((i) => ({
        caseId: "c" + i,
        sourceGroupId: "s" + i,
        source: "夹具",
        scenario: "消息",
        prompt: "回答" + i,
        stratum: "日常",
        critical: false,
      })),
    };
    const settings = {
      changeKind: "model" as const,
      contextWindow: 4096,
      maxTokens: 64,
      thinkingMode: "standard" as const,
    };
    const input = {
      pack,
      baselineId: models[0],
      candidateId: models[1],
      rounds: 1,
      seed: "stop",
      mode: "stratified",
      holdoutPercent: 100,
      subset: "all",
      budget: { kind: "calls", calls: 6 },
    };
    const frozen = await post("freeze", { plan: { input }, settings, policy: defaultUpgradePolicy() });
    assert.equal(frozen.status, 200);
    const detail: UpgradeDetail = await frozen.json();
    assert.ok(detail.session.recovery?.targets.every((t) => t.canReuse));
    const { captureUpgradeRecovery, UpgradeRecoveryConflict } =
      await import("../features/benchmark/upgrade-recovery");
    const { getEvaluationTarget, resolveEvaluationTarget } =
      await import("../features/benchmark/evaluation-targets");
    const targets = models.map((id) => resolveEvaluationTarget(getEvaluationTarget(id)!, "standard"));
    let mounted = true,
      freeBytes = 1e9,
      volumeId = "original";
    const disk = (dir: string) => {
      if (dir === model && !mounted) throw new UpgradeRecoveryConflict("外置卷尚未挂载");
      return { id: volumeId, freeBytes };
    };
    const manifest = () => captureUpgradeRecovery(detail.session.plan, settings, targets, disk);
    const before = manifest();
    mounted = false;
    assert.throws(manifest, /外置卷/);
    mounted = true;
    volumeId = "replacement";
    assert.notEqual(manifest().fingerprint, before.fingerprint);
    volumeId = "original";
    assert.equal(manifest().fingerprint, before.fingerprint);
    freeBytes = 0;
    assert.throws(manifest, /空间不足/);
    stop = async () => {
      assert.equal((await post("stop")).status, 200);
    };
    const first: UpgradeDetail = await (await post("run", { stage: "evaluation" })).json();
    const old = first.session.jobs.evaluation!;
    assert.equal(old.status, "stopped", JSON.stringify(old));
    assert.equal(generated.length, 2);
    const resume = (previousRunId: string) => post("resume", { stage: "evaluation", previousRunId });
    runtime = "changed";
    assert.equal((await resume(old.runId)).status, 409);
    assert.equal(generated.length, 2);
    runtime = "engine-1";
    writeFileSync(path.join(model, "tokenizer_config.json"), "different-template");
    assert.equal((await resume(old.runId)).status, 409);
    writeFileSync(path.join(model, "tokenizer_config.json"), "fixture");
    // Same size, same path, same mtime; content changed in place.
    const weight = path.join(model, "model.safetensors");
    const ts = statSync(weight);
    writeFileSync(weight, "changed");
    utimesSync(weight, ts.atime, ts.mtime);
    assert.equal((await resume(old.runId)).status, 409);
    writeFileSync(weight, "fixture");
    stopAt = 0;
    failureAt = 4;
    const second: UpgradeDetail = await (await resume(old.runId)).json();
    const next = second.session.jobs.evaluation!;
    assert.equal(next.retryable, true);
    assert.notEqual(next.runId, old.runId);
    assert.equal(generated.length, 7, "first successful row restored, remaining five attempted");
    assert.equal(
      second.evaluation!.results.flatMap((g) => g.samples).filter((s) => s.resumedFromCheckpoint).length,
      1,
    );
    const final: UpgradeDetail = await (await resume(next.runId)).json();
    assert.equal(final.session.jobs.evaluation!.retryable, false);
    assert.equal(generated.length, 8, "only one failed row generated on third attempt");
    assert.equal(
      final.evaluation!.results.flatMap((g) => g.samples).filter((s) => s.resumedFromCheckpoint).length,
      5,
    );
    const replay: UpgradeDetail = await (await resume(next.runId)).json();
    assert.equal(replay.evaluation!.id, final.evaluation!.id);
    assert.equal(generated.length, 8);
  },
);
