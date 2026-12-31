import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import type { FirstUseReceipt } from "@/features/benchmark/first-use";
import { auditBatch, inspectReceipts, verifiedSwitchVisits } from "@/features/benchmark/return-audit";
import { stockTasks } from "@/features/benchmark/inventory";
import {
  makeFollowUp,
  readObservation,
  returnSummary,
  reuseDecision,
  withFeedback,
} from "@/features/benchmark/follow-up";
import {
  confirmReturn,
  linkedRecord,
  linkComparison,
  markerKey,
  readLinked,
  readMarker,
  rememberComparison,
  verifiedDecisions,
} from "@/features/benchmark/return-evidence";
import { isPrivateReturnTask, returnTaskKey } from "@/features/benchmark/return-material";
import { dispatchManifest, rebuildUpgradePlan } from "@/features/benchmark/upgrade-planner";
import { upgradePlannerPresets } from "@/features/benchmark/upgrade-planner-presets";
import { buildUpgradePairs, defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import { reportInput, type UpgradeDetail } from "@/features/benchmark/upgrade-session";
import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

function local() {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    key: (index: number) => [...values.keys()][index] ?? null,
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  } satisfies Storage;
}

function receipt(kind: FirstUseReceipt["kind"] = "participant"): FirstUseReceipt {
  return {
    schema: "studio.first-use.v1",
    participant: randomUUID(),
    kind,
    attempt: "first",
    seconds: [0, 1, 2, 3],
    blockedAt: null,
    problem: "无",
    helped: false,
    outcome: "能说明缺口",
  };
}

function sign({ session }: UpgradeDetail) {
  const { plan, settings, policy, identities } = session;
  plan.manifestDigest = createHash("sha256")
    .update(
      dispatchManifest(
        plan,
        settings,
        policy,
        identities.map((t) => t.variantKey),
      ),
    )
    .digest("hex");
}

// Use the normal planner and answer snapshot. Stable keys survive task order changes.
// C reuses B as the baseline and tests one required regression over two rounds.
function comparison(before?: UpgradeDetail, retest = true): UpgradeDetail {
  const order = before ? [2, 1, 0, 3] : [0, 1, 2];
  const { log } = upgradeReportFixture(order.length, false, 2);
  log.id = randomUUID();
  log.runId = randomUUID();
  const prompts = log.personalCaseSnapshot!;
  const scope = { projectId: "私有代号", lineageId: "同名题包" };
  const [base, next] = before ? ["B", "C"] : ["A", "B"];
  for (const [index, row] of prompts.entries()) {
    const k = order[index];
    row.caseId = "case-" + k;
    row.sourceGroupId = "document-" + k;
    row.prompt = "私题" + k;
    row.jsonRule = { version: 1, fields: [{ key: "n", type: "number", equals: before && k === 1 ? 43 : 42 }] };
  }
  const pack = {
    label: "会议",
    scope,
    cases: prompts.map((row) => ({ ...row, critical: true, stratum: "常规" })),
  };
  const regression = { id: "previous-failure", active: true, scope, item: pack.cases[0] };
  const plan = rebuildUpgradePlan(
    {
      input: {
        pack,
        baselineId: base,
        candidateId: next,
        seed: "one",
        mode: "quick",
        subset: "all",
        rounds: 2,
        holdoutPercent: 0,
        budget: { kind: "calls", calls: 20 },
        ...(before && { reuseOf: { id: before.session.id, runId: before.evaluation!.runId } }),
      },
    },
    before && retest ? [regression] : [],
  );
  for (const [i, result] of log.results.entries()) {
    const id = (result.targetId = i ? next : base);
    const identity = result.modelIdentity!;
    identity.requestedModel = identity.actualModel = id;
    identity.variantKey = "target-" + id;
    identity.artifactRevision = "actual-" + id;
    for (const sample of result.samples) {
      const row = prompts.find((r) => r.itemId === sample.itemId)!;
      sample.dispatched = true;
      sample.runtimeEvidence!.actualModel = id;
      sample.runtimeEvidence!.actualArtifactRevision = identity.artifactRevision;
      sample.outputText = '{"n":42}';
      const score = evaluatePersonalJson(sample.outputText, row.jsonRule!, row.itemId);
      sample.evaluation = score.evaluation;
      sample.passed = score.passed;
    }
  }
  const detail: UpgradeDetail = {
    pilot: null,
    evaluation: log,
    progress: null,
    session: {
      id: randomUUID(),
      createdAt: "now",
      settings: { changeKind: "model", contextWindow: 4096, maxTokens: 128, thinkingMode: "standard" },
      identities: [log.results[0].modelIdentity!, log.results[1].modelIdentity!],
      jobs: { evaluation: { status: "completed", startedAt: "now", pid: 1, runId: log.runId } },
      plan,
      policy: defaultUpgradePolicy(),
      votes: [],
      revisions: [],
    },
  };
  sign(detail);
  return detail;
}

