import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { getPersonalCases, UNASSIGNED_LEGACY_SOURCE_GROUP } from "@/lib/agent/benchmark-personal-cases";
import type { AgentBenchmarkPromptSet, BenchmarkPersonalCase } from "@/lib/agent/types";

const directory = mkdtempSync(path.join(tmpdir(), "personal-task-pack-"));
process.env.LOCAL_AGENT_DATA_DIR = directory;
after(() => rmSync(directory, { recursive: true, force: true }));

async function request(method: "POST" | "PATCH", body: object, admin = false) {
  const route = admin
    ? await import("@/app/api/admin/benchmark/prompt-sets/route")
    : await import("@/app/api/benchmarks/prompt-sets/route");
  return route[method](new Request("http://localhost/api/benchmarks/prompt-sets", {
    method, body: JSON.stringify(body),
  }));
}

async function save(method: "POST" | "PATCH", body: object, admin = false): Promise<AgentBenchmarkPromptSet> {
  const response = await request(method, body, admin);
  const result = await response.json();
  assert.equal(response.status, 200, result.error);
  return result.promptSet;
}

function row(index: number): BenchmarkPersonalCase {
  return {
    caseId: "case-" + index, sourceGroupId: "source-" + index, prompt: "提取总金额。",
    source: "材料 " + index, scenario: "中文抽取",
  };
}

function pack(cases: BenchmarkPersonalCase[], label: string) {
  return { label, prompts: cases.map((item) => item.prompt), personalCases: cases };
}

test("1, 5 and 12 personal cases round trip with separate identities for identical questions", async () => {
  const { getManagedBenchmarkPromptSet } = await import("@/lib/agent/benchmark-prompt-set-store");
  for (const length of [1, 5, 12]) {
    const cases = Array.from({ length }, (_, idx) => row(idx));
    const body = pack(cases, "任务包 " + length);
    const saved = await save("POST", body);
    assert.deepEqual(getPersonalCases(saved), cases);
    assert.deepEqual(saved.prompts, body.prompts);
    assert.deepEqual(await save("POST", body), saved);
    assert.deepEqual(getManagedBenchmarkPromptSet(saved.id), saved);
  }
});

test("reorder, removal, addition and forks preserve case IDs and prior runnable versions", async () => {
  const { getManagedBenchmarkPromptSet } = await import("@/lib/agent/benchmark-prompt-set-store");
  const a = row(3), b = row(4), c = row(5);
  b.sourceGroupId = a.sourceGroupId;
  a.concern = { kind: "observed", note: "丢失单位" };
  b.concern = { kind: "anticipated", note: "重复计算" };
  const original = await save("POST", pack([a, b], "归档"));
  const reordered = { id: original.id, ...pack([b, a], original.label) };
  const [reversed, fork] = await Promise.all([
    save("PATCH", reordered), save("PATCH", { id: original.id, ...pack([b, c], original.label) }, true),
  ]);
  assert.equal(new Set([original.id, reversed.id, fork.id]).size, 3);
  assert.deepEqual(await save("PATCH", reordered), reversed);
  for (const [version, cases] of [[original, [a, b]], [reversed, [b, a]], [fork, [b, c]]] as const) {
    assert.deepEqual(getPersonalCases(getManagedBenchmarkPromptSet(version.id)!), cases);
  }
  const revised = await save("PATCH", { id: reversed.id, ...pack([{ ...b, prompt: "新题文" }, a], original.label) });
  assert.notEqual(revised.id, reversed.id);
  assert.equal(revised.personalCases![0].caseId, b.caseId);
  const renamed = await save("PATCH", { id: original.id, label: "新版标题", prompts: original.prompts }, true);
  assert.equal(renamed.id, original.id);
  assert.deepEqual(renamed.personalCases, [a, b]);
  assert.equal((await request("PATCH", { id: original.id, label: "损坏", prompts: [a.prompt] })).status, 400);
});

test("legacy five-question sets can be reopened and extended without inventing known source groups", async () => {
  const { getManagedBenchmarkPromptSet } = await import("@/lib/agent/benchmark-prompt-set-store");
  const prompts = Array.from({ length: 5 }, (_, i) => "旧题目" + i);
  const fiveQuestionNotes = prompts.map(() => ({ scenario: "聊天", source: "自拟" }));
  const old = await save("POST", { label: "旧五题", prompts, fiveQuestionNotes });
  const cases = getPersonalCases(old)!;
  assert.deepEqual(cases.map((item) => item.caseId), prompts.map((_, i) => old.id + ":" + (i + 1)));
  assert.ok(cases.every((item) => item.sourceGroupId === UNASSIGNED_LEGACY_SOURCE_GROUP));
  assert.deepEqual(await save("PATCH", { id: old.id, ...pack(cases, old.label) }), old);
  const added = await save("PATCH", { id: old.id, ...pack([...cases, row(6)], old.label) });
  assert.notEqual(added.id, old.id);
  assert.deepEqual(added.personalCases!.slice(0, 5), cases);
  assert.deepEqual(getManagedBenchmarkPromptSet(old.id), old);
  const ordinary = await save("POST", { label: "普通提示", prompts: ["同题", "同题"] });
  assert.equal(getPersonalCases(ordinary), undefined);
  assert.deepEqual(ordinary.prompts, ["同题"]);
});

test("invalid case metadata, duplicate IDs, mismatched or mixed representations are rejected", async () => {
  const valid = row(1);
  const base = pack([valid], "验证");
  for (const edit of [
    { personalCases: null }, { personalCases: [] }, { personalCases: [null] },
    { prompts: [valid.prompt, valid.prompt], personalCases: [valid, valid] },
    { prompts: [] }, { prompts: ["另一道题"] }, { prompts: [88] },
    { personalCases: [{ ...valid, caseId: " " }] }, { personalCases: [{ ...valid, sourceGroupId: null }] },
    { personalCases: [{ ...valid, scenario: 3 }] }, { personalCases: [{ ...valid, source: "" }] },
    { personalCases: [{ ...valid, concern: { kind: "observed", note: " " } }] },
    { fiveQuestionNotes: [] },
  ]) {
    assert.equal((await request("POST", { ...base, ...edit })).status, 400, JSON.stringify(edit));
  }
});
