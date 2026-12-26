import assert from "node:assert/strict";
import test from "node:test";
import {
  parseUpgradePack,
  rebuildUpgradePlan,
  type UpgradePlanInput,
} from "@/features/benchmark/upgrade-planner";
import { upgradePlannerPresets } from "@/features/benchmark/upgrade-planner-presets";
import { readPersonalImport } from "@/features/benchmark/upgrade-import";

const bank = Array.from({ length: 24 }, (_, i) => ({
  caseId: "q" + i,
  sourceGroupId: "receipt-" + Math.floor(i / 2),
  prompt: "材料 " + i,
  source: "收据 " + Math.floor(i / 2),
  scenario: "抽取",
  stratum: i < 19 ? "日常" : "边界",
  critical: false,
}));
const original: UpgradePlanInput = {
  pack: { label: "混合材料", cases: bank },
  baselineId: "Q4",
  candidateId: "Q5",
  rounds: 2,
  seed: "first",
  mode: "stratified",
  holdoutPercent: 25,
  subset: "all",
  budget: { kind: "calls", calls: 96 },
};
const plan = (changes: Partial<UpgradePlanInput> = {}) =>
  rebuildUpgradePlan({ input: { ...original, ...changes } });

test("a relabelled failure is sent once with its original source, without collapsing other tasks", () => {
  const scope = { projectId: "甲", lineageId: "账单" };
  const imported = readPersonalImport("整理账单\t抽取\t新名", "lines");
  const item = { ...imported.cases[0], caseId: "old", sourceGroupId: "旧组", source: "原始账单" };
  const entry = { id: "old-failure", active: true, item, scope };
  const input = { ...original, pack: { ...imported, scope }, holdoutPercent: 100 };
  const single = rebuildUpgradePlan({ input }, [entry]);
  assert.equal(single.totalCalls, 4);
  assert.deepEqual(single.input.reviewedSources, ["旧组"]);
  assert.deepEqual(single.selected, [{
    ...item, caseId: "local-1", critical: true, regressionId: entry.id, partition: "development",
  }]);
  assert.deepEqual(rebuildUpgradePlan(single, [entry]), single);
  const cases = [
    ...imported.cases,
    { ...item, caseId: "distinct-scene", scenario: "翻译" },
    { ...item, caseId: "distinct-rule", jsonRule: { version: 1, fields: [] } },
    { ...item, caseId: "from-alias", sourceGroupId: "新名", prompt: "检查流水" },
  ];
  const mixed = rebuildUpgradePlan({ input: { ...input, pack: { ...input.pack, cases } } }, [entry]);
  assert.equal(mixed.selected.length, 4);
  assert.equal(mixed.selected.filter(row => row.regressionId).length, 1);
  assert.ok(mixed.selected.every(row => row.partition === "development"));
  const duplicate = { ...entry, id: "other", item: { ...item, sourceGroupId: "别名" } };
  assert.throws(() => rebuildUpgradePlan({ input }, [entry, duplicate]), /只启用一条/);
  assert.throws(() => rebuildUpgradePlan({ input: { ...input, pack: { ...input.pack,
    cases: [...imported.cases, item] } } }, [entry]), /合并重复题/);
});

test("ungrouped paste stays in development and contributes no fresh or reviewed source", () => {
  const pack = readPersonalImport("回复会议邀请\n整理记录", "lines");
  const all = plan({ pack, holdoutPercent: 100 });
  assert.equal(all.sourceCount, 0);
  assert.ok(all.selected.every(row => row.partition === "development"));
  assert.throws(() => plan({ pack, holdoutPercent: 100, subset: "holdout" }), /没有可运行/);
  const mixed = rebuildUpgradePlan({ input: { ...original, holdoutPercent: 100,
    pack: { ...pack, cases: [...pack.cases, bank[0]] } } }, [], [pack.cases[0].sourceGroupId]);
  assert.equal(mixed.input.reviewedSources, undefined);
  assert.equal(mixed.sourceCount, 1);
  assert.deepEqual(mixed.selected.filter(row => row.partition === "holdout").map(row => row.caseId), ["q0"]);
});

