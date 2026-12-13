import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import type { AgentBenchmarkPromptSet } from "@/lib/agent/types";

const dir = mkdtempSync(path.join(tmpdir(), "five-question-versions-"));
process.env.LOCAL_AGENT_DATA_DIR = dir;
after(() => rmSync(dir, { recursive: true, force: true }));

const url = "http://localhost/api/benchmarks/prompt-sets";
const questions = ["问题一", "问题二", "问题三", "问题四", "问题五"];
const notes = questions.map((_, i) => ({ scenario: "费用", source: "自拟题" + i }));
const legacyFive = {
  id: "previous-personal-slug", label: "已有五题", description: "", prompts: questions, fiveQuestionNotes: notes,
};
writeFileSync(path.join(dir, "benchmark-prompt-sets.json"), JSON.stringify([legacyFive]));

async function save(method: "POST" | "PATCH", body: object) {
  const route = await import("@/app/api/benchmarks/prompt-sets/route");
  const response = await route[method](new Request(url, { method, body: JSON.stringify(body) }));
  const data = await response.json();
  assert.equal(response.status, 200, data.error);
  return data.promptSet as AgentBenchmarkPromptSet;
}

test("personal prompt and annotation edits produce separately runnable versions", async () => {
  const { buildPlan, matchesBenchmarkWorkload } = await import("@/features/benchmark/run-plan");
  const original = await save("POST", { label: "会议", prompts: questions, fiveQuestionNotes: notes });
  const changed = { ...original, prompts: [questions[1], questions[0], ...questions.slice(2)] };
  const version = await save("PATCH", changed);
  assert.notEqual(version.id, original.id);
  assert.deepEqual(await save("PATCH", changed), version);

  const annotationEdit = await save("PATCH", {
    ...version, fiveQuestionNotes: notes.map((note, i) => i === 0 ? { ...note, source: "人工修订" } : note),
  });
  assert.notEqual(annotationEdit.id, version.id);
  for (const set of [original, version, annotationEdit]) {
    const plan = buildPlan({ promptSetId: set.id }, 1);
    assert.ok(!("error" in plan));
    assert.equal(plan.promptSetId, set.id);
    assert.deepEqual(plan.items.map((item) => item.prompt), set.prompts);
    assert.ok(plan.items.every((item) => item.workloadId === set.id));
    for (const candidate of [original, version, annotationEdit]) {
      assert.equal(matchesBenchmarkWorkload({ ...plan, promptSetId: candidate.id }, plan), candidate.id === set.id);
    }
  }
  const route = await import("@/app/api/benchmarks/prompt-sets/route");
  const { promptSets } = await (await route.GET()).json() as { promptSets: AgentBenchmarkPromptSet[] };
  for (const set of [original, version, annotationEdit]) {
    assert.deepEqual(promptSets.filter((row) => row.id === set.id), [set]);
  }
});

test("parallel edits of an existing unversioned personal set leave its ID bound to the old questions", async () => {
  const { getManagedBenchmarkPromptSet } = await import("@/lib/agent/benchmark-prompt-set-store");
  assert.deepEqual(getManagedBenchmarkPromptSet(legacyFive.id), legacyFive);
  const variants = await Promise.all(["变体 A", "变体 B"].map((prompt) => save("PATCH", {
    ...legacyFive, prompts: [prompt, ...questions.slice(1)],
  })));
  assert.equal(new Set([legacyFive.id, ...variants.map((set) => set.id)]).size, 3);
  for (const set of [legacyFive, ...variants]) {
    assert.deepEqual(getManagedBenchmarkPromptSet(set.id), set);
  }
});

test("the legacy editor can rename a personal set but cannot overwrite its questions", async () => {
  const route = await import("@/app/api/admin/benchmark/prompt-sets/route");
  const original = await save("POST", { label: "历史编辑器", prompts: questions, fiveQuestionNotes: notes });
  const renamed = await save("PATCH", { id: original.id, label: "新名称", prompts: original.prompts });
  assert.equal(renamed.id, original.id);
  assert.deepEqual(renamed.fiveQuestionNotes, notes);
  const response = await route.PATCH(new Request(url, {
    method: "PATCH", body: JSON.stringify({ id: original.id, label: "新名称", prompts: ["另一题"] }),
  }));
  assert.equal(response.status, 400);
  const { getManagedBenchmarkPromptSet } = await import("@/lib/agent/benchmark-prompt-set-store");
  assert.deepEqual(getManagedBenchmarkPromptSet(original.id), renamed);
});

test("untagged prompt sets still support in-place edits; converting one keeps the old set", async () => {
  const plain = await save("POST", { id: "legacy-custom", label: "旧提示集", prompts: ["旧题"] });
  const edit = await save("PATCH", { ...plain, prompts: ["普通编辑"] });
  assert.equal(edit.id, plain.id);
  const personal = await save("PATCH", { ...edit, prompts: questions, fiveQuestionNotes: notes });
  assert.notEqual(personal.id, plain.id);
  const { getManagedBenchmarkPromptSet } = await import("@/lib/agent/benchmark-prompt-set-store");
  assert.deepEqual(getManagedBenchmarkPromptSet(plain.id), edit);
});

test("deletion removes the personal questions and prevents a different set taking their history ID", async () => {
  const route = await import("@/app/api/benchmarks/prompt-sets/route");
  const personal = await save("POST", { label: "删除后重建", prompts: questions, fiveQuestionNotes: notes });
  assert.equal((await route.DELETE(new Request(url + "?id=" + encodeURIComponent(personal.id)))).status, 200);
  const replacement = await save("POST", { id: personal.id, label: personal.label, prompts: ["另一组新题"] });
  assert.notEqual(replacement.id, personal.id);
  const { getManagedBenchmarkPromptSet } = await import("@/lib/agent/benchmark-prompt-set-store");
  assert.equal(getManagedBenchmarkPromptSet(personal.id), null);
  assert.equal((await route.DELETE(new Request(url + "?id=" + encodeURIComponent(personal.id)))).status, 404);
});

test("five-question validation checks the submitted rows before removing empty prompts", async () => {
  const route = await import("@/app/api/benchmarks/prompt-sets/route");
  for (const prompts of [[...questions, ""], [123, ...questions.slice(1)]]) {
    const response = await route.POST(new Request(url, {
      method: "POST", body: JSON.stringify({ label: "无效题集", prompts, fiveQuestionNotes: notes }),
    }));
    assert.equal(response.status, 400);
  }
});