async function paired(opts: { missing?: boolean; retest?: boolean; kind?: FirstUseReceipt["kind"] } = {}) {
  const before = comparison();
  const detail = comparison(before, opts.retest);
  if (opts.missing) detail.evaluation!.results[1].samples[1].resumedFromCheckpoint = true;
  const storage = local();
  await rememberComparison(storage, receipt(opts.kind), before);
  assert.equal(await linkComparison(storage, before.session, { ...detail.session, jobs: {} }), true);
  const marker = (await confirmReturn(storage, detail))!;
  const key = "personal-decision.v1." + detail.evaluation!.id + ":0";
  const pairId = buildUpgradePairs(reportInput(detail.session, detail.evaluation!))[0].id;
  const save = (choice: number, id?: string) =>
    storage.setItem(
      key,
      JSON.stringify({
        choice: [choice, 1],
        recommendation: "本机建议",
        ...(id && { pairId: id }),
      }),
    );
  return { detail, storage, marker, save, pairId, key };
}

test("same series A/B to B/C matches reordered sources and excludes a changed rule and newly added material", async () => {
  const { detail, storage, marker, save, key, pairId } = await paired();
  assert.equal(marker.next?.relation, "revision");
  assert.equal(marker.pair?.common, 2);
  assert.deepEqual(marker.pair?.coverage, { privateCommon: 2, required: 1, covered: 1 });
  const choices = () => verifiedDecisions(storage, marker, detail);
  for (const choice of [0, 3]) {
    save(choice);
    assert.deepEqual(await choices(), []);
  }
  save(1, "unknown sample");
  assert.deepEqual(await choices(), []);
  save(4, pairId);
  const [selected] = await choices();
  assert.equal(selected.pairId, pairId);
  const send = () => linkedRecord(marker, "self", { storage, detail, selected });
  const optedIn = await send();
  assert.equal(optedIn.schema, "studio.follow-up.v4");
  assert.deepEqual(optedIn.decision, { final: true, sample: true });
  const exported = withFeedback(optedIn, "changed");
  assert.equal((await readObservation(exported)).feedback, "changed");
  assert.doesNotMatch(
    JSON.stringify(exported) + storage.getItem(markerKey),
    /私有代号|同名题包|私题|document-|actual-|target-|本机建议|case-|发票|item-|previous-failure/,
  );
  const without = await linkedRecord(marker, "self");
  assert.equal("decision" in without, false);
  assert.equal((await returnSummary([without])).strict, 0);
  await assert.rejects(returnSummary([without, optedIn]), /冲突/);
  await assert.rejects(readLinked({ ...optedIn, decision: { final: true, sample: false } }), /更改/);
  save(2);
  await assert.rejects(send(), /重新确认/);
  storage.removeItem(key);
  await assert.rejects(send(), /重新确认/);
  save(4, pairId);
  storage.removeItem(markerKey);
  await assert.rejects(send(), /重新确认/);
  assert.ok(storage.getItem(key));
});

