import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { upgradeReportFixture } from "./fixtures/upgrade-report";
import { scoreChoice } from "@/lib/agent/benchmark-choice";
import { publicShards, publicSource } from "@/features/benchmark/public-catalog";

const dir = mkdtempSync(path.join(tmpdir(), "decision-history-"));
process.env.LOCAL_AGENT_DATA_DIR = dir;
after(() => rmSync(dir, {recursive: true, force: true}));

test("replay frozen choice answers, reject incomplete records and restrict revisions to identical material", async () => {
  const { appendBenchmarkLog } = await import("@/lib/agent/log-store");
  const { createManagedBenchmarkPromptSet } = await import("@/lib/agent/benchmark-prompt-set-store");
  const { readBenchmarkAnswerPage } = await import("@/features/benchmark/history-application");
  const x = upgradeReportFixture(5);
  const shard = publicShards.find(s => s.id === "belebele-ja")!;
  for (const [i, snap] of x.log.personalCaseSnapshot!.entries()) {
    delete snap.jsonRule;
    snap.caseId = shard.id + ":" + i;
    snap.source = publicSource(shard);
    snap.choiceRule = { version: "choice-v1", locale: shard.locale, shardId: shard.id, itemKey: String(i), answer: "A" };
    for (const group of x.log.results) {
      const outputText = i === 0 ? "B" : "Ａ";
      Object.assign(group.samples[i], {outputText}, scoreChoice(outputText, snap.choiceRule, snap.itemId));
    }
  }
  const samples = x.log.results[1].samples;
  samples[1].finishReason = "length";
  samples[2].evaluation!.status = "error";
  samples[3].outputText = "tampered";
  samples[4].dispatched = false;
  appendBenchmarkLog(x.log);
  const page = readBenchmarkAnswerPage(x.log.id,0)!;
  assert.equal(page.results[0].samples[0].rescore?.passed,false);
  assert.equal(page.results[0].samples[1].rescore?.passed,true);
  for (const s of page.results[1].samples.slice(1)) {
    assert.equal(s.rescore?.evaluation?.status,"unavailable");
    assert.equal(s.rescore?.passed,null);
  }
  const revision = structuredClone(x.log.personalCaseSnapshot!);
  revision[0].choiceRule!.answer = "B";
  revision[1].choiceRule!.locale = "de";
  revision[2].source = "different";
  revision[3].sourceGroupId = "other";
  revision[4].prompt += "changed";
  const set = createManagedBenchmarkPromptSet({ label: "answer revision", prompts:revision.map(q=>q.prompt), personalCases:revision });
  const next = readBenchmarkAnswerPage(x.log.id,0,set.id)!;
  assert.equal(next.results[0].samples[0].passed,false);
  assert.equal(next.results[0].samples[0].rescore?.passed,true);
  for (const sample of next.results[0].samples.slice(1)) assert.equal(sample.rescore, undefined);
  assert.deepEqual(readBenchmarkAnswerPage(x.log.id,0),page);
});