test("material exposure spans series in a project, while old prompt replay requires the exact lineage", () => {
  const scope = {projectId:"私有甲",lineageId:"业务收据"};
  const item = {...bank[0],prompt:"不应发往其他任务的原题"};
  const input = {...original,pack:{...original.pack,scope},holdoutPercent:100};
  const catalog = [{id:"reg-1",active:true,item,scope}];
  for (const other of [undefined,{...scope,projectId:"私有乙"}]) {
    const next = rebuildUpgradePlan({input:{...input,pack:{...input.pack,scope:other}}}, catalog);
    assert.ok(next.population.every(row=>!row.regressionId && row.partition==="holdout"));
  }
  for (const active of [true, false]) {
    const pack = {...input.pack,scope:{...scope,lineageId:"同场景不同任务"}};
    const other = rebuildUpgradePlan({input:{...input,pack}}, [{...catalog[0],active}]);
    assert.ok(other.population.every(row=>!row.regressionId && row.prompt!==item.prompt));
    assert.deepEqual(other.input.reviewedSources,[item.sourceGroupId]);
    const renamed = {...item,caseId:"renamed",sourceGroupId:"renamed"};
    const repeat = rebuildUpgradePlan({input:{...input,pack:{...pack,cases:[renamed]}}}, [{...catalog[0],active}]);
    assert.deepEqual(repeat.input.reviewedSources,["renamed"]);
    assert.equal(repeat.population[0].partition,"development");
    assert.equal(repeat.population[0].regressionId,undefined);
  }
  const next = rebuildUpgradePlan({input},catalog);
  assert.equal(next.selected.filter(row=>row.regressionId).length,1);
  assert.ok(next.selected.filter(row=>row.sourceGroupId===item.sourceGroupId).every(row=>row.partition==="development"));
  const retired = rebuildUpgradePlan({input},[{...catalog[0],active:false}]);
  assert.ok(retired.selected.every(row=>!row.regressionId));
  assert.ok(retired.selected.filter(row=>row.sourceGroupId===item.sourceGroupId).every(row=>row.partition==="development"));
  assert.throws(()=>parseUpgradePack({...input.pack,scope:{projectId:"甲"}}),/题包系列/);
});

test("24 questions, two models and two rounds freeze 96 ordered calls with material-level holdout", () => {
  const full = plan();
  assert.equal(full.totalCalls, 96);
  assert.equal(full.selected.length, 24);
  assert.equal(full.sourceCount, 12);
  const holdout = plan({ subset: "holdout" }),
    development = plan({ subset: "development" });
  assert.equal(holdout.selected.length, 6);
  const ids = new Set(development.selected.map((r) => r.sourceGroupId));
  assert.ok(holdout.selected.every((r) => !ids.has(r.sourceGroupId)));
  assert.deepEqual(plan().selected, full.selected);
  assert.deepEqual(
    plan({ pack: { ...original.pack, cases: [...bank].reverse() } }).selected,
    full.selected,
  );
  assert.notDeepEqual(plan({ seed: "second" }).selected, full.selected);
  const falsified = { ...JSON.parse(JSON.stringify(full)), selected: [], totalCalls: 0 };
  assert.deepEqual(rebuildUpgradePlan(falsified), full);
});

test("quick screening and stratified confirmation show their actual samples for a front-loaded easy pack", () => {
  const quick = plan({ mode: "quick", budget: { kind: "calls", calls: 12 } }),
    confirm = plan({ budget: { kind: "calls", calls: 12 } });
  assert.deepEqual(
    quick.selected.map((r) => r.caseId),
    ["q0", "q1", "q2"],
  );
  assert.equal(quick.totalCalls, 12);
  assert.ok(confirm.selected.some((r) => r.stratum === "边界"));
  assert.equal(confirm.sourceCount, 3);
  const critical = { ...original.pack, cases: bank.map((r, i) => ({ ...r, critical: i === 23 })) };
  assert.ok(
    plan({ mode: "quick", pack: critical, budget: { kind: "calls", calls: 8 } }).selected.some(
      (r) => r.caseId === "q23" && r.critical,
    ),
  );
  assert.throws(
    () =>
      plan({
        pack: { ...original.pack, cases: bank.map((r) => ({ ...r, critical: true })) },
        budget: { kind: "calls", calls: 4 },
      }),
    /关键题/,
  );
});

test("wall-time estimates leave enough calls for complete pairs without claiming unmeasured throughput", () => {
  const timed = plan({ budget: { kind: "minutes", minutes: 2, secondsPerCall: 14 } });
  assert.equal(timed.totalCalls, 8);
  assert.equal(timed.selected.length, 2);
  assert.throws(() => plan({ budget: { kind: "minutes", minutes: 0.1, secondsPerCall: 14 } }), /至少需要/);
  assert.throws(() => plan({ candidateId: "Q4" }), /不同/);
  assert.throws(() => plan({ holdoutPercent: 100, subset: "development" }), /没有可运行/);
});

test("local imports preserve frozen scoring rules, reject invalid IDs, and read the W02 personalCases format", () => {
  for (const p of upgradePlannerPresets) assert.deepEqual(parseUpgradePack(p), p);
  const preset = upgradePlannerPresets[0];
  const old = {
    label: preset.label,
    personalCases: preset.cases,
    prompts: preset.cases.map((r) => r.prompt),
  };
  assert.equal(parseUpgradePack(old).cases[4].jsonRule?.fields[0].equals, 79000);
  assert.throws(() => parseUpgradePack({ ...old, prompts: [] }), /one personal case/);
  assert.throws(() => parseUpgradePack({ label: "dup", cases: [bank[0], bank[0]] }), /Duplicate/);
  assert.throws(
    () => parseUpgradePack({ label: "invalid", cases: [{ ...bank[0], critical: "yes" }] }),
    /布尔/,
  );
  assert.throws(
    () => parseUpgradePack({ label: "big", cases: [{ ...bank[0], prompt: "题".repeat(370000) }] }),
    /1 MiB/,
  );
});
