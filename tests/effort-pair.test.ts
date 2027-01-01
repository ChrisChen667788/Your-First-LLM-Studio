import test from "node:test";
import assert from "node:assert/strict";
import {
  activeLimits,
  checkBudget,
  effortReport,
  maxRows,
  noLimits,
  numberField,
  startDraft,
  timeline,
  workSplit,
} from "@/features/agent/effort-pair";
import type { BlindDigest, FairAttempt, FairContext } from "@/features/agent/fair-workflow";

function setup() {
  const initial: FairAttempt = {
    ordinal: 1,
    selected: true,
    branches: 1,
    visible: 1,
    status: "success",
    edited: false,
    clarifications: 0,
    startMs: 0,
    endMs: 10000,
    deliveredMs: 18000,
  };
  const ctx: FairContext = {
    token: "PRIVATE_PAIR",
    caseToken: "PRIVATE_CASE",
    baselineToken: "PRIVATE_A",
    candidateToken: "PRIVATE_B",
    sample: true,
    mode: "delivery",
    limit: 0,
    comparability: "same",
    complete: { a: true, b: true },
    risk: { a: false, b: false },
    attempts: {
      a: [initial],
      b: [
        {
          ...initial,
          ordinal: 2,
          startMs: 8000,
          endMs: 14000,
          deliveredMs: 17000,
          edited: true,
          clarifications: 1,
        },
        { ...initial, selected: false, status: "failed", visible: 0, endMs: 12000, deliveredMs: undefined },
      ],
    },
  };
  const draft = startDraft();
  draft.limits = { deadline: "17", requests: "2", interactions: "2" };
  draft.a.work = [{ kind: "check", start: "10", end: "18" }];
  draft.b.work = [
    { kind: "clarify", start: "6", end: "8" },
    { kind: "edit", start: "14", end: "17" },
  ];
  draft.a.confirmed = draft.b.confirmed = true;
  const a = () => timeline(ctx, "a", draft.a),
    b = () => timeline(ctx, "b", draft.b);
  return { ctx, initial, draft, a, b, chosen: ctx.attempts.b[0], other: ctx.attempts.b[1] };
}

test("01–05 · read only one selected visible reply per side, honor the upstream ceiling", () => {
  const { ctx, draft, initial, other, a, b } = setup();
  const snapshot = structuredClone(ctx);
  assert.equal(effortReport(ctx, draft).rows.a.choice?.source, initial);
  assert.deepEqual(ctx, snapshot);
  initial.selected = false;
  assert.ok(a().needs.includes("selection"));
  assert.equal(a().elapsed, null);
  other.selected = true;
  assert.equal(b().choice, undefined);
  initial.selected = true;
  initial.visible = 0;
  assert.equal(a().complete, false);
  ctx.mode = "first";
  assert.equal(activeLimits(ctx, draft.limits).requests, 1);
  ctx.mode = "equal";
  ctx.limit = 3;
  assert.equal(activeLimits(ctx, draft.limits).requests, 2);
  assert.equal(activeLimits(ctx, noLimits()).requests, 3);
  assert.equal(activeLimits(ctx, { ...draft.limits, requests: "15" }).requests, 3);
  assert.equal(activeLimits(ctx, { ...draft.limits, requests: "0" }).requests, 0);
});

test("06–07 · branches and file order do not inflate attempts, missing or duplicate ordinals invalidate counts", () => {
  const { b, chosen, other, ctx } = setup();
  chosen.branches = 3;
  chosen.visible = 2;
  assert.deepEqual(
    b().jobs.map((j) => j.i),
    [1, 0],
  );
  assert.deepEqual(b().counts, {
    observed: 2,
    branches: 4,
    visible: 2,
    failed: 1,
    rejected: 0,
    late: 0,
    after: 0,
    clarifications: 1,
  });
  assert.equal(b().requests, 2);
  for (const ord of [1, undefined, 3]) {
    chosen.ordinal = ord;
    assert.ok(b().needs.includes("order"));
    assert.equal(b().requests, null);
  }
  chosen.ordinal = 2;
  other.startMs = 9000;
  assert.ok(b().errors.has("0-start"));
  other.startMs = 0;
  ctx.complete.b = false;
  assert.equal(b().elapsed, null);
  assert.ok(b().needs.includes("coverage"));
  ctx.attempts.b = [];
  assert.equal(b().complete, false);
});