test("same label, tampered parent ID, translated prompts, source reassignment and public examples do not establish shared personal work", async () => {
  const before = comparison(),
    storage = local();
  await rememberComparison(storage, receipt(), before);
  for (const key of ["id", "runId"] as const) {
    const detail = comparison(before);
    detail.session.plan.input.reuseOf![key] = randomUUID();
    sign(detail);
    assert.equal(await linkComparison(storage, before.session, { ...detail.session, jobs: {} }), false);
  }
  const item = before.session.plan.selected[0];
  assert.ok(isPrivateReturnTask(item));
  for (const row of [
    { ...item, prompt: "Translated prompt" },
    { ...item, sourceGroupId: "other" },
    { ...item, scenario: "Other" },
  ])
    assert.notEqual(returnTaskKey(item), returnTaskKey(row));
  assert.equal(isPrivateReturnTask(upgradePlannerPresets[0].cases[0]), false);
  assert.equal(isPrivateReturnTask({ ...item, sourceGroupId: "legacy:unassigned" }), false);
  assert.equal(isPrivateReturnTask({ ...item, sourceGroupId: "offline-v1" }), false);
  const detail = comparison(before);
  for (const row of [
    ...detail.session.plan.selected,
    ...detail.session.plan.input.pack.cases,
    ...detail.evaluation!.personalCaseSnapshot!,
  ]) {
    row.prompt = "Translation " + row.caseId;
  }
  sign(detail);
  assert.equal(await linkComparison(storage, before.session, { ...detail.session, jobs: {} }), true);
  assert.equal((await confirmReturn(storage, detail))?.pair, undefined);
});

test("strict completions require fresh paired coverage of every old failure, e.g. four versus five distinct synthetic participants", async () => {
  async function proof(opts: Parameters<typeof paired>[0] = {}, result: "self" | "reminded" | null = "self") {
    const { detail, storage, marker, save } = await paired(opts);
    save(2);
    const [selected] = await verifiedDecisions(storage, marker, detail);
    assert.ok(selected);
    return linkedRecord(marker, result, { storage, detail, selected });
  }
  const complete = await proof();
  const noFailures = await proof({ retest: false });
  const partial = await proof({ missing: true });
  assert.deepEqual(partial.pair.coverage, { privateCommon: 2, required: 1, covered: 0 });
  const four = [
    complete,
    complete,
    noFailures,
    partial,
    await proof({}, "reminded"),
    await proof({ kind: "internal" }),
  ];
  const summary = await returnSummary(four);
  assert.deepEqual(
    [
      summary.opportunities,
      summary.totals.self,
      summary.linkedSelf,
      summary.strict,
      summary.noFailures,
      summary.incompleteCoverage,
      summary.internal,
    ],
    [4, 3, 3, 2, 1, 1, 1],
  );
  assert.equal(reuseDecision(summary, true).rate, null);
  const five = await returnSummary([...four, await proof({}, null)]);
  assert.equal(five.unknownOrigin, 1);
  assert.equal(reuseDecision(five, false).strictRate, undefined);
  assert.equal(reuseDecision(five, true).strictRate, undefined);
  assert.equal(reuseDecision(five, true).rate, null);
  const answered = await returnSummary([...four, await proof({}, "reminded")]);
  assert.equal(reuseDecision(answered, true).strictRate, 2 / 5);
  assert.equal(reuseDecision(answered, true).rate, 3 / 5);
  const manual = withFeedback(makeFollowUp(receipt(), "declined"), "interrupted");
  assert.equal((await returnSummary([manual])).reasons.interrupted, 1);
});

test("legacy v1 local marker only matches the same worksheet and never attests a final decision", async () => {
  const before = comparison(),
    storage = local();
  const marker = await rememberComparison(storage, receipt(), before);
  const { cases, scope } = before.session.plan.input.pack;
  const hash = (data: unknown) => createHash("sha256").update(JSON.stringify(data)).digest("hex");
  delete marker.original.scope;
  marker.original.pack = hash([
    marker.salt,
    scope!.projectId,
    scope!.lineageId,
    cases.map((c) => [c.caseId, c.sourceGroupId, c.scenario, c.prompt, c.jsonRule ?? null]),
  ]);
  marker.tasks = cases.map((c) => hash([marker.salt, JSON.stringify([c.sourceGroupId, c.scenario, c.prompt])]));
  storage.setItem(markerKey, JSON.stringify(marker));
  assert.ok(readMarker(storage));
  const changed = comparison(before);
  assert.equal(await linkComparison(storage, before.session, { ...changed.session, jobs: {} }), false);
  const same = comparison();
  const candidate = same.evaluation!.results[1];
  candidate.modelIdentity!.artifactRevision = "C";
  for (const sample of candidate.samples) sample.runtimeEvidence!.actualArtifactRevision = "C";
  assert.equal(await linkComparison(storage, before.session, { ...same.session, jobs: {} }), true);
  const old = (await confirmReturn(storage, same))!;
  const v2 = await linkedRecord(old, "self");
  assert.equal(v2.schema, "studio.follow-up.v2");
  const summary = await returnSummary([withFeedback(v2, "confirmed")]);
  assert.deepEqual([summary.linked, summary.totals.self, summary.unknownEvidence, summary.strict], [1, 1, 1, 0]);
});

