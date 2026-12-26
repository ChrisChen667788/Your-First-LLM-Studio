import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { upgradeReportFixture } from "./fixtures/upgrade-report";
import { defaultUpgradePolicy, buildUpgradeReport } from "@/features/benchmark/upgrade-report";
import { dispatchManifest, previewMaterialDigests, rebuildUpgradePlan, seenGroupIds, type UpgradePlan, type UpgradePlanInput } from "@/features/benchmark/upgrade-planner";
import { projectExposure } from "@/features/benchmark/upgrade-exposure";
import { missingStrataInput } from "@/features/benchmark/upgrade-supplement";
import { reportInput, type UpgradeSession } from "@/features/benchmark/upgrade-session";

const dir = mkdtempSync(join(tmpdir(), "upgrade-regressions-")),
  old = process.env.LOCAL_AGENT_DATA_DIR;
let store: typeof import("@/features/benchmark/upgrade-regression-store");
let route: typeof import("@/app/api/benchmarks/regressions/route");
let sessions: typeof import("@/features/benchmark/upgrade-store");
let logs: typeof import("@/lib/agent/log-store");
before(async () => {
  process.env.LOCAL_AGENT_DATA_DIR = dir;
  [store, route, sessions, logs] = await Promise.all([
    import("@/features/benchmark/upgrade-regression-store"),
    import("@/app/api/benchmarks/regressions/route"),
    import("@/features/benchmark/upgrade-store"),
    import("@/lib/agent/log-store"),
  ]);
});
after(() => {
  if (old === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
  else process.env.LOCAL_AGENT_DATA_DIR = old;
  rmSync(dir, { recursive: true, force: true });
});
const post = (body: object) =>
  route.POST(
    new Request("http://localhost/api/benchmarks/regressions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
const recipe = { changeKind: "model", thinkingMode: "standard", maxTokens: 128, contextWindow: 4096 };
function preview(plan: UpgradePlan) {
  const variants = sessions.previewVariants();
  const keys = [plan.baselineId,plan.candidateId].map(id=>variants[JSON.stringify([id,recipe.thinkingMode])]);
  assert.ok(keys.every(Boolean));
  return createHash("sha256").update(dispatchManifest(plan, recipe, defaultUpgradePolicy(), keys)).digest("hex");
}
test("old original JSON failures deduplicate without inference, stay out of new holdout and retain their own pass denominator", async () => {
  const fixture = upgradeReportFixture(2),
    [first, newCase] = fixture.log.personalCaseSnapshot!;
  const target = fixture.log.results[0];
  logs.appendBenchmarkLog(fixture.log);
  const intent = {
    action: "history",
    logId: fixture.log.id,
    itemId: first.itemId,
    targetId: target.targetId,
    profile: target.providerProfile,
    thinkingMode: target.thinkingMode,
    run: 1,
    reason: "金额格式错误",
  };
  const out = await (await post(intent)).json();
  assert.equal(out.inferredCalls, 0);
  assert.equal(out.review.passed, false);
  assert.equal((await (await post(intent)).json()).id, out.id);
  assert.equal(store.readRegressions()[0].observations.length, 1);
  const input: UpgradePlanInput = {
    pack: {
      label: "新候选",
      scope: {projectId:"乙",lineageId:"收据"},
      cases: [
        { ...newCase, stratum: "新票据", critical: false },
        {
          ...newCase,
          caseId: "rewrite",
          sourceGroupId: first.sourceGroupId,
          stratum: "改写",
          critical: false,
        },
      ],
    },
    candidateId: "local-qwen35-4b-4bit",
    baselineId: "local-qwen35-0.8b-4bit",
    mode: "stratified",
    subset: "holdout",
    rounds: 1,
    holdoutPercent: 100,
    seed: "receipt",
    budget: { kind: "calls", calls: 4 },
  };
  // Pre-upgrade records must be claimed before they can be sent with a private pack.
  assert.ok(rebuildUpgradePlan({input}, store.regressionCatalog()).selected.every(row=>!row.regressionId));
  assert.equal((await post({action:"assign",id:out.id,scope:input.pack.scope})).status,200);
  assert.equal((await post({action:"assign",id:out.id,scope:{projectId:"甲",lineageId:"收据"}})).status,400);
  const catalog = store.regressionCatalog();
  const plan = rebuildUpgradePlan({ input }, catalog);
  assert.deepEqual(
    plan.selected.map((r) => r.partition),
    ["development", "holdout"],
  );
  assert.equal(plan.selected[0].regressionId, out.id);
  assert.equal(plan.population.find((r) => r.caseId === "rewrite")?.partition, "development");
  assert.throws(
    () => sessions.freezeUpgrade(randomUUID(), { input }, recipe, defaultUpgradePolicy()),
    /错例库已更新/,
  );
  assert.throws(
    () =>
      sessions.freezeUpgrade(
        randomUUID(),
        { input: { ...plan.input, budget: { kind: "calls", calls: 1 } } },
        recipe,
        defaultUpgradePolicy(),
      ),
    /至少需要/,
  );
  const originalMarked = input.pack.cases.map((c) => ({ ...c, critical: true }));
  assert.throws(
    () =>
      sessions.freezeUpgrade(
        randomUUID(),
        {
          input: {
            ...plan.input,
            pack: { ...input.pack, cases: originalMarked },
            budget: { kind: "calls", calls: 2 },
          },
        },
        recipe,
        defaultUpgradePolicy(),
      ),
    /装不下/,
  );
  const manifestDigest = preview(plan);
  const fakeSelection = { ...plan, manifestDigest, selected: [{ ...newCase, regressionId: "fake" }], totalCalls: 0 };
  const id = randomUUID();
  assert.throws(()=>sessions.freezeUpgrade(id, {...plan,manifestDigest:"invalid"},recipe,defaultUpgradePolicy()),/派发清单/);
  assert.throws(()=>sessions.freezeUpgrade(id, {...plan,manifestDigest},{...recipe,maxTokens:160},defaultUpgradePolicy()),/派发清单/);
  const frozen = sessions.freezeUpgrade(id, fakeSelection, recipe, defaultUpgradePolicy());
  assert.deepEqual(frozen.plan.selected, plan.selected);
  const pairFixture = upgradeReportFixture(2);
  pairFixture.cases[0].regressionId = out.id;
  pairFixture.cases[0].holdout = false;
  const report = buildUpgradeReport(
    pairFixture,
    { ...defaultUpgradePolicy(), requireHoldout: false, minSources: 1 },
    [],
  ).scenarios[0];
  assert.equal(report.regressionPairs, 1);
  assert.equal(report.newHoldoutPairs, 1);
  assert.equal(report.sources, 1);
  assert.equal(report.regressionFailed! + report.regressionPassed!, 1);
  await post({ action: "active", id: out.id, active: false });
  assert.equal(rebuildUpgradePlan({ input }, store.regressionCatalog()).selected.length, 1);
  assert.equal(sessions.freezeUpgrade(id, {...plan,manifestDigest}, recipe, defaultUpgradePolicy()).id, id);
  assert.equal((await (await post(intent)).json()).active, false);
  assert.equal(store.readRegressions()[0].observations.length, 1);
});
test("Compare captures the chosen raw lane with an optional strict reference and material grouping", async () => {
  const row = {
    action: "compare",
    runId: "compare-real-action",
    targetId: "lane",
    scenario: "发票",
    source: "我的文档",
    stratum: "更正",
    reason: "代码围栏",
    prompt: "提取 n",
    output: '```json\n{"n":42}\n```',
    rule: { version: 1, exactKeys: true, fields: [{ key: "n", type: "number", equals: 42 }] },
  };
  const { recordCompareOriginal } = await import("@/features/compare/regression-receipt");
  assert.equal((await post(row)).status, 400);
  for (const requestId of [row.runId, "other"])
    recordCompareOriginal({ requestId, targetId: row.targetId, prompt: row.prompt, output: row.output });
  assert.equal((await post({ ...row, output: "forged" })).status, 400);
  assert.equal((await post({ ...row, prompt: "changed composer" })).status, 400);
  const first = await (await post(row)).json(),
    next = await (await post({ ...row, runId: "other" })).json();
  assert.equal(first.review.passed, false);
  assert.equal(first.id, next.id);
  assert.equal(store.readRegressions().find((x) => x.id === first.id)!.observations.length, 2);
  assert.equal((await post({ ...row, output: "" })).status, 400);
});
test("dispatch rejects a competing frozen run once its independent materials were exposed", () => {
  const scope = {projectId:"归属校验", lineageId:"专用"};
  const fixture = upgradeReportFixture(3);
  const cases = fixture.log.personalCaseSnapshot!.map(row=>({...row,stratum:"常规",critical:false}));
  const plan = rebuildUpgradePlan({input:{
    pack:{label:"事前冻结",cases,scope},baselineId:"local-qwen35-0.8b-4bit",candidateId:"local-qwen35-4b-4bit",
    seed:"probe",rounds:1,mode:"stratified",subset:"all",holdoutPercent:100,budget:{kind:"calls",calls:6}
  }});
  const ids = [randomUUID(),randomUUID()];
  const manifestDigest = preview(plan);
  for (const id of ids) sessions.freezeUpgrade(id,{input:plan.input,manifestDigest},recipe,defaultUpgradePolicy());
  assert.equal(sessions.claimUpgrade(ids[0],"evaluation").claimed,true);
  sessions.finishUpgrade(ids[0],"evaluation","completed");
  assert.equal(sessions.previouslyTestedGroups().filter(g=>g.scope.projectId===scope.projectId).length,3);
  assert.throws(()=>sessions.claimUpgrade(ids[1],"evaluation"),sessions.UpgradeConflict);
  assert.deepEqual(sessions.readUpgrade(ids[1]).session.jobs,{});
});
test("a new file cannot refresh tested material by changing its lineage, question IDs or line endings", async () => {
  const scope = { projectId: "换文件", lineageId: "json-1" };
  const row = { ...upgradeReportFixture(1).log.personalCaseSnapshot![0], stratum: "常规", critical: false,
    sourceGroupId: "r1", prompt: "旧票\r\n123" };
  const first = rebuildUpgradePlan({ input: {
    pack: { label: "旧", cases: [row], scope }, baselineId: "local-qwen35-0.8b-4bit", candidateId: "local-qwen35-4b-4bit",
    seed: "probe", rounds: 1, mode: "stratified", subset: "all", holdoutPercent: 100, budget: { kind: "calls", calls: 6 },
  } });
  const freeze = (plan: UpgradePlan) =>
    sessions.freezeUpgrade(randomUUID(), { input: plan.input, manifestDigest: preview(plan) }, recipe, defaultUpgradePolicy());
  const pack = { label: "追加题后", scope: { ...scope, lineageId: "json-2" }, cases: [
    { ...row, caseId: "a", prompt: "改写原材料" },
    { ...row, caseId: "b", sourceGroupId: "renamed", prompt: "旧票\n123" },
    { ...row, caseId: "c", sourceGroupId: "r2", prompt: "全新" },
  ] };
  const input = { ...first.input, pack };
  const stale = rebuildUpgradePlan({ input });
  const concurrent = freeze(stale);
  const tested = freeze(first);
  assert.equal(sessions.claimUpgrade(tested.id, "evaluation").claimed, true);
  sessions.finishUpgrade(tested.id, "evaluation", "completed");
  const seen = sessions.previouslyTestedGroups();
  assert.ok(!JSON.stringify(seen).includes("旧票"));
  assert.throws(() => sessions.claimUpgrade(concurrent.id, "evaluation"), sessions.UpgradeConflict);
  assert.throws(() => freeze(stale), sessions.UpgradeConflict);
  const digests = await previewMaterialDigests(scope.projectId, pack.cases);
  const agreed = seenGroupIds(pack.scope, seen, digests);
  assert.deepEqual(agreed, projectExposure(pack, seen));
  const next = rebuildUpgradePlan({ input }, [], agreed);
  assert.deepEqual(next.selected.filter(x => x.partition === "holdout").map(x => x.sourceGroupId), ["r2"]);
  assert.ok(next.population.every(x => !x.regressionId));
  assert.deepEqual(freeze(next).plan.input.reviewedSources, ["r1", "renamed"]);
  assert.deepEqual(projectExposure({ ...pack, scope: { ...scope, projectId: "新项目" } }, seen), []);
});
test("supplements reserve unused source groups exclusively for missing strata", () => {
  const f = upgradeReportFixture(1);
  const first = { ...f.log.personalCaseSnapshot![0], stratum: "常规", critical: false };
  const cases = [
    first,
    { ...first, caseId: "b", sourceGroupId: "new-ok", stratum: "常规" },
    { ...first, caseId: "c", sourceGroupId: "used-variant", stratum: "边界" },
    { ...first, caseId: "d", sourceGroupId: first.sourceGroupId, stratum: "边界" },
    { ...first, caseId: "ungrouped", sourceGroupId: "legacy:unassigned", stratum: "边界" },
  ];
  const plan = rebuildUpgradePlan({
    input: {
      pack: { label: "材料", cases },
      rounds: 1,
      holdoutPercent: 100,
      mode: "quick",
      subset: "all",
      seed: "0",
      budget: { kind: "calls", calls: 2 },
      baselineId: f.baselineId,
      candidateId: f.candidateId,
    },
  });
  const policy = { ...defaultUpgradePolicy(), minSources: 1 };
  const session = {
    id: randomUUID(),
    plan,
    policy,
    votes: [],
    settings: recipe,
    identities: f.log.results.map((r) => r.modelIdentity),
  } as UpgradeSession;
  assert.equal(buildUpgradeReport(reportInput(session, f.log), policy, []).scenarios[0].sources, 1);
  const detail = { session, evaluation: f.log, pilot: null, progress: null };
  const draft = missingStrataInput(detail, []);
  assert.deepEqual(
    draft?.pack.cases.map((c) => c.caseId),
    ["c"],
  );
  assert.equal(draft?.supplementOf, session.id);
  const higherThreshold={...session,policy:{...policy,minSources:3}};
  const priority=missingStrataInput({...detail,session:higherThreshold},[]);
  assert.deepEqual(priority?.pack.cases.map(c=>c.caseId),["c"]);
  assert.equal(
    missingStrataInput(detail, [], [{ ...session, plan: rebuildUpgradePlan({ input: draft }) }]),
    null,
  );
});

test("supplement preview, freeze and replay keep the first sheet and reserve each missing material once", async () => {
  const fx = upgradeReportFixture(1),
    template = fx.log.personalCaseSnapshot![0];
  const cases = Array.from({ length: 3 }, (_, i) => ({
    ...template,
    caseId: "sample-" + i,
    sourceGroupId: "new-sheet-group-" + i,
    scenario: "独立补测",
    critical: false,
    stratum: i === 0 ? "日常" : "边界",
  }));
  const input: UpgradePlanInput = {
    baselineId: "local-qwen35-0.8b-4bit",
    candidateId: "local-qwen35-4b-4bit",
    rounds: 1,
    holdoutPercent: 100,
    subset: "all",
    mode: "quick",
    seed: "sheet",
    budget: { kind: "calls", calls: 2 },
    pack: { label: "小份试跑", cases },
  };
  const parent = randomUUID();
  sessions.freezeUpgrade(parent, { input }, recipe, defaultUpgradePolicy());
  const running = sessions.claimUpgrade(parent, "evaluation").session;
  fx.log.runId = running.jobs.evaluation!.runId;
  fx.log.id = randomUUID();
  fx.log.personalCaseSnapshot = [{ ...cases[0], itemId: template.itemId }];
  logs.appendBenchmarkLog(fx.log);
  sessions.finishUpgrade(parent, "evaluation", "completed");
  async function preview() {
    return (
      await route.GET(new Request("http://localhost/api/benchmarks/regressions?supplementOf=" + parent))
    ).json();
  }
  const p1 = await preview();
  assert.equal(p1.available, 1);
  assert.equal(p1.calls, 2);
  assert.deepEqual(p1.strata, ["独立补测 / 边界"]);
  const create = async (id: string) => {
    const r = await post({ action: "supplement", id, parent });
    assert.equal(r.status, 200, JSON.stringify(await r.clone().json()));
    return r.json();
  };
  const one = await create(randomUUID());
  assert.equal((await create(one.id)).id, one.id);
  const two = await create(randomUUID());
  const original = sessions.readUpgrade(parent).session;
  assert.equal(original.plan.selected.length, 1);
  const added = [one, two].map((r) => sessions.readUpgrade(r.id).session);
  assert.ok(added.every((s) => s.plan.input.supplementOf === parent && !s.jobs.evaluation));
  assert.equal(
    new Set([...original.plan.selected, ...added.flatMap((s) => s.plan.selected)].map((c) => c.sourceGroupId))
      .size,
    3,
  );
  assert.equal((await preview()).available, 0);
  assert.equal((await preview()).children.length, 2);
  assert.equal((await post({ action: "supplement", id: randomUUID(), parent })).status, 400);
});
