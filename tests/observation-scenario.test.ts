import test from "node:test";
import assert from "node:assert/strict";
import { publicWaitPlan } from "@/features/benchmark/capture-sample";
import { pastMistakes } from "@/features/benchmark/observation-analysis";
import { appendPortable } from "@/features/benchmark/portable-review";
import type { PortableReply, PortableSide } from "@/features/benchmark/portable-types";
import {
  compareScenario,
  scenarioFollowup,
  followupCounts,
  scenarioCounts,
  scenarioPreferences,
  type ScenarioSample,
} from "@/features/benchmark/observation-scenario";
const limits = { share: 50, end: 1000, first: null };
type Entry = Partial<ScenarioSample>;
function point(
  candidate: string,
  resident: ScenarioSample["resident"],
  duration: number | null,
  options: Entry = {},
): ScenarioSample {
  return {
    candidate,
    label: "hiddenLabel" + candidate,
    condition: "hiddenPrompt:config",
    task: 99,
    critical: false,
    resident,
    duration,
    pass: true,
    fresh: true,
    ...options,
  };
}
const pair = [
  point("base", "absent", 2700),
  point("next", "absent", 400),
  point("base", "resident", 300),
  point("next", "resident", 2300),
];
const compare = (rows: ScenarioSample[], share = 50, budget = 10000) =>
  compareScenario(rows, "base", "next", { ...limits, share }, budget)!;
