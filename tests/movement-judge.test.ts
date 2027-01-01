import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultRules } from "@/features/agent/batch-types";
import { parseBatch } from "@/features/agent/batch-scope";
import type { Change, ChangeSet, Period } from "@/features/agent/movement-types";
import { movementReport } from "@/features/agent/movement-report";
import { movementCost } from "@/features/agent/movement-judge-cost";
import { emptyTrial, judgeMovement, type Trial, type ComparisonForm } from "@/features/agent/movement-judge";
import { judgeWords } from "@/features/agent/movement-judge-copy";
import { APP_LOCALES } from "@/lib/i18n";

const t0 =
  "ID,Group,Qty,Unit\n0012,A,12,kg\n0013,A,8,kg\n0014,B,8,kg\n0015,B,2,kg\n,A,20,kg\n,B,10,kg\n,,30,kg";
const t3 = "ID,Group,Qty,Unit\n0012,A,10,kg\n0013,A,8,kg\n0015,B,2,kg\n,A,18,kg\n,B,2,kg\n,,20,kg";
const t5 = t0.replace("0014", "0016");
const base = { rows: parseBatch(t0, "p1"), complete: true, excluded: [] };
const time = Date.parse("2026-01-01T00:00:00Z");
const period: Period = {
  zone: "+08:00",
  start: time,
  end: time + 1000000,
  view: "closing",
  deduct: "returned",
};
function change(step: number, op: Change["op"], more: Partial<Change>): Change {
  const at = time + step * 60000;
  return {
    id: "T" + step,
    key: "0012",
    op,
    source: "revision.csv",
    prev: "T0",
    at,
    published: at - 1000,
    received: at,
    ...more,
  };
}
const events = [
  change(1, "set", { qty: "10" }),
  change(2, "reverse", { key: "0014" }),
  change(3, "ship", { key: "0016", group: "B", unit: "kg", qty: "8", prev: "" }),
  change(4, "receive", { key: "0016", prev: "T3", qty: "8" }),
  change(5, "withdraw", { prev: "T1", target: "T1" }),
];
const set: ChangeSet = { period, events, kind: "changes", complete: true, warnings: [] };
function build(p: Partial<ChangeSet> = {}) {
  return movementReport(base, defaultRules(), { ...set, ...p });
}
const report = build();
function reply(p: Partial<Trial> = {}): Trial {
  return {
    ...emptyTrial(),
    complete: true,
    text: t5,
    proof: "request",
    received: events.map(() => "received"),
    ...p,
  };
}
function scenario(changes: Partial<ComparisonForm> = {}): ComparisonForm {
  return { same: true, a: reply(), b: reply(), critical: [], ...changes };
}