test("08–10 · missing clock fields can be supplied without rewriting imported times or guessing delivery", () => {
  const { draft, initial, a } = setup();
  initial.startMs = undefined;
  initial.deliveredMs = undefined;
  draft.a.queue = "0";
  assert.equal(a().elapsed, null);
  draft.a.corrections[0] = { start: "2", end: "5", delivery: "9" };
  assert.ok(a().errors.has("0-delivery"));
  assert.equal(a().jobs[0].end, 10000);
  draft.a.corrections[0].delivery = "18";
  assert.equal(a().elapsed, 18000);
  draft.a.queue = "2.001";
  assert.ok(a().needs.includes("queue"));
  assert.equal(a().elapsed, null);
  draft.a.queue = "";
  assert.equal(a().elapsed, 16000);
  initial.startMs = 0;
  assert.equal(a().elapsed, 18000);
  initial.endMs = undefined;
  assert.equal(a().jobs[0].end, 5000);
  delete draft.a.corrections[0].end;
  assert.equal(a().split, null);
  assert.equal(a().complete, false);
  draft.a.corrections[0].end = "10";
  assert.equal(a().complete, true);
  initial.startMs = 12000;
  assert.ok(a().needs.includes("timing"));
  initial.startMs = -1;
  assert.ok(a().errors.has("0-start"));
});

test("11–15 · failed, late, rejected, unfinished and post-delivery requests", () => {
  const { ctx, b, other, chosen } = setup();
  chosen.status = "late";
  other.status = "rejected";
  assert.equal(b().complete, true);
  assert.equal(b().counts.late, 1);
  assert.equal(b().counts.rejected, 1);
  chosen.status = "rejected";
  assert.ok(b().needs.includes("selection"));
  chosen.status = "success";
  other.status = "unknown";
  assert.equal(b().complete, false);
  assert.ok(b().needs.includes("incomplete"));
  other.status = "failed";
  other.endMs = 20000;
  assert.equal(b().split?.gross, 23000);
  assert.equal(b().tail, 3000);
  assert.equal(b().elapsed, 17000);
  const late = { ...other, ordinal: 3, startMs: 17001 };
  ctx.attempts.b.push(late);
  assert.equal(b().requests, 2);
  assert.equal(b().counts.after, 1);
  late.startMs = 17000;
  assert.equal(b().requests, 3);
  assert.equal(b().counts.after, 0);
  assert.equal(b().tail, 6000);
  assert.equal(b().split?.gross, 23000);
  chosen.startMs = 0;
  assert.equal(b().split?.duplicate, 14000);
});

test("16–20 · overlapping checks, explicit intervention, omitted edits and unknown hands-on time", () => {
  const { a, b, other, draft } = setup();
  draft.a.work = [];
  draft.a.confirmed = false;
  assert.equal(a().human, null);
  draft.a.confirmed = true;
  assert.equal(a().human, 0);
  assert.equal(a().interactions, 0);
  other.clarifications = 1;
  assert.equal(b().counts.clarifications, 1);
  assert.equal(b().complete, true);
  draft.b.work.pop();
  assert.ok(b().needs.includes("missingAction"));
  assert.equal(b().interactions, null);
  draft.b.work = [{ kind: "edit", start: "14", end: "17" }];
  assert.ok(b().needs.includes("missingAction"));
  draft.b.work.push(
    { kind: "clarify", start: "6", end: "8" },
    { kind: "pick", start: "13", end: "16" },
    { kind: "retry", start: "8", end: "9" },
    { kind: "check", start: "14", end: "17" },
  );
  assert.equal(b().interactions, 4);
  assert.equal(b().human, 7000);
  for (const [start, end] of [
    ["14", "18"],
    ["10", "9"],
    ["", "1"],
  ]) {
    draft.b.work[0] = { kind: "edit", start, end };
    assert.ok(b().errors.has("event-0"));
    assert.equal(b().human, null);
  }
  draft.a.work = Array.from({ length: maxRows }, () => ({ kind: "check", start: "0", end: "0" }));
  assert.equal(a().complete, true);
  draft.a.work.push(draft.a.work[0]);
  assert.ok(a().needs.includes("event"));
});

