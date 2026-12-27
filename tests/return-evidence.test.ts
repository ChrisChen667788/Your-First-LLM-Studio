import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { upgradeReportFixture } from "./fixtures/upgrade-report";
import { defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import { dispatchManifest, rebuildUpgradePlan } from "@/features/benchmark/upgrade-planner";
import type { UpgradeDetail } from "@/features/benchmark/upgrade-session";
import {
  inspectReturnReport,
  rememberComparison,
  readMarker,
  markerKey,
  linkComparison,
  confirmReturn,
  linkedRecord,
  readLinked,
} from "@/features/benchmark/return-evidence";
import { makeFollowUp, returnSummary } from "@/features/benchmark/follow-up";
import type { FirstUseReceipt } from "@/features/benchmark/first-use";

function store() {
  const items = new Map<string, string>();
  return {
    get length() { return items.size; },
    clear: () => items.clear(),
    key: (index: number) => [...items.keys()][index] ?? null,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => items.set(key, value),
    removeItem: (key: string) => items.delete(key),
  } satisfies Storage;
}
const first = (kind: FirstUseReceipt["kind"] = "participant"): FirstUseReceipt => ({
  kind,
  schema: "studio.first-use.v1",
  participant: randomUUID(),
  attempt: "first",
  seconds: [0, 1, 5, 8],
  blockedAt: null,
  helped: false,
  problem: "无",
  outcome: "能说明缺口",
});
function report(candidate = "B", current = "A"): UpgradeDetail {
  const { cases, log } = upgradeReportFixture(1, true);
  const runId = (log.runId = randomUUID());
  log.id = randomUUID();
  const plan = rebuildUpgradePlan({
    input: {
      pack: {
        label: "私有项目名",
        scope: { projectId: "用户私有", lineageId: "同一系列" },
        cases: cases.map((c) => ({ ...c, source: "/Volumes/private" })),
      },
      baselineId: current,
      candidateId: candidate,
      seed: "personal",
      mode: "quick",
      holdoutPercent: 0,
      subset: "all",
      rounds: 1,
      budget: { kind: "calls", calls: 10 },
    },
  });

  for (const [i, result] of log.results.entries()) {
    const id = (result.targetId = i === 0 ? current : candidate);
    const identity = result.modelIdentity!;
    identity.requestedModel = id;
    identity.variantKey = "key-" + id;
    identity.actualModel = id;
    identity.artifactRevision = "weights-for-" + id;
    const sample = result.samples[0];
    sample.dispatched = true;
    sample.runtimeEvidence!.actualArtifactRevision = identity.artifactRevision;
    sample.runtimeEvidence!.actualModel = id;
  }
  const detail: UpgradeDetail = {
    pilot: null,
    progress: null,
    evaluation: log,
    session: {
      id: randomUUID(),
      createdAt: "now",
      settings: { changeKind: "model", contextWindow: 4096, maxTokens: 128, thinkingMode: "standard" },
      jobs: { evaluation: { runId, status: "completed", startedAt: "now", pid: 1 } },
      plan,
      policy: defaultUpgradePolicy(),
      votes: [],
      revisions: [],
      identities: [log.results[0].modelIdentity!, log.results[1].modelIdentity!],
    },
  };
  const session = detail.session;
  plan.manifestDigest = createHash("sha256")
    .update(
      dispatchManifest(
        plan,
        session.settings,
        session.policy,
        session.identities.map((t) => t.variantKey),
      ),
    )
    .digest("hex");
  return detail;
}
async function setup(kind: FirstUseReceipt["kind"] = "participant", after = report("C")) {
  const storage = store(),
    before = report(),
    receipt = first(kind);
  await rememberComparison(storage, receipt, before);
  const fresh = { ...after.session, jobs: {} };
  return { storage, before, receipt, after, fresh };
}

test("reuse requires explicit first-use binding, new plan, then the exact completed comparison", async () => {
  const { storage, before, receipt, after, fresh } = await setup();
  assert.equal((await confirmReturn(storage, after))?.pair, undefined);
  assert.equal(await linkComparison(storage, before.session, after.session), false);
  assert.equal(await linkComparison(storage, before.session, fresh), true);
  assert.equal((await confirmReturn(storage, { ...after, evaluation: null }))?.pair, undefined);
  assert.equal((await confirmReturn(storage, report("D")))?.pair, undefined);
  const result = await confirmReturn(storage, after);
  assert.equal(result?.pair?.common, 1);
  assert.deepEqual(await confirmReturn(storage, after), result);
  assert.equal(await linkComparison(storage, before.session, { ...report("D").session, jobs: {} }), false);
  await assert.rejects(rememberComparison(storage, receipt, before));
  const linked = await linkedRecord(result!, null);
  assert.deepEqual(await readLinked(JSON.parse(JSON.stringify(linked))), linked);
  for (const data of [storage.getItem(markerKey)!, JSON.stringify(linked)]) {
    assert.doesNotMatch(data, /题目|用户私有|\/Volumes|私有项目|weights-for-|回答old|同一系列/);
    assert.ok(!data.includes(before.session.id) && !data.includes(after.evaluation!.runId!));
  }
  storage.removeItem(markerKey);
  assert.equal(await confirmReturn(storage, after), null);
  assert.equal(readMarker(storage), null);
  assert.equal(await linkComparison(storage, before.session, fresh), false);
});

test("self-report is available when a same-model rerun, role swap, incomplete or reused answer gives no fresh evidence", async () => {
  for (const after of [report(), report("A", "B")]) {
    const { storage, before, fresh } = await setup("participant", after);
    assert.equal(await linkComparison(storage, before.session, fresh), true);
    assert.equal((await confirmReturn(storage, after))?.pair, undefined);
  }
  const { storage, before, receipt, after, fresh } = await setup();
  assert.equal(await linkComparison(storage, before.session, { ...fresh, id: before.session.id }), false);
  assert.equal(await linkComparison(storage, before.session, fresh), true);
  for (const change of [
    (r: UpgradeDetail) => (r.session.jobs.evaluation!.status = "stopped"),
    (r: UpgradeDetail) => (r.session.jobs.evaluation!.status = "running"),
    (r: UpgradeDetail) => (r.evaluation!.id = before.evaluation!.id),
    (r: UpgradeDetail) => (r.evaluation!.runId = before.evaluation!.runId),
    (r: UpgradeDetail) =>
      (r.evaluation!.runId = r.session.jobs.evaluation!.runId = before.evaluation!.runId!),
    (r: UpgradeDetail) => (r.evaluation!.results[0].samples[0].dispatched = false),
    (r: UpgradeDetail) => (r.evaluation!.results[1].samples[0].dispatched = undefined),
    (r: UpgradeDetail) => (r.evaluation!.results[1].samples[0].resumedFromCheckpoint = true),
    (r: UpgradeDetail) => (r.evaluation!.results[0].samples[0].finishReason = "length"),
    (r: UpgradeDetail) => (r.evaluation!.results[0].samples[0].outputText = ""),
    (r: UpgradeDetail) => (r.evaluation!.results[0].samples[0].runtimeEvidence = undefined),
    (r: UpgradeDetail) => (r.evaluation!.results[0].samples[0].runtimeEvidence!.actualModel = "other"),
    (r: UpgradeDetail) => (r.session.settings.maxTokens = 4096),
    (r: UpgradeDetail) => (r.session.plan.manifestDigest = "0".repeat(64)),
    (r: UpgradeDetail) => (r.session.plan.input.pack.scope!.projectId = "乙"),
    (r: UpgradeDetail) => (r.session.plan.selected[0].prompt = "另一个题目"),
    (r: UpgradeDetail) =>
      (r.session.identities[1].artifactRevision =
        r.evaluation!.results[1].samples[0].runtimeEvidence!.actualArtifactRevision =
          "weights-for-B"),
  ]) {
    const diff = structuredClone(after);
    change(diff);
    assert.equal((await confirmReturn(storage, diff))?.pair, undefined, change.toString());
  }
  const manual = await returnSummary([makeFollowUp(receipt, "self")]);
  assert.equal(manual.linkedSelf, 0);
  assert.equal(manual.totals.self, 1);
  for (const mutate of ["projectId", "lineageId"] as const) {
    const other = structuredClone(fresh);
    other.plan.input.pack.scope![mutate] = "different";
    assert.equal(await linkComparison(storage, before.session, other), false);
  }
  await assert.rejects(rememberComparison(store(), { ...receipt, attempt: "retest" }, before));
  await assert.rejects(rememberComparison(store(), { ...receipt, seconds: [0] }, before));
});

test("linked exports keep assisted, self-reported and unknown initiative distinct; checksums and duplicate reports fail closed", async () => {
  async function evidence(kind: FirstUseReceipt["kind"] = "participant") {
    const { storage, before, after, fresh } = await setup(kind);
    await linkComparison(storage, before.session, fresh);
    return (await confirmReturn(storage, after))!;
  }
  const proof = await evidence(),
    unspecified = await linkedRecord(proof, null);
  const assisted = await linkedRecord(await evidence(), "assisted");
  const self = await linkedRecord(await evidence(), "self");
  const internal = await linkedRecord(await evidence("internal"), "self");
  const empty = await returnSummary([internal, internal, makeFollowUp(first(), "none")]);
  assert.deepEqual([empty.internal, empty.opportunities, empty.linked], [1, 0, 0]);
  const mixed = await returnSummary([
    unspecified,
    self,
    assisted,
    self,
    internal,
    makeFollowUp(first(), "self"),
    makeFollowUp(first(), "declined"),
    makeFollowUp(first(), "lost"),
    first(),
  ]);
  assert.deepEqual(
    [
      mixed.participants,
      mixed.pending,
      mixed.opportunities,
      mixed.linked,
      mixed.linkedSelf,
      mixed.totals.self,
      mixed.unknownOrigin,
    ],
    [7, 1, 4, 3, 1, 2, 1],
  );
  const later = await returnSummary([unspecified, proof.first, makeFollowUp(proof.first, "reminded")]);
  assert.deepEqual([later.unknownOrigin, later.totals.reminded, later.linked], [0, 1, 1]);
  await assert.rejects(returnSummary([unspecified, makeFollowUp(proof.first, "lost")]));
  await assert.rejects(returnSummary([unspecified, { ...unspecified, result: "self" }]));
  await assert.rejects(returnSummary([unspecified, { ...unspecified, privatePrompt: "private" }]));
  await assert.rejects(
    returnSummary([unspecified, await linkedRecord({ ...proof, first: first() }, "self")]),
  );
});

test("5.26 inspecting a report explains mismatches without reserving, linking or recording a run", async()=>{
  const {storage,before,after,fresh}=await setup();
  const original=readMarker(storage)!;
  assert.equal(await inspectReturnReport(null),"open");
  assert.equal(await inspectReturnReport(before),"eligible");
  assert.equal(await inspectReturnReport({...before,evaluation:null}),"finish");
  assert.equal(await inspectReturnReport(before,original),"reuse");
  assert.equal(await inspectReturnReport(after,original),"unlinked");
  assert.ok(await linkComparison(storage,before.session,fresh));
  const draft=readMarker(storage)!;
  assert.equal(await inspectReturnReport(before,draft),"reopen");
  assert.equal(await inspectReturnReport(report("D"),draft),"different");
  assert.equal(await inspectReturnReport(after,draft),"recheck");
  const changed=structuredClone(after);
  changed.session.plan.manifestDigest="f".repeat(64);
  assert.equal(await inspectReturnReport(changed,draft),"modified");
  assert.equal(await inspectReturnReport(after,{...draft,tasks:["0".repeat(64)]}),"disjoint");
  assert.deepEqual(readMarker(storage),draft);
  const link=await confirmReturn(storage,after);
  assert.equal(await inspectReturnReport(after,link),"linked");
  assert.deepEqual(readMarker(storage),link);
  const same=await setup("participant",report("B"));
  await linkComparison(same.storage,same.before.session,same.fresh);
  assert.equal(await inspectReturnReport(same.after,readMarker(same.storage)),"unchanged");
  const redacted=structuredClone(after);
  redacted.evaluation!.results[0].samples[0].outputText="";
  assert.equal(await inspectReturnReport(redacted,draft),"unverified");
});