test("9.39 · a public inventory task never establishes personal reuse, even under another source", () => {
  const task = comparison().session.plan.selected[0];
  assert.ok(isPrivateReturnTask(task));
  assert.equal(isPrivateReturnTask({...task, sourceGroupId:"inventory.zh.1"}),false);
  for (const {question} of stockTasks) {
    for (const prompt of [
      question,question.slice(0,-1),question.replaceAll(" ","\u2060"),question.replaceAll(" ","\u200b"),
      "Please solve\n" + question.replaceAll(" ", "\n") + " 计算现在剩余的单件数量。/no_think",
    ])
      assert.equal(isPrivateReturnTask({...task, prompt}), false);
  }
  const q3=stockTasks[2].question;
  for(const prompt of [q3.replace("文件夹","文\u200b件夹"),q3.replace("文件夹","文\u2060件夹"),q3.replace("0136","０１３６")])
    assert.equal(isPrivateReturnTask({...task,prompt}),false);
  const original={...task,prompt:q3.replace("0136","0281")};
  assert.ok(isPrivateReturnTask(original));
  assert.notEqual(returnTaskKey(original),returnTaskKey({...original,prompt:original.prompt.replace("文件夹","文\u200b件夹")}));
});

test("9.39 · confirmed personal visits require approved v4 evidence, deduplicated complete coverage and actual responses", async () => {
  const file = (record:unknown) => new File([JSON.stringify(record)],"private-user.json");
  const batch = async (items:unknown[]) => auditBatch(await inspectReceipts(items.map(file)));
  async function proof(result:"self"|"reminded"|"assisted"|null, opts:Parameters<typeof paired>[0] = {}) {
    const {detail, storage, marker, save, pairId} = await paired(opts);
    save(2, pairId);
    const [selected] = await verifiedDecisions(storage,marker,detail);
    assert.ok(selected);
    return linkedRecord(marker,result,{storage,detail,selected});
  }
  const own = await proof("self");
  const reminded = await proof(null, {retest:false});
  const proxy = await proof("assisted");
  const partial = await proof("self",{missing:true});
  const split = makeFollowUp(reminded.first, "reminded");
  const survey = makeFollowUp(receipt(), "self");
  const rows = [own, own, withFeedback(own, "changed"), reminded, split, partial, proxy, await proof("self",{kind:"internal"})];
  assert.equal(verifiedSwitchVisits(await batch(rows),true),null);
  const complete = await batch([...rows,survey]);
  assert.equal(complete.summary?.opportunities,5);
  assert.equal(complete.summary?.totals.self,3);
  assert.equal(verifiedSwitchVisits(complete,false),null);
  const counts = {total:2,voluntary:1,reminded:1};
  assert.deepEqual(verifiedSwitchVisits(complete,true),counts);
  const noChoice = await linkedRecord((await paired()).marker,"self");
  const extras = [noChoice,await proof(null),{...receipt(),attempt:"retest"}];
  assert.deepEqual(verifiedSwitchVisits(await batch([...extras,survey,...rows].reverse()),true),counts);
  const unrelated = await linkedRecord({first:receipt(),pair:own.pair},"self");
  for (const item of [unrelated,makeFollowUp(own.first,"reminded"),{...own,checksum:"0".repeat(64)}, {schema:"studio.stock-pair.v1"}]) {
    const rejected = await batch([...rows,survey,item]);
    assert.ok(rejected.issues.size);
    assert.equal(verifiedSwitchVisits(rejected,true),null);
  }
  const fractional = JSON.stringify(own).replace('"covered":1', '"covered":1.00000000000000001');
  assert.equal((await inspectReceipts([new File([fractional],"private.json")]))[0].issue,"json");
});