test("21–25 · account for overlap, idle gaps and lag to delivery after first usable answer", () => {
  const { a, b, draft } = setup();
  assert.deepEqual(b().split, {
    gross: 18000,
    machine: 14000,
    human: 5000,
    occupied: 17000,
    duplicate: 4000,
    both: 2000,
    modelOnly: 12000,
    humanOnly: 3000,
    gap: 0,
  });
  assert.equal(b().lag, null);
  for (const s of ["13.999", "17.001", "-1"]) {
    draft.b.ready = s;
    assert.equal(b().lag, null);
    assert.ok(b().needs.includes("ready"));
  }
  draft.b.ready = "14";
  assert.equal(b().lag, 3000);
  draft.b.ready = "17";
  assert.equal(b().lag, 0);
  draft.a.work[0].start = "15";
  assert.equal(a().split?.gap, 5000);
});

test("26–35 · strict boundaries, simultaneous overruns, no retries or editing", () => {
  const { ctx, draft, b } = setup();
  const r = effortReport(ctx, draft);
  assert.deepEqual(
    r.scenarios.map((x) => [x.deadline, x.a.over, x.b.over]),
    [
      [16999, true, true],
      [17000, true, false],
      [17999, true, false],
      [18000, false, false],
    ],
  );
  assert.equal(r.once.b.over, true);
  assert.equal(r.handsOff.b.over, true);
  assert.equal(r.handsOff.a.over, true);
  assert.equal(r.elapsedDiff, -1000);
  assert.equal(r.humanDiff, -3000);
  assert.deepEqual(checkBudget(b(), { deadline: 16000, requests: 1, interactions: 0 }), {
    over: true,
    extra: { deadline: 1000, requests: 1, interactions: 2 },
  });
  draft.limits = { deadline: "18", requests: "0", interactions: "0" };
  const zero = effortReport(ctx, draft);
  assert.equal(zero.current.a.over, true);
  assert.equal(zero.once.a.over, false);
  assert.equal(zero.once.b.over, true);
  draft.limits = noLimits();
  assert.equal(effortReport(ctx, draft).current.b.over, null);
  draft.b.confirmed = false;
  assert.equal(effortReport(ctx, draft).humanDiff, null);
  assert.equal(checkBudget(b(), { deadline: 17000, requests: 2, interactions: 0 }).over, null);
  assert.equal(checkBudget(b(), { deadline: 16999, requests: 2, interactions: 0 }).over, true);
  assert.equal(checkBudget(b(), { deadline: 16999, requests: undefined, interactions: null }).over, null);
});

test("31 · simultaneous delivery at zero produces one inclusive boundary, no negative trial", () => {
  const { ctx, draft } = setup();
  for (const side of ["a", "b"] as const) {
    ctx.attempts[side] = [{ ...ctx.attempts.a[0], endMs: 0, deliveredMs: 0 }];
    draft[side].work = [];
  }
  draft.limits = { deadline: "0", requests: "1", interactions: "0" };
  const r = effortReport(ctx, draft);
  assert.equal(r.scenarios.length, 1);
  assert.equal(r.scenarios[0].deadline, 0);
  assert.equal(r.current.a.over, false);
  assert.equal(r.current.b.over, false);
});

