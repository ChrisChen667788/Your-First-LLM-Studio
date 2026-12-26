import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { upgradeReportFixture } from "./fixtures/upgrade-report";
import {
  alignPublicItems,
  csvRecords,
  drawPublicItems,
  indexShard,
  samplePublicPacks,
} from "@/features/benchmark/public-adapter";
import { publicShards, publicSubjects, searchPublicCatalog, sourceUrl } from "@/features/benchmark/public-catalog";
import { publicInstruction, timingProbe } from "@/features/benchmark/public-instructions";
import { readPublicRecipe } from "@/features/benchmark/public-recipe";
import { normalizeChoiceRule, scoreChoice, replayChoice } from "@/lib/agent/benchmark-choice";
import { parseUpgradePack, rebuildUpgradePlan } from "@/features/benchmark/upgrade-planner";
import { buildUpgradeReport, buildUpgradePairs, defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import { exportUpgradePackage, inspectPackage, replayPrivate } from "@/features/benchmark/upgrade-portable";
import type { UpgradeDetail } from "@/features/benchmark/upgrade-session";
import type { ChoiceRule } from "@/lib/agent/types";

const ja = publicShards.find((x) => x.id === "mmmlu-ja")!;
const rule: ChoiceRule = {
  version: "choice-v1",
  answer: "B",
  locale: "ja",
  shardId: ja.id,
  itemKey: "mmmlu.marketing.158",
};
const header = ",Question,A,B,C,D,Answer,Subject";
function fixture(t: ReturnType<typeof flow>, id: string, rows: string[], invalid = 0) {
  const ref = publicShards.find((x) => x.id === id)!;
  const data = ref.family === "mmmlu" ? [header, ...rows].join("\r\n") : rows.join("\n");
  const path = join(t, id);
  writeFileSync(path, data);
  return {
    path,
    shard: {
      ...ref,
      invalid,
      rows: rows.length,
      bytes: Buffer.byteLength(data),
      sha256: createHash("sha256").update(data).digest("hex"),
    },
  };
}
function flow(t: { after: (fn: () => void) => void }) {
  const path = mkdtempSync(join(tmpdir(), "studio-test-"));
  t.after(() => rmSync(path, { force: true, recursive: true }));
  return path;
}

test("search accepts native names, repository, normalized accents, script and exact codes", () => {
  const ids = (query: string) => searchPublicCatalog({ query }).map((x) => x.id);
  assert.deepEqual(ids("ja"), ids("Japanese"));
  assert.deepEqual(ids("日本語"), ids("ja"));
  assert.deepEqual(ids("zh-Hant"), ["belebele-zh-hant"]);
  assert.deepEqual(ids("espanol"), ids("Español"));
  assert.deepEqual(ids(sourceUrl(ja)), [ja.id]);
  assert.equal(ids("openai/MMMLU").length, 14);
  assert.equal(ids("https://unknown.invalid/example").length, 0);
  assert.equal(searchPublicCatalog({ query: "ja", installed: [ja.id] }).length, 1);
  assert.equal(new Set(publicShards.map((x) => x.id)).size, publicShards.length);
  assert.equal(publicSubjects.length, 57);
  for (const s of publicShards) {
    assert.match(s.sha256, /^[0-9a-f]{64}$/);
    assert.match(s.revision, /^[a-f0-9]{40}$/);
    assert.match(publicInstruction(s.locale), /A.+D/);
  }
});

test("CSV decodes BOM, escaped quotes, embedded newlines and rejects column drift", async (t) => {
  async function* lines(a: string[]) {
    yield* a;
  }
  async function parse(rows: string[]) {
    const values = [];
    for await (const row of csvRecords(lines(rows))) values.push(row);
    return values;
  }
  assert.deepEqual(await parse(['\ufeff,"say ""Hello,', 'world!""",B']), [["", 'say "Hello,\nworld!"', "B"]]);
  await assert.rejects(parse(['a,"bad']));
  await assert.rejects(parse(['a,"bad"x']));
  const dir = flow(t);
  await assert.rejects(indexShard(fixture(dir, ja.id, ["invalid,record"])));
  await assert.rejects(indexShard(fixture(dir, ja.id, ["1,X,a,b,c,d,E,marketing"])));
  await assert.rejects(
    indexShard(fixture(dir, ja.id, ["1,X,a,b,c,d,C,marketing", "1,Y,a,b,c,d,A,marketing"])),
    /Duplicate/,
  );
});

test("MMMLU filters missing fields and answer conflicts by key before drawing, preserves monolingual labels", async (t) => {
  const dir = flow(t);
  const left = fixture(dir, ja.id, [
    "158,  first,a,b,c,d,A,marketing",
    "2,second,a,b,c,d,B,marketing",
    "3,third,a,b,c,d,C,marketing",
    "4,fourth,a,b,c,d,D,marketing",
  ]);
  const right = fixture(
    dir,
    "mmmlu-es-419",
    [
      "3,tres,a,b,c,,C,marketing",
      "2,dos,a,b,c,d,C,marketing",
      "158,uno,a,b,c,d,A,marketing",
      "5,otro,a,b,c,d,B,marketing",
    ],
    1,
  );
  const matched = await samplePublicPacks([left, right], { count: 1, seed: "46", subject: "marketing" });
  assert.deepEqual(matched.sampling, { available: 1, incomplete: 1, conflicts: 1, missing: 2 });
  assert.equal(matched.cases[0].prompt.startsWith("first"), true);
  assert.deepEqual(
    matched.cases.map((x) => x.choiceRule?.itemKey),
    [rule.itemKey, rule.itemKey],
  );
  assert.equal((await samplePublicPacks([right], { count: 3, seed: "a" })).cases.length, 3);
  await assert.rejects(samplePublicPacks([left, right], { count: 2, seed: "a" }), /exceeds/);
  await assert.rejects(samplePublicPacks([left, left], { count: 2, seed: "a" }));
  writeFileSync(left.path, [header, "2,X,a,b,c,d,C,marketing"].join("\n"));
  await assert.rejects(indexShard(left), /changed/);
});

test("the known SW/YO subject suffixes map to the canonical subject only for the relevant file", async (t) => {
  const root = flow(t),
    r = "1,Q,a,b,c,d,C,college_mathematics_test.csv_sw-KE.csv";
  const i = await indexShard(fixture(root, "mmmlu-sw", [r]));
  assert(i.items.has("mmmlu.college_mathematics.1"));
  await assert.rejects(indexShard(fixture(root, ja.id, [r])));
});

test("Belebele joins reordered translations and takes one question per passage before repeats", async (t) => {
  const root = flow(t);
  const rows = (dialect: string) =>
    ["a", "a", "b", "c"].map((link, i) =>
      JSON.stringify({
        link,
        question_number: String(i + 1),
        dialect,
        flores_passage: "passage",
        question: "q" + i,
        mc_answer1: "A",
        mc_answer2: "B",
        mc_answer3: "C",
        mc_answer4: "D",
        correct_answer_num: String(i + 1),
      }),
    );
  const a = fixture(root, "belebele-en", rows("eng_Latn")),
    b = fixture(root, "belebele-ja", rows("jpn_Jpan").reverse());
  const indices = await Promise.all([a, b].map(indexShard));
  const keys = drawPublicItems(alignPublicItems(indices).pool, 3, "seed");
  assert.deepEqual(keys, drawPublicItems(alignPublicItems(indices.reverse()).pool, 3, "seed"));
  const pack = await samplePublicPacks([a, b], { count: 3, seed: "seed" });
  assert.equal(new Set(pack.cases.map((c) => c.sourceGroupId)).size, 3);
  assert.equal(pack.cases[0].choiceRule?.answer, pack.cases[1].choiceRule?.answer);
  assert.equal(pack.cases.length, 6);
  const input = {
    pack,
    baselineId: "a",
    candidateId: "b",
    rounds: 1,
    holdoutPercent: 100,
    mode: "stratified",
    subset: "all",
    budget: { kind: "calls", calls: 12 },
    seed: "second",
  };
  const plan = rebuildUpgradePlan({ input });
  assert.equal(plan.totalCalls, 12);
  assert.equal(plan.sourceCount, 3);
  assert.deepEqual(
    plan.selected.map((x) => x.caseId),
    pack.cases.map((x) => x.caseId),
  );
  assert(plan.selected.every((x) => x.partition === "development"));
  assert.throws(() => rebuildUpgradePlan({ input: { ...input, budget: { kind: "calls", calls: 10 } } }));
  assert(!timingProbe(plan.selected).includes("passage"));
  assert(!timingProbe(plan.selected).includes("spring"));
  assert.throws(() =>
    parseUpgradePack({ label: "two", cases: [{ ...pack.cases[0], jsonRule: { version: 1, fields: [] } }] }),
  );
});

test("choice-v1 folds only option letter width/case and never passes clipped answers", () => {
  for (const s of ["B", " b ", "Ｂ", "ｂ"]) assert.equal(scoreChoice(s, rule, "x").passed, true);
  for (const s of ["B or C", "B.", "B\u200b", "Answer: B", "B\nA", "Ⓑ", "", "A"])
    assert.equal(scoreChoice(s, rule, "x").passed, false);
  for (const key of ["locale", "version", "itemKey", "shardId", "answer"]) {
    assert.throws(() => normalizeChoiceRule({ ...rule, [key]: " / " }));
  }
  const sample = upgradeReportFixture(1).log.results[0].samples[0];
  assert.equal(replayChoice({ ...sample, outputText: "B", finishReason: "length" }, rule, "x").passed, null);
  assert.equal(replayChoice({ ...sample, outputText: "B", outputTruncated: true }, rule, "x").passed, null);
});

test("public selections cannot contain custom addresses, model identifiers, duplicate keys or unknown revisions", () => {
  const x = {
    format: "first-llm-studio/public-selection/1",
    protocol: "choice-v1",
    files: [{ id: ja.id, sha256: ja.sha256 }],
    items: [[0, rule.itemKey]],
    subject: "marketing",
    fingerprint: "0".repeat(64),
  };
  assert.equal(readPublicRecipe(x).files[0].id, ja.id);
  for (const patch of [
    { url: "file:///x" },
    { model: "A" },
    { subject: "virology" },
    { items: [...x.items, ...x.items] },
    { items: [[1, rule.itemKey]] },
    { files: [{ id: ja.id, sha256: "f".repeat(64) }] },
  ])
    assert.throws(() => readPublicRecipe({ ...x, ...patch }));
});

function choiceInput() {
  const x = upgradeReportFixture(1);
  const row = x.log.personalCaseSnapshot![0];
  delete row.jsonRule;
  row.choiceRule = { ...rule };
  x.cases[0] = { ...x.cases[0], holdout: false, choiceRule: { ...rule }, source: row.source };
  for (const g of x.log.results) {
    const sample = g.samples[0];
    sample.outputText = g.targetId === "old" ? "A" : "B";
    Object.assign(sample, scoreChoice(sample.outputText, rule, row.itemId));
  }
  return x;
}
test("changing frozen source, gold or answer text invalidates comparisons, even with a generous policy", () => {
  const x = choiceInput();
  assert.equal(buildUpgradePairs(x)[0].sameCase, true);
  const policy = { ...defaultUpgradePolicy(), requireHoldout: false, minSources: 1 };
  const report = buildUpgradeReport(x, policy, []);
  assert.equal(report.scenarios[0].verdict, "insufficient");
  assert.equal(report.scenarios[0].decidingIds.length, 0);
  const changed = structuredClone(x);
  changed.log.personalCaseSnapshot![0].choiceRule!.answer = "A";
  assert(!buildUpgradePairs(changed)[0].sameCase);
  x.log.results[0].samples[0].outputText = "B";
  assert(!buildUpgradePairs(x)[0].baselineVerified);
  x.cases[0].source = "other";
  assert(!buildUpgradePairs(x)[0].sameCase);
});

test("private archive recomputes choices without inference, while receipt and summary never include prompts", () => {
  const { log, cases } = choiceInput();
  const plan = rebuildUpgradePlan({
    input: {
      pack: { label: "private", cases },
      baselineId: "old",
      candidateId: "new",
      rounds: 1,
      seed: "x",
      mode: "quick",
      holdoutPercent: 0,
      subset: "all",
      budget: { kind: "calls", calls: 2 },
    },
  });
  const detail: UpgradeDetail = {
    pilot: null,
    progress: null,
    evaluation: log,
    session: {
      id: "session",
      createdAt: "now",
      settings: { changeKind: "model", contextWindow: 4096, maxTokens: 128, thinkingMode: "standard" },
      identities: [log.results[0].modelIdentity!, log.results[1].modelIdentity!],
      plan,
      policy: defaultUpgradePolicy(),
      votes: [],
      revisions: [],
      jobs: {},
    },
  };
  for (const kind of ["summary", "receipt", "private"] as const) {
    const data = inspectPackage(exportUpgradePackage(detail, kind));
    if (data.kind === "private") {
      const view = replayPrivate(data.data);
      assert.equal(view.rescored, 2);
      assert.equal(view.inferenceCalls, 0);
      assert.equal(view.report.scenarios[0].verdict, "insufficient");
    } else assert(!JSON.stringify(data).includes(cases[0].prompt));
  }
});
