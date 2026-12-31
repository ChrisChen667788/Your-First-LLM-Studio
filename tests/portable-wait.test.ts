import test from "node:test";
import assert from "node:assert/strict";
import { analyzeWait, waitSummary, type WaitRun } from "@/features/benchmark/portable-wait";

function run(request: string, patch: Partial<WaitRun> = {}): WaitRun {
  return {
    request,
    digest: "digest-" + request,
    side: "A",
    line: 7,
    critical: true,
    clock: "privateClock",
    started: 0,
    visible: 20,
    ended: 100,
    input: 80,
    preflight: false,
    cache: "fresh",
    status: "complete",
    complete: true,
    pass: true,
    repaired: false,
    ...patch,
  };
}
const read = (...runs: WaitRun[]) => analyzeWait(runs, 20, 100);
const requestFailed = { complete: false, pass: false, visible: null, status: "interrupted" };

test("26–28 · upstream elapsed never substitutes for client time, hit and unknown remain separate", () => {
  const a = run("a", { upstream: 4200 });
  const b = run("b", { cache: "hit", line: 9, upstream: 0 });
  const c = run("c", { cache: "unknown", line: 10 });
  const report = read(a, b, c);
  assert.deepEqual(
    report.rows.map((r) => [r.usable, r.runs[0].upstream]),
    [
      [100, 4200],
      [100, 0],
      [100, undefined],
    ],
  );
  assert.deepEqual([report.A.fresh, report.A.hit, report.A.unknown], [1, 1, 1]);
  for (const cache of ["hit", "unknown"] as const) {
    const result = read(a, run("d", { side: "B", cache }));
    assert.equal(result.pairs, 0);
    assert.equal(result.delta, undefined);
    assert.equal(result.rows[1].action, "logs");
  }
});

test("29 · an answer copy adds no attempt or pair even when relabelled", () => {
  const a = run("a");
  const report = read(a, { ...a }, { ...a, request: "copy" });
  assert.deepEqual([report.duplicates, report.conflicts, report.A.fresh, report.A.total], [2, 0, 1, 1]);
  const wrongSide = read(a, { ...a, request: "copy", side: "B" });
  assert.equal(wrongSide.pairs, 0);
  assert.equal(wrongSide.conflicts, 2);
  assert.ok(wrongSide.rows.every((r) => r.usable === undefined && r.action === "logs"));
  for (const patch of [{ digest: "another" }, { clock: "other" }, { ended: 101 }, { cache: "hit" as const }]) {
    const collision = read(a, { ...a, ...patch });
    assert.equal(collision.conflicts, 1);
    assert.equal(collision.A.lower, 0);
    assert.equal(collision.rows[0].active, undefined);
  }
});

test("29 · no-content logs are distinct by request, reimport stays a duplicate", () => {
  const empty = { ...requestFailed, digest: "same-empty-sha256", cache: "unknown" as const };
  const a = run("a", { ...empty, status: "blocked", preflight: true });
  const b = { ...a, request: "b" };
  const c = run("c", { ...empty, status: "timeout" });
  const d = { ...c, request: "d" };
  const report = read(a, b, c, d, d);
  assert.deepEqual(
    [report.duplicates, report.conflicts, report.A.total, report.A.preflight, report.A.unknown],
    [1, 0, 1, 2, 2],
  );
  assert.deepEqual([report.A.upper, report.rows[0].failed, report.rows[0].runs.length], [0, 100, 4]);
});

test("30,37 · a repaired answer never creates a raw pass or unmeasured zero-cost edit", () => {
  const a = run("a", { pass: false, repaired: true, manual: 40 });
  const b = run("b", { started: 200, visible: 220, ended: 250 });
  const one = read(a);
  assert.equal(one.A.passed, 0);
  assert.equal(one.A.repaired, 1);
  assert.equal(one.rows[0].usable, undefined);
  assert.equal(one.rows[0].repaired, 140);
  assert.equal(one.rows[0].manual, 40);
  const replay = read(a, b).rows[0];
  assert.equal(replay.repaired, 140);
  assert.equal(replay.usable, 250);
  assert.equal(replay.active, 150);
  assert.equal(replay.manual, 40);
  const missing = read({ ...a, manual: null }).rows[0];
  assert.equal(missing.repaired, undefined);
  assert.equal(missing.manual, undefined);
  assert.equal(missing.action, "logs");
  assert.equal(read({ ...a, manual: 0 }).rows[0].repaired, 100);
});