test("36–42 · matching blind results only, safety and disagreement retained, no identifiers or raw times in summary", () => {
  const { ctx, draft } = setup();
  const blind: BlindDigest = {
    token: "PRIVATE_STALE",
    verified: true,
    risk: { a: false, b: true },
    outcome: { a: "pass", b: "pass" },
    disagreement: false,
  };
  const check = () => effortReport(ctx, draft, blind);
  assert.equal(check().source, undefined);
  assert.equal(check().risk, false);
  assert.equal(check().disputed, true);
  blind.token = ctx.token;
  assert.equal(check().risk, true);
  assert.equal(check().disputed, false);
  blind.risk.b = false;
  ctx.risk.a = true;
  assert.equal(check().risk, true);
  blind.disagreement = true;
  assert.equal(check().disputed, true);
  blind.disagreement = false;
  blind.outcome.a = "unknown";
  assert.equal(check().disputed, true);
  ctx.comparability = "different";
  assert.equal(check().sidesDiffer, true);
  assert.deepEqual(check().digest, {
    token: ctx.token,
    complete: { a: true, b: true },
    elapsedMs: { a: 18000, b: 17000 },
    humanMs: { a: 8000, b: 5000 },
    interactions: { a: 0, b: 2 },
    overLimit: { a: true, b: false },
  });
  assert.doesNotMatch(check().summary, /PRIVATE_|startMs|endMs|deliveredMs|corrections|17999/);
  assert.deepEqual(JSON.parse(check().summary), {
    format: "studio.pair.cost.1",
    sample: true,
    mode: "delivery",
    comparable: "different",
    limits: { deadlineMs: 17000, requests: 2, interactions: 2 },
    complete: { a: true, b: true },
    elapsedMs: { a: 18000, b: 17000 },
    humanMs: { a: 8000, b: 5000 },
    requests: { a: 1, b: 2 },
    interactions: { a: 0, b: 2 },
    overLimit: { a: true, b: false },
    risk: true,
    qualityPending: true,
  });
});

test("43–45 · exact decimal fields, bounded counts, no implicit fallback for invalid input", () => {
  const { ctx, draft } = setup();
  assert.equal(numberField("0.001"), 1);
  assert.equal(numberField("0"), 0);
  assert.equal(numberField(""), null);
  assert.equal(numberField("31536000"), 31536000000);
  for (const bad of ["31536000.001", "1.0001", "-1", "1e3", "NaN", "0x30", "01", " 1", "　", "0."])
    assert.equal(numberField(bad), undefined);
  assert.equal(numberField("999999", false), 999999);
  for (const bad of ["1000000", "01", "0.0", "-1"]) assert.equal(numberField(bad, false), undefined);
  draft.limits.deadline = "1e3";
  const r = effortReport(ctx, draft);
  assert.equal(r.valid, false);
  assert.equal(r.digest.complete.b, false);
  assert.equal(r.digest.overLimit.a, null);
});

test("46 · compare concurrent costs with an independent discrete clock over 80 deterministic histories", () => {
  let seed = 409;
  const draw = () => {
    seed = (seed * 16807) % 2147483647;
    return seed % 31;
  };
  const intervals = () =>
    Array.from({ length: draw() % 7 }, () => {
      const a = draw(),
        b = draw();
      return [Math.min(a, b), Math.max(a, b)] as const;
    });
  for (let h = 0; h < 80; h++) {
    const machine = intervals(),
      people = intervals();
    const expected = {
      gross: 0,
      machine: 0,
      human: 0,
      occupied: 0,
      duplicate: 0,
      both: 0,
      modelOnly: 0,
      humanOnly: 0,
      gap: 0,
    };
    for (let t = 0; t < 30; t++) {
      const a = machine.filter(([i, j]) => i <= t && t < j).length,
        b = people.some(([i, j]) => i <= t && t < j);
      expected.gross += a;
      expected.duplicate += Math.max(0, a - 1);
      if (a) expected.machine++;
      if (b) expected.human++;
      if (a || b) expected.occupied++;
      expected[a ? (b ? "both" : "modelOnly") : b ? "humanOnly" : "gap"]++;
    }
    assert.deepEqual(workSplit(machine, people, 30), expected);
  }
});