test("31–33 · file names, regenerated answers and session identifiers do not prove a particular revision", () => {
  assert.equal(report.final.complete, true);
  assert.equal(report.ledger.closing.received, "30");
  for (const proof of ["unknown", "regenerated", "session"] as const) {
    const r = judgeMovement(report, scenario({ a: reply({ proof }) }));
    assert.deepEqual([r.count, r.decision, r.requests, r.supply], [0, "supply", [], ["a"]]);
    assert.ok(r.a.input.every((g) => g === "unlinked"));
  }
});
test("31–33, 36 · reversed images, single screenshots, wrong branches and retroactive edits remain excluded", () => {
  for (const proof of ["older", "missing", "reversed", "single", "other"] as const) {
    const a = reply();
    a.received[3] = proof;
    a.received[4] = proof;
    const r = judgeMovement(report, scenario({ a }));
    assert.deepEqual(r.shared, [true, true, true, false, false]);
    assert.equal(r.count, 3);
    assert.equal(r.a.input[4], proof);
    assert.deepEqual(r.requests, ["a"]);
    assert.deepEqual(r.improvements, []);
  }
  const early = judgeMovement(report, scenario({ b: reply({ at: "2026-01-01T08:03:15" }) }));
  assert.deepEqual(early.b.input, ["received", "received", "received", "late", "late"]);
  assert.deepEqual(early.requests, ["b"]);
  const ambiguous = judgeMovement(report, scenario({ b: reply({ at: "2026-01-01" }) }));
  assert.ok(ambiguous.b.invalidTime);
  assert.equal(ambiguous.count, 0);
  const uncertain = build({
    events: events.map((e, i) =>
      i !== 4
        ? e
        : {
            ...e,
            receivedFrom: time,
            received: time + 86400000,
            publishedFrom: time,
            published: time + 86400000,
          },
    ),
  });
  const oneDay = judgeMovement(uncertain, scenario({ a: reply({ at: "2026-01-01T00:08Z" }) }));
  assert.equal(oneDay.a.input[4], "unknown");
  assert.deepEqual(oneDay.requests, []);
});
test("34, 39, 46 · pin the selected attempt despite a late T3 and another T5 under the same request", () => {
  const timeline = [
    "wait,R,T3,0,12",
    "wait,R,T5,1,5",
    "wait,R,T5,6,10",
    "wait,R,T5,6.0,10.0",
    "review,8,13",
    "evidence,12,14",
    "redo,14,16",
  ].join("\n");
  const cost = movementCost(timeline);
  assert.equal(cost.attempts.length, 3);
  assert.equal(cost.duplicates, 1);
  assert.equal(cost.attempts[0].late, true);
  assert.equal(cost.attempts[1].rerun, true);
  assert.equal(cost.attempts[2].retry, true);
  assert.deepEqual(cost.times, {
    wait: 12,
    retries: 1,
    retryWait: 4,
    review: 5,
    evidence: 2,
    redo: 2,
    overlap: 13,
    total: 16,
  });
  const a = reply({ timeline, accounted: true });
  let r = judgeMovement(report, scenario({ a }));
  assert.equal(r.a.attemptUnknown, true);
  assert.equal(r.count, 0);
  a.selected = cost.attempts[0].id;
  r = judgeMovement(report, scenario({ a }));
  assert.equal(r.count, 3);
  assert.deepEqual(r.requests, ["a"]);
  a.selected = cost.attempts[2].id;
  r = judgeMovement(report, scenario({ a, b: reply({ timeline: "review,0,4", accounted: true }) }));
  assert.equal(r.count, 5);
  assert.equal(r.costDelta, 12);
  assert.equal(r.decision, "keep");
  assert.equal(r.steps.length, 5);
  assert.deepEqual(r.requests, []);
});
test("35, 46 · regrade stale references offline from the selected answer, no change to the archived verdict", () => {
  const b = reply({ text: t0, previous: { version: "T3", score: "100%", verdict: "pass" } });
  const old = structuredClone(b);
  const r = judgeMovement(report, scenario({ b }));
  assert.deepEqual(
    [r.b.stale, r.b.changed, r.b.status, r.requests, r.b.ledgerCheck.total.status],
    [true, true, "fail", [], "pass"],
  );
  assert.deepEqual(b, old);
});
test("37 · an obsolete key blocks the candidate even at equal totals. A missing critical notice prompts a receipt check", () => {
  const b = reply({ text: t0 }),
    critical = [false, true];
  const r = judgeMovement(report, scenario({ b, critical }));
  assert.equal(r.b.blocked, true);
  assert.equal(r.decision, "block");
  assert.equal(r.b.handling[1], "fail");
  b.received[1] = "unknown";
  const x = judgeMovement(report, scenario({ b, critical }));
  assert.deepEqual([x.b.blocked, x.decision, x.requests], [false, "supply", []]);
});
test("36–40 · isolate the effect of restoring inputs, identify changed keys only with complete matched conditions", () => {
  const a = reply({ text: t0 });
  a.received[3] = "missing";
  a.received[4] = "other";
  let r = judgeMovement(report, scenario({ a }));
  assert.deepEqual([r.decision, r.count, r.requests, r.improvements], ["supply", 3, ["a"], []]);
  r = judgeMovement(report, scenario({ a: reply({ repaired: true }) }));
  assert.equal(r.decision, "process");
  assert.equal(r.improvements.length, 0);
  r = judgeMovement(report, scenario({ a: reply({ text: t0 }) }));
  assert.equal(r.decision, "prefer");
  assert.deepEqual(r.improvements.map((l) => l.key).sort(), ["0014", "0016"]);
  r = judgeMovement(report, scenario({ same: false, a: reply({ text: t0 }) }));
  assert.equal(r.decision, "wait");
  assert.equal(r.improvements.length, 0);
  assert.equal(
    judgeMovement(report, scenario({ a: reply({ text: t0 }), b: reply({ text: t0 }) })).decision,
    "wait",
  );
});
test("37, 46 · in-transit amounts and history claims are checked separately from the closing table", () => {
  const p = build({ events: events.slice(0, 3) });
  assert.equal(judgeMovement(p, scenario({ a: reply({ text: t3 }) })).a.status, "unknown");
  assert.equal(judgeMovement(p, scenario({ a: reply({ text: t3, transit: "0" }) })).a.status, "fail");
  assert.equal(judgeMovement(p, scenario({ a: reply({ text: t3, transit: "8.00" }) })).a.status, "pass");
  const h = build({ period: { ...period, view: "history" } });
  assert.equal(judgeMovement(h, scenario()).b.status, "unknown");
  const b = reply({ history: ["pass", "pass", "pass", "pass", "fail"] });
  assert.equal(judgeMovement(h, scenario({ b })).b.status, "fail");
  const n = build({ period: { ...period, view: "net" } });
  assert.equal(judgeMovement(n, scenario({ b: reply({ net: "0" }) })).b.status, "pass");
  assert.equal(judgeMovement(n, scenario({ b: reply({ net: "8" }) })).b.status, "fail");
});
test("39–40 · missing intervals and malformed or partial answers never imply cost savings", () => {
  for (const raw of [
    "wait,r,T5,5,1",
    "review,2,NaN",
    "redo,-1,0",
    "1e9",
    "review,0,6000000",
    "wait,,T3,0,1",
    "review,0,2\nreview,3,",
  ]) {
    assert.ok(movementCost(raw).invalid);
    assert.equal(movementCost(raw).times, undefined);
  }
  assert.equal(movementCost("wait,r,T5,0.102,1.240\nreview,1,2").times?.total, 1.898);
  assert.ok(judgeMovement(report, scenario({ a: reply({ text: "?" }) })).a.invalid);
  assert.equal(judgeMovement(report, scenario({ b: reply({ complete: false }) })).costDelta, undefined);
  assert.equal(judgeMovement(build({ complete: false }), scenario()).decision, "wait");
  assert.equal(judgeMovement(build({ kind: "partial", snapshot: base }), scenario()).decision, "wait");
  assert.equal(judgeMovement(build({ kind: "full", snapshot: base }), scenario()).count, 0);
});
test("47 · five localizations have distinct explanations of the decision and the evidence", () => {
  for (const key of ["heading", "process", "hint", "matched", "accounted"] as const)
    assert.equal(new Set(APP_LOCALES.map((l) => judgeWords(l)[key])).size, 5, key);
});
