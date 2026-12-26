import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { AgentFineTuneOperation } from "@/lib/agent/types";

test("Fine-tune POST operations persist their generated artifacts and select the mounted evaluation target", async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "finetune-operation-route-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  process.env.LOCAL_AGENT_DATA_DIR = root;
  process.env.LOCAL_AGENT_BASE_URL = "http://127.0.0.1:4000/v1";
  const requestedModels: string[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (url: string, init?: RequestInit) => {
      if (url.endsWith("/health")) return Response.json({ ok: true });
      if (url.endsWith("/models")) return Response.json({ data: [] });
      assert.ok(url.endsWith("/chat/completions"));
      const { model, messages } = JSON.parse(String(init?.body));
      requestedModels.push(model);
      const prompt = messages.at(-1)?.content || "";
      if (prompt.includes("failed row") || prompt.includes("Example 2:")) {
        return Response.json({ error: "fixture row failure" }, { status: 400 });
      }
      return Response.json({
        choices: [
          {
            message: { role: "assistant", content: "fixture answer" },
            finish_reason: "stop",
          },
        ],
      });
    },
  );
  const { POST } = await import("@/app/api/finetune/route");
  const { getJobPaths, updateStoredJobs } =
    await import("@/lib/finetune/repository");
  async function post(body: Record<string, unknown>) {
    const result = await POST(
      new Request("http://localhost/api/finetune", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    );
    const payload = await result.json();
    assert.equal(result.status, 200, payload.error);
    return payload;
  }
  async function operation(
    body: Record<string, unknown>,
  ): Promise<AgentFineTuneOperation> {
    const payload = await post(body);
    const result: AgentFineTuneOperation = payload.operation;
    const persisted = payload.summary.operations.find(
      (item: AgentFineTuneOperation) => item.id === result.id,
    );
    assert.deepEqual(persisted, result);
    for (const artifact of result.artifacts) {
      assert.equal(artifact.sizeBytes, statSync(artifact.filePath).size);
    }
    return result;
  }
  const sourcePath = path.join(root, "source.jsonl");
  writeFileSync(
    sourcePath,
    ["first row", "failed row"]
      .map((instruction) =>
        JSON.stringify({ instruction, output: "fixture answer" }),
      )
      .join("\n"),
  );
  const { dataset, summary } = await post({
    action: "save-dataset",
    sourcePath,
    label: "fixture",
    format: "instruction-jsonl",
  });
  const teacherTargetId = "local-qwen35-0.8b-4bit";
  assert.ok(
    summary.localTargets.some(
      (target: { id: string }) => target.id === teacherTargetId,
    ),
  );
  const { recipe } = await post({
    action: "save-recipe",
    label: "fixture",
    datasetId: dataset.id,
    adapterName: "fixture",
    baseTargetId: teacherTargetId,
  });
  const id = "ft-job-route-fixture";
  const adapterId = `adapter:${id}`;
  const paths = getJobPaths(id);
  mkdirSync(paths.outputDir, { recursive: true });
  writeFileSync(
    path.join(paths.outputDir, "adapters.safetensors"),
    "test-weights",
  );
  writeFileSync(path.join(paths.outputDir, "adapter_config.json"), "{}");
  const now = new Date().toISOString();
  updateStoredJobs(() => [
    {
      id,
      adapterName: "fixture",
      recipeId: recipe.id,
      datasetId: dataset.id,
      status: "completed",
      createdAt: now,
      updatedAt: now,
      ...paths,
    },
  ]);
  const evaluation = await operation({
    action: "run-evaluation",
    datasetId: dataset.id,
    adapterId,
    metrics: ["exact-match"],
    savePredictions: true,
  });
  assert.equal(evaluation.metrics?.exactMatchRate, 1);
  assert.equal(evaluation.metrics?.failedSampleCount, 1);
  const predictions = readFileSync(
    path.join(evaluation.outputDir, "predictions.jsonl"),
    "utf8",
  )
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.ok(predictions[0].targetId.startsWith("local-ft-"));
  assert.equal(predictions[0].targetId, requestedModels[0]);
  assert.ok(predictions[1].error);
  const privateRun = await operation({
    action: "run-evaluation",
    datasetId: dataset.id,
    adapterId,
  });
  assert.equal(privateRun.artifacts.length, 2);
  assert.equal(
    existsSync(path.join(privateRun.outputDir, "predictions.jsonl")),
    false,
  );
  const chat = await operation({
    action: "run-chat-adapter",
    adapterId,
    prompt: "fixture prompt",
  });
  const transcript = JSON.parse(
    readFileSync(
      path.join(chat.outputDir, "adapter-chat-transcript.json"),
      "utf8",
    ),
  );
  assert.equal(transcript.messages.at(-1).content, "fixture answer");
  assert.equal(transcript.provider.targetId, predictions[0].targetId);
  const distilled = await operation({
    action: "run-distillation",
    teacherTargetId,
    sampleCount: 2,
  });
  assert.equal(distilled.metrics?.sampleCount, 1);
  assert.equal(distilled.metrics?.failedSampleCount, 1);
  const exported = await operation({
    action: "run-export-adapter",
    adapterId,
    includeDatasetCard: true,
  });
  assert.equal(exported.metadata?.packageReadBackVerified, true);
  assert.ok(
    exported.artifacts.some((artifact) => artifact.label === "Dataset card"),
  );
});