test("36 · absent and resident samples cannot substitute for one another", () => {
  const empty = compare(pair.slice(2));
  assert.equal(empty.absent.A.eligible, 0);
  assert.deepEqual([empty.absent.A.low, empty.absent.A.high], [0, 1]);
  assert.equal(empty.mixed.A.time, null);
  assert.equal(empty.unknown, 2);
  assert.equal(empty.calls, 0);
  const cached = compare([pair[0], { ...pair[1], fresh: false }, pair[2], pair[3]]);
  assert.equal(cached.absent.B.eligible, 0);
  assert.equal(cached.checks, 1);
  assert.equal(cached.gaps[0].action, "verify");
  const undated = compare(pair.map((p) => ({ ...p, resident: "unknown" })));
  assert.equal(undated.absent.A.eligible, 0);
  assert.equal(undated.resident.A.eligible, 0);
  assert.equal(undated.checks, 4);
});
test("37 · weights include exact endpoints, bound missing cells and retain equal task weights across retries", () => {
  assert.equal(compare(pair, 0).mixed.grade, "A");
  assert.equal(compare(pair, 100).mixed.grade, "B");
  assert.equal(compare(pair, 50).mixed.grade, "tie");
  assert.equal(compare(pair, 25).mixed.A.low, 0.75);
  const one = compare(pair.slice(1), 25);
  assert.deepEqual([one.mixed.A.low, one.mixed.A.high], [0.75, 1]);
  assert.equal(compare(pair.slice(1), 0).gaps.length, 0);
  const many = compare(
    [
      ...pair,
      ...Array(10).fill(pair[1]),
      point("base", "absent", 140, { task: 9 }),
      point("next", "absent", 2200, { task: 9 }),
    ],
    100,
  );
  assert.equal(many.mixed.B.low, 0.5);
  assert.equal(many.mixed.A.low, 0.5);
  assert.equal(compareScenario(pair, "base", "base", limits, 1000), undefined);
  assert.equal(compareScenario(pair, "base", "next", { ...limits, share: 101 }, 1000), undefined);
  assert.equal(compareScenario(pair, "base", "next", limits, -3), undefined);
});
test("38 · reversal needs common tasks, rule and configuration, labels alone never suffice", () => {
  const r = compare(pair);
  assert.equal(r.reversal, true);
  const mismatch = compare(pair.map((p) => (p.candidate === "base" ? { ...p, condition: "other" } : p)));
  assert.equal(mismatch.reversal, false);
  assert.equal(mismatch.excluded, 1);
  assert.equal(compare([...pair, ...pair.map((p) => ({ ...p, condition: "second" }))]).tasks.length, 0);
  assert.equal(compare(pair.map((p) => ({ ...p, task: p.candidate === "base" ? 1 : 2 }))).tasks.length, 0);
  assert.equal(compare(pair.map((p) => ({ ...p, critical: p.candidate === "base" }))).tasks.length, 0);
  assert.equal(compare(pair.map((p) => ({ ...p, condition: "" }))).tasks.length, 0);
});
test("38 · repeated exports cannot add observations; inconsistent contents quarantine the execution", () => {
  const one = { ...pair[0], attempt: "same" };
  const r = compare([one, ...pair.slice(1), one]);
  assert.equal(r.duplicates, 1);
  assert.equal(r.absent.A.eligible, 1);
  const dispute = compare([one, ...pair.slice(1), { ...one, duration: 1 }]);
  assert.equal(dispute.conflicts, 1);
  assert.equal(dispute.absent.A.eligible, 0);
  assert.equal(dispute.hold, true);
  assert.equal(dispute.calls, 0);
});
test("39 · show the disposition of an old answer even without trusted residency or a fresh run", () => {
  const item = point("base", "unknown", null, {
    critical: true,
    condition: "",
    fresh: false,
    previousFail: true,
    pass: false,
  });
  const history = scenarioFollowup(
    [item, { ...item, task: 1, pass: true }, { ...item, task: 2, pass: null }],
    limits,
  );
  assert.deepEqual(history.tasks[0].sources, ["condition", "residency", "fresh", "clock"]);
  assert.deepEqual(JSON.parse(followupCounts(history)), {
    format: "studio.old-answer-counts.v1",
    priorAttempts: 3,
    failed: 1,
    recovered: 1,
    requiredFailures: 1,
    late: 0,
    incomplete: 3,
    conflicts: 0,
  });
  assert.equal(compare([item, { ...item, candidate: "next" }]).requiredExcluded, true);
  const old = compare(pair.map((p) => ({ ...p, previousFail: true })));
  assert.ok(old.tasks[0].absent.A.recovered);
  assert.equal(old.tasks[0].absent.A.late, 1);
});
const taskPlan = publicWaitPlan();
function answer(round: number, ok: boolean, patch: Partial<PortableReply> = {}, side: PortableSide = "A") {
  const result = appendPortable(taskPlan, [], side, {
    replies: [{
      id: taskPlan.tasks[0].id,
      line: 1,
      text: ok ? '{"left":5}' : '{"left":4}',
      round,
      model: side,
      state: "complete",
      mode: "json",
      template: "same",
      cache: "miss",
      responseId: side + ":" + round + ":" + ok,
      runId: side + ":" + round + ":" + ok,
      ...patch,
    }],
    unmatched: 0,
    conflicts: 0,
    duplicates: 0,
  });
  assert.ok(result.rows);
  return result.rows[0];
}
test("39 · old answers follow declared rounds per side even after backfilling older replies", () => {
  const rows = [answer(2, false), answer(3, true, {}, "B"), answer(1, true), answer(1, false, {}, "B")];
  const history = pastMistakes(taskPlan, rows);
  assert.deepEqual(history.map((s) => [s.candidate, s.pass]), [["A", false], ["B", true]]);
  assert.deepEqual(pastMistakes(taskPlan, rows.reverse()), history);
  const summary = JSON.parse(followupCounts(scenarioFollowup(history, limits)));
  assert.equal(summary.recovered, 1);
  assert.equal(summary.requiredFailures, 1);
  const repaired = answer(4, true);
  assert.equal(pastMistakes(taskPlan, [...rows, repaired, repaired])[0].pass, true);
});
test("39 · conflicting, incomplete, repeated, cached or changed answers cannot repair an old error", () => {
  const duplicate = answer(1, true);
  const failures = [
    [answer(1, false), answer(1, true)],
    [answer(1, true), answer(1, false), answer(2, true)],
    [answer(1, false), answer(2, true, { state: "truncated" })],
    [answer(1, false), answer(2, true, { model: "other" })],
    [answer(1, false), answer(2, true, { template: "other" })],
    [answer(1, false), answer(2, true, { cache: "hit" })],
    [answer(1, false), answer(2, true, { context: { previous: "missing" } })],
    [answer(1, false), answer(2, true, { context: { history: [{ role: "user", content: "different" }] } })],
    [duplicate, answer(2, false), { ...duplicate, reply: { ...duplicate.reply, round: 3 } }],
  ];
  for (const rows of failures) {
    const old = pastMistakes(taskPlan, rows);
    assert.equal(old.length, 1);
    assert.equal(old[0].pass, null);
    assert.equal(JSON.parse(followupCounts(scenarioFollowup(old, limits))).recovered, 0);
  }
});
test("40 · faster failures never pass the quality floor; a missing first reading is not timely", () => {
  const critical = pair.map((p) => ({ ...p, critical: true }));
  const blocked = compare([{ ...critical[0], duration: 3, pass: false }, ...critical.slice(1)], 100);
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.hold, true);
  assert.equal(blocked.mixed.A.wrong, 1);
  assert.equal(blocked.mixed.A.low, 0);
  const unknown = compareScenario(critical, "base", "next", { ...limits, first: 200 }, 500)!;
  assert.equal(unknown.hold, true);
  assert.equal(unknown.resident.A.unknown, 1);
  assert.equal(unknown.absent.A.late, 1);
  const broken = compare([pair[0], pair[1], { ...pair[2], first: 900 }, pair[3]]);
  assert.equal(broken.resident.A.unknown, 1);
});
test("41–42 · budget uses only same-state observations; prioritize offline repair and required omissions", () => {
  const missing = [
    ...pair,
    point("base", "absent", 420, { task: 8, critical: true }),
    point("next", "resident", 250, { task: 8, critical: true }),
  ];
  const budget = compare(missing, 50, 350);
  assert.equal(budget.min, 300);
  assert.equal(budget.calls, 1);
  assert.equal(budget.deferred, 1);
  assert.equal(budget.plan[0].task, 8);
  assert.equal(budget.plan[0].state, "resident");
  assert.equal(budget.plan[0].side, "A");
  const offline = compare([...missing, point("next", "absent", 30, { task: 8, critical: true, fresh: false })]);
  assert.equal(offline.checks, 1);
  assert.equal(offline.calls, 1);
  assert.equal(offline.plan[0].action, "verify");
  assert.equal(compare(missing, 50, 0).calls, 0);
  const certain = compare(
    [
      ...pair,
      ...pair.map((p) => ({ ...p, task: 10 })),
      point("base", "resident", 120, { task: 11 }),
      point("next", "absent", 20, { task: 11 }),
    ],
    0,
  );
  assert.equal(certain.mixed.grade, "A");
  assert.equal(certain.gaps.length, 0);
});
test("44 · exported review contains only a schema tag and category counts", () => {
  const c = JSON.parse(scenarioCounts(compare(pair)));
  assert.equal(c.format, "studio.scenario-counts.v1");
  assert.doesNotMatch(JSON.stringify(c), /hidden|base|duration|task|99|2700/);
  delete c.format;
  assert.ok(Object.values(c).every((n) => Number.isSafeInteger(n)));
});
test("45 · preferences restore only limits and startup share; corrupted records and blocked storage are ignored", () => {
  let saved = "";
  const storage = {
    getItem: () => saved,
    setItem: (_: string, v: string) => {
      saved = v;
    },
    removeItem: () => {
      saved = "";
    },
  };
  assert.equal(
    scenarioPreferences("save", { ...limits, model: "secret", budget: 4500 } as typeof limits, storage),
    true,
  );
  assert.equal(saved, "[50,1000,null]");
  assert.deepEqual(scenarioPreferences("restore", limits, storage), limits);
  for (const value of ["[0,0,-1]", "[101,1,2]", "[0,1,2,true]", "{}", "{", "[5.2,0,0]"]) {
    saved = value;
    assert.equal(scenarioPreferences("restore", limits, storage), undefined);
  }
  assert.equal(
    scenarioPreferences("restore", limits, {
      ...storage,
      getItem() {
        throw Error();
      },
    }),
    undefined,
  );
  assert.equal(scenarioPreferences("clear", limits, storage), true);
  assert.equal(saved, "");
});

test("38 · separate correct-answer latency reversal from on-time rate and suppress it for wrong answers", () => {
  const r = compareScenario(pair, "base", "next", { ...limits, end: 5000 }, 60000)!;
  assert.equal(r.latencyReversal, true);
  assert.equal(r.reversal, false);
  assert.equal(r.mixed.A.time, 1500);
  assert.equal(r.mixed.B.time, 1350);
  assert.equal(compare([{ ...pair[0], pass: false }, ...pair.slice(1)]).latencyReversal, false);
  assert.equal(compare(pair.slice(1)).latencyReversal, false);
});
