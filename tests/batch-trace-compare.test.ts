import assert from "node:assert/strict";
import test from "node:test";
import { defaultRules, type BatchRow } from "@/features/agent/batch-types";
import {
  assess,
  compareBatch,
  emptySubmission,
  type Snapshot,
  type Submission,
} from "@/features/agent/batch-review";
import { createTrace, type TraceForm } from "@/features/agent/batch-trace";
import { parseBatch } from "@/features/agent/batch-scope";

const columns = "ID,Group,Qty,Unit,Kind,Refs\n";
const first = columns + "0012,甲,12,kg,detail,\n0013,甲,8,kg,detail,\n,甲,20,kg,subtotal,";
const second = columns + "0014,乙,8,kg,detail,\n0015,乙,2,kg,detail,\n,乙,10,kg,subtotal,\n,,30,kg,total,";
const originals = [...parseBatch(first, "p1"), ...parseBatch(second, "p2")];
const snapshot: Snapshot = {
  manifest: { rows: originals, excluded: [], complete: true },
  rules: { ...defaultRules(), citations: true },
  required: { critical: [], must: [] },
};
const answer = parseBatch(
  columns +
    [
      "0013,甲,8,kg,detail,",
      "0012,甲,12,kg,detail,",
      "0014,乙,8,kg,detail,",
      "0015,乙,2,kg,detail,",
      ",甲,20,kg,subtotal,p1r1 p1r2",
      ",乙,10,kg,subtotal,p2r1 p2r2",
      ",,30,kg,total,#ar5 #ar6",
    ].join("\n"),
  "a",
);
function submission(rows: BatchRow[] = answer, patch: Partial<TraceForm> = {}): Submission {
  return {
    ...emptySubmission(),
    rows,
    linked: true,
    timing: "same",
    labor: "3",
    form: { ...createTrace(), linked: true, all: true, finish: "complete", ...patch },
  };
}
test("26–30, 46 · misplaced citations are distinct from arithmetic and optional when not required", () => {
  const cited = submission(answer, { refs: { ar5: "p1r1 p2r1" } });
  const result = assess(snapshot, cited);
  assert.equal(result.audit.status, "pass");
  assert.equal(result.trace.citation, "fail");
  assert.equal(result.status, "fail");
  assert.deepEqual(result.trace.references.find((x) => x.id === "ar5")?.misplaced, ["p2r1"]);
  const optional = assess({ ...snapshot, rules: { ...snapshot.rules, citations: false } }, cited);
  assert.equal(optional.trace.citation, "fail");
  assert.equal(optional.status, "pass");
  const pair = compareBatch(snapshot, { a: cited, b: submission() }, true);
  assert.equal(pair.decision, "prefer");
  assert.deepEqual(pair.retries, []);
  const wrong = assess(snapshot, submission(answer.map((r) => (r.id === "ar5" ? { ...r, value: "21" } : r))));
  assert.equal(wrong.audit.status, "fail");
  assert.equal(wrong.trace.citation, "pass");
});
test("31–32, 35–36, 46 · loss before delivery excludes just that row from the fair subset", () => {
  const short = answer.filter((r) => r.key !== "0014");
  const a = submission(short, {
    all: false,
    transcribed: "p1r1 p1r2 -p2r1 p2r2",
    retrieved: "p1r1 p1r1 p2r2",
    actual: "p1r1 p1r2 -p2r1 p2r2",
  });
  const pair = compareBatch(snapshot, { a, b: submission() }, true);
  assert.equal(pair.a.status, "fail");
  assert.deepEqual(pair.a.trace.gaps, [
    { id: "p2r1", from: "source", to: "transcribed", missing: ["transcribed", "actual"] },
  ]);
  assert.deepEqual(pair.a.audit.missing, ["p2r1"]);
  assert.deepEqual(pair.a.trace.missing, ["p2r1"]);
  assert.deepEqual(
    pair.included.map((r) => r.key),
    ["0012", "0013", "0015"],
  );
  assert.equal(pair.comparable, false);
  assert.equal(pair.net, undefined);
  assert.equal(pair.decision, "supply");
  assert.deepEqual(pair.retries, ["a"]);
  const delivered = assess(snapshot, submission(short));
  assert.equal(delivered.trace.gaps[0].to, "answer");
  const rejected = assess(
    snapshot,
    submission(short, { all: false, actual: "p1r1 p1r2", receipt: "rejected", refused: "p2" }),
  );
  assert.deepEqual(rejected.trace.missing, ["p2r1", "p2r2"]);
  assert.ok(rejected.trace.gaps.every((g) => g.to !== "answer"));
});
test("33, 46 · two incomplete outputs need the tail before classifying a model omission", () => {
  for (const finish of ["stream", "export"] as const) {
    const partial = submission(answer.slice(0, 3), { finish });
    const pair = compareBatch(snapshot, { a: submission(), b: partial }, true);
    assert.deepEqual(pair.b.audit.missing, []);
    assert.ok(pair.b.audit.pending.includes("p2r2"));
    assert.deepEqual(pair.b.trace.gaps, [{ id: "p2r2", from: "actual", to: finish, missing: [] }]);
    assert.equal(pair.b.status, "unknown");
    assert.equal(pair.comparable, false);
    // An incomplete export can be retrieved again without new inference.
    assert.deepEqual(pair.retries, finish === "stream" ? ["b"] : []);
    assert.equal(pair.net, undefined);
  }
});
test("34, 46 · judge coverage counts original rows independently of claimed score", () => {
  const result = assess(
    snapshot,
    submission(answer, { verdicts: "p1r1=1 p1r1=1 p2r1=1 p2r2=1", score: "100%" }),
  );
  assert.equal(result.trace.judged.length, 3);
  assert.equal(result.trace.score, "100%");
  assert.equal(result.trace.received.length, 4);
  assert.equal(result.audit.covered.length, 4);
});
