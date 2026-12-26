import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import test from "node:test";
import { type FirstUseReceipt } from "@/features/benchmark/first-use";
import {
  makeFollowUp,
  returnSummary,
  reuseDecision,
  withFeedback,
  type FollowUpResult,
} from "@/features/benchmark/follow-up";
import { linkedRecord } from "@/features/benchmark/return-evidence";
import { reviewBreakdown } from "@/features/benchmark/blind-review";
import { buildUpgradePairs, type UpgradeVote } from "@/features/benchmark/upgrade-report";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

function trial(): FirstUseReceipt {
  return {
    schema: "studio.first-use.v1",
    participant: randomUUID(),
    kind: "participant",
    attempt: "first",
    seconds: [0, 5, 10, 15],
    blockedAt: null,
    problem: "无",
    outcome: "还没判断",
    helped: false,
  };
}
const response = (result: FollowUpResult) => makeFollowUp(trial(), result);

test("four different opportunities never display the rate; five require a new batch confirmation", async () => {
  const a = response("self");
  const records = [
    a,
    a,
    a.first,
    { ...a.first, attempt: "retest" },
    { ...a, first: { ...a.first, participant: a.first.participant.toUpperCase() } },
    response("declined"),
    response("reminded"),
    response("assisted"),
    response("lost"),
    response("none"),
    makeFollowUp({ ...trial(), seconds: [0] }, "self"),
    makeFollowUp({ ...trial(), kind: "internal" }, "self"),
    trial(),
  ];
  const summary = await returnSummary(records);
  assert.equal(summary.opportunities, 4);
  assert.equal(summary.incomplete, 1);
  assert.equal(summary.pending, 1);
  assert.equal(summary.totals.self, 1);
  assert.deepEqual(reuseDecision(summary, true), { remaining: 1, rate: null, action: null });
  const final = await returnSummary([...records, response("declined")]);
  assert.equal(final.opportunities, 5);
  assert.equal(reuseDecision(final, false).rate, null);
  assert.equal(reuseDecision(final, true).rate, 0.2);
  assert.match(reuseDecision(final, true).action!, /维护题包/);
  const tie = await returnSummary([
    a,
    response("self"),
    response("self"),
    response("assisted"),
    response("declined"),
    response("declined"),
  ]);
  assert.equal(reuseDecision(tie, true).rate, 0.5);
  assert.doesNotMatch(reuseDecision(tie, true).action!, /不足一半/);
});

test("annotated feedback stays optional, rejects conflicting answers and cannot smuggle free text", async () => {
  const a = response("self"),
    b = response("declined");
  assert.deepEqual(withFeedback(a), a);
  const yes = withFeedback(a, "changed"),
    no = withFeedback(b, "explain");
  assert.deepEqual((await returnSummary([a, yes, yes, no])).reasons, { changed: 1, explain: 1 });
  assert.throws(() => withFeedback(a, "time"));
  await assert.rejects(returnSummary([no, withFeedback(b, "find")]), /冲突/);
  await assert.rejects(returnSummary([{ ...yes, feedback: "private" }]));
  await assert.rejects(returnSummary([{ ...yes, note: "private" }]));
  await assert.rejects(returnSummary([{ ...yes, record: b }]));
  await assert.rejects(returnSummary([{ ...yes, record: no }]));
  assert.deepEqual(
    (await returnSummary([withFeedback(makeFollowUp({ ...trial(), kind: "internal" }, "self"), "confirmed")]))
      .reasons,
    {},
  );
});

test("unknown initiative counts once and triggers clarification when it can change the decision", async () => {
  const hash = (n: number) => createHash("sha256").update(String(n)).digest("hex");
  const run = (n: number) => ({
    report: hash(n),
    job: hash(n + 1),
    log: hash(n + 2),
    current: hash(1),
    candidate: hash(n + 3),
    pack: hash(2),
  });
  const first = trial();
  const proof = { first, pair: { before: run(10), after: run(20), common: 2 } };
  const linked = await linkedRecord(proof, null);
  const others = [response("self"), response("self"), response("assisted"), response("reminded")];
  const summary = await returnSummary([...others, first, linked, linked]);
  assert.equal(summary.opportunities, 5);
  assert.equal(summary.unknownOrigin, 1);
  assert.equal(reuseDecision(summary, true).rate, 0.4);
  assert.match(reuseDecision(summary, true).action!, /未说明/);
  const later = withFeedback(await linkedRecord(proof, "self"), "confirmed");
  const updated = await returnSummary([...others, linked, later]);
  assert.equal(reuseDecision(updated, true).rate, 0.6);
  assert.equal(updated.unknownOrigin, 0);
  assert.equal(updated.reasons.confirmed, 1);
  await assert.rejects(returnSummary([{ ...later, record: { ...linked, result: "self" } }]), /已更改/);
});

test("blind review lists the exact conflicting pair, excludes unrelated votes and deduplicates source groups", () => {
  const pairs = buildUpgradePairs(upgradeReportFixture(2, true, 2));
  const vote: UpgradeVote = {
    pairId: pairs[1].id,
    reason: "",
    choice: "candidate",
    check: { left: "baseline", baseline: "fail", candidate: "pass", judge: "tie" },
    swap: { left: "candidate", original: "baseline", reversed: "candidate" },
  };
  const report = reviewBreakdown(
    [
      vote,
      vote,
      { ...vote, pairId: pairs[0].id, check: { ...vote.check!, judge: "candidate" }, swap: undefined },
      { ...vote, pairId: pairs[2].id, choice: "skip" },
      { ...vote, pairId: "other" },
    ],
    pairs,
  );
  assert.equal(report.reviewed, 2);
  assert.equal(report.sources, 1);
  assert.equal(report.judgedSources, 1);
  assert.equal(report.allowed, 1);
  assert.equal(report.flips, 1);
  assert.deepEqual(report.issues, [
    { number: 2, id: pairs[1].id, reasons: ["换边后改选", "人评与裁判不同", "裁判放过事实错误"] },
  ]);
});