test("31–33 · inclusive first and finish bounds, including failures, timeouts and missing times", () => {
  const data = [
    run("a"),
    run("b", { line: 8, visible: 21 }),
    run("c", { line: 9, ended: 101 }),
    run("d", { line: 10, pass: false }),
    run("e", { line: 11, ...requestFailed, status: "timeout" }),
    run("f", { line: 12, visible: null }),
    run("g", { line: 13, ended: null }),
    run("h", { line: 14, visible: null, ended: 101 }),
  ];
  const report = read(...data);
  assert.deepEqual(
    report.rows.map((r) => r.onTime),
    ["yes", "no", "no", "no", "no", "unknown", "unknown", "no"],
  );
  assert.deepEqual([report.A.total, report.A.lower, report.A.upper, report.A.failed], [8, 1, 3, 2]);
  assert.equal(analyzeWait(data, 19, 100).A.lower, 0);
  assert.equal(analyzeWait(data, 20, 99).A.lower, 0);
  assert.equal(analyzeWait(data, 21, 101).A.lower, 3);
  assert.equal(report.rows[6].action, "logs");
});

test("34,39 · speed comparison requires a common question, input band and fresh observations", () => {
  const left = run("left", { input: 511 });
  const right = run("right", { side: "B", clock: "other", started: 990, visible: 990, ended: 1110 });
  const report = read(left, right, run("a", { line: 9 }), run("b", { side: "B", line: 9, ended: 40 }));
  assert.deepEqual([report.pairs, report.delta], [2, -20]);
  for (const patch of [
    { line: 9 },
    { input: 512 },
    { input: null },
    { input: -1 },
    { cache: "hit" as const },
    { cache: "unknown" as const },
    { pass: false },
    { complete: false },
    { ended: undefined },
  ]) {
    const mismatch = read(left, { ...right, ...patch });
    assert.equal(mismatch.pairs, 0);
    assert.equal(mismatch.delta, undefined);
  }
});

test("35,36 · an early failure cannot supply the first character for a later success", () => {
  const slow = run("failure", { ...requestFailed, visible: 10, ended: 150 });
  const retry = run("retry", { started: 40, visible: 45, ended: 70 });
  const report = read(retry, slow);
  const row = report.rows[0];
  assert.equal(row.slowCritical, true);
  assert.equal(row.runs[0].request, slow.request);
  assert.deepEqual([row.first, row.firstUsable, row.usable, row.onTime], [10, 45, 70, "no"]);
  assert.equal(read({ ...slow, critical: false }).rows[0].slowCritical, false);
  assert.equal(read({ ...slow, ended: 100 }).rows[0].slowCritical, false);
  assert.equal(read({ ...slow, visible: 21, ended: 99 }).rows[0].slowCritical, true);
});

test("36,38,45 · retry spans retain idle gaps and the running union removes overlaps only within one clock", () => {
  const a = run("a", { ...requestFailed, started: 100, ended: 200 });
  const b = run("b", { ...requestFailed, started: 140, ended: 210 });
  const c = run("c", { ...requestFailed, started: 150, ended: 180 });
  const d = run("d", { started: 250, visible: 260, ended: 290 });
  const entries = Object.freeze([d, c, a, b]);
  const row = analyzeWait(entries, 180, 200).rows[0];
  assert.deepEqual(
    [row.usable, row.first, row.elapsed, row.active, row.failed, row.manual],
    [190, 160, 190, 150, 110, undefined],
  );
  assert.deepEqual(entries, [d, c, a, b]);
  assert.equal(row.onTime, "yes");
  const mixed = read(a, b, c, { ...d, clock: "different" }).rows[0];
  assert.equal(mixed.conflict, true);
  assert.equal(mixed.action, "logs");
  assert.deepEqual(
    [mixed.usable, mixed.active, mixed.failed, mixed.elapsed, mixed.onTime],
    [undefined, undefined, undefined, undefined, "unknown"],
  );
});

test("40,41 · recover timing evidence before recommending new inference and preserve the grade", () => {
  const correct = Object.freeze(run("a", { visible: 21, ended: 101 }));
  const late = read(correct);
  assert.equal(late.rows[0].action, "none");
  assert.equal(late.A.passed, 1);
  assert.equal(late.A.upper, 0);
  assert.equal(correct.pass, true);
  const failed = run("b", { pass: false });
  assert.equal(read(failed).rows[0].action, "retry");
  assert.equal(read({ ...failed, visible: null }).rows[0].action, "logs");
  assert.equal(read({ ...failed, input: null }).rows[0].action, "logs");
  assert.equal(read({ ...failed, cache: "unknown" }).rows[0].action, "logs");
});

test("42 · removing a slow failure excludes the same question on both sides and leaves full totals unchanged", () => {
  const report = read(
    run("a"),
    run("b", { side: "B" }),
    run("c", { line: 8, ...requestFailed, ended: 200 }),
    run("d", { line: 8, side: "B" }),
  );
  assert.equal(report.slowest?.line, 8);
  assert.equal(report.slowest?.A.total, 1);
  assert.equal(report.slowest?.B.total, 1);
  assert.equal(report.slowest?.A.failed, 0);
  assert.equal(report.A.total, 2);
  assert.equal(report.A.failed, 1);
  assert.equal(read().slowest, undefined);
  assert.equal(read(run("a", { ended: null })).slowest, undefined);
});

test("43 · exported summary contains only counts, never timing values or identifiers", () => {
  const report = read(
    run("privateRequest", { line: 1024, started: 918230, visible: 918240, ended: 920000, status: "privateState" }),
  );
  const raw = waitSummary(report);
  assert.doesNotMatch(raw, /private|digest|1024|9182|920000|1770|delta|slowest|rows/);
  assert.deepEqual(JSON.parse(raw), {
    format: "studio.wait-counts.v1",
    A: report.A,
    B: report.B,
    duplicates: 0,
    conflicts: 0,
    pairs: 0,
  });
});

test("46 · exact zero remains visible, invalid bounds and durations cannot manufacture an on-time answer", () => {
  const fast = run("a", { visible: 0, ended: 0 });
  const report = analyzeWait([fast], 0, 0);
  assert.equal(report.A.lower, 1);
  assert.equal(report.rows[0].active, 0);
  assert.equal(report.rows[0].usable, 0);
  for (const patch of [
    { started: 4 },
    { visible: 1 },
    { ended: Infinity },
    { manual: -1 },
    { ended: NaN },
    { ended: 2 ** 54 },
  ]) {
    const rejected = read({ ...fast, ...patch });
    assert.equal(rejected.conflicts, 1);
    assert.equal(rejected.A.lower, 0);
  }
  for (const n of [Infinity, NaN, -1]) assert.throws(() => analyzeWait([fast], n, 0), RangeError);
});

test("33 · missing frames keep observed lower bounds on late arrivals", () => {
  const a = run("a", { visible: null, firstByte: 21 });
  const b = run("b", { visible: null, sent: 24 });
  assert.equal(read(a).A.upper, 0);
  assert.equal(read(b).A.upper, 0);
  assert.equal(read({ ...a, firstByte: 20 }).A.upper, 1);
  assert.equal(analyzeWait([run("c", { visible: 12, ended: null })], 50, 10).A.upper, 0);
});

test("39 · distinct requests remain countable on unrelated clocks, with no inferred span", () => {
  const totals = read(run("a"), run("b", { clock: "different" }));
  assert.equal(totals.A.fresh, 2);
  assert.equal(totals.A.total, 1);
  assert.equal(totals.rows[0].active, undefined);
  assert.equal(totals.rows[0].usable, undefined);
});

test("40,43 · inconclusive interruptions favor recovering logs and the export uses a count allowlist", () => {
  const report = read(run("a", requestFailed));
  assert.equal(report.rows[0].action, "logs");
  const A = { ...report.A, source: "sensitive", observed: 12345678 };
  assert.doesNotMatch(waitSummary({ ...report, A }), /sensitive|observed|12345678/);
});

test("32,33,43 · scoped exports include untimed tasks in the upper bound without exposing line numbers", () => {
  const report = read(run("a"), run("b", { line: 12, pass: false }), run("c", { line: 12, pass: false }));
  const raw = waitSummary(report, { A: [7, 12, 148], B: [148] });
  const { A, B } = JSON.parse(raw);
  assert.deepEqual([A.total, A.timed, A.missing, A.lower, A.upper, A.failed], [3, 2, 1, 1, 2, 1]);
  assert.deepEqual([B.total, B.timed, B.missing, B.lower, B.upper, B.failed], [1, 0, 1, 0, 1, 0]);
  assert.deepEqual([A.attempts, B.attempts], [3, 0]);
  assert.doesNotMatch(raw, /148|12/);
});
