import test from "node:test";
import assert from "node:assert/strict";
import { addCheck, compareEffort, impact, impactBands } from "@/features/agent/adoption-impact";
import { emptyBook, unpack, eraseRange } from "@/features/agent/workload-book";
import { blankJob, type Entry, type Revision } from "@/features/agent/workload-records";
import type { Proof } from "@/features/agent/adoption-types";
import type { Category } from "@/features/agent/workload-types";

const categories: Category[] = [
  {
    id: "regular",
    name: "private project",
    original: "A",
    planned: "B",
    frequency: [3, 4],
    critical: false,
    fixed: false,
    parts: 1,
  },
  {
    id: "complex",
    name: "another private job",
    original: "A",
    planned: "B",
    frequency: [1, 1],
    critical: false,
    fixed: false,
    parts: 1,
  },
];
const binding = "c".repeat(64);
const session = crypto.randomUUID();
const evidence = (details: Partial<Proof> = {}): Proof => ({
  event: crypto.randomUUID(),
  session,
  relation: "delivery",
  kind: "final",
  pathConflict: false,
  parts: 1,
  attempts: 1,
  conflicts: 0,
  corrected: false,
  changed: false,
  passed: 1,
  failed: 0,
  ...details,
});
function job(slot: number, changes: Partial<Entry> = {}): Entry {
  return {
    ...blankJob("work-" + slot, "regular", 1),
    result: "planned",
    attempt: "tried",
    slot,
    costs: { read: 1, wait: 4, human: 0, handoff: 0, redo: 0 },
    reference: { source: "paired", seconds: 10 },
    ...changes,
  };
}
function material(row: Entry, p: Partial<Proof> = {}): Revision {
  return { row: { ...row, proof: evidence(p) }, assisted: true };
}
function book(...history: Revision[]) {
  return unpack(JSON.stringify({ ...emptyBook(binding), history }), binding, categories);
}

test("36 · rank a disputed switchback by the sign change on removal; never guess seconds for open jobs", () => {
  const positive = job(1),
    loss = job(2, { costs: { ...positive.costs, handoff: 9 }, result: "other" });
  const report = impact(
    book(material(positive, { conflicts: 1 }), material(loss, { pathConflict: true }), {
      row: job(3, { result: "unknown", costs: {} }),
    }),
    categories,
  );
  assert.equal(report.week.knownNet, 1);
  assert.equal(report.week.net, undefined);
  assert.equal(report.targets[0].row.id, positive.id);
  assert.ok(report.targets[0].swing);
  assert.equal(report.targets.at(-1)?.hint?.threshold, undefined);
  assert.equal(report.targets.at(-1)?.cost.net, undefined);
  const missing = impact(
    book({ row: positive }, { row: job(2, { costs: { ...positive.costs, human: undefined } }) }),
    categories,
  );
  assert.deepEqual(missing.targets[0].hint, { id: "work-2", field: "human", threshold: 10 });
});

test("37 · show the same plan across evidence groups, including gaps; unplanned work stays separate", () => {
  const b = book(
    material(job(1)),
    material(job(2), { kind: "draft", parts: 0 }),
    material(job(3), { kind: "statement", attempts: 0, parts: 0, passed: 0 }),
    material(job(4, { id: "unique", task: "complex", slot: 1 }), { attempts: 0, passed: 0 }),
    material(job(5, { extra: true, slot: undefined })),
  );
  const r = impact(b, categories);
  assert.deepEqual(r.week.planned, [4, 5]);
  assert.deepEqual(r.week.gaps, [0, 1]);
  assert.equal(r.week.extra, 1);
  assert.deepEqual(r.counts, { matched: 1, manual: 1, draft: 1, unlinked: 1 });
  assert.equal(r.byTask[0].matched, 1);
  assert.equal(r.byTask[1].matched, 0);
  assert.equal(r.linked.length, 5);
  const moved = impact(book(b.history[0], { row: { ...b.history[0].row, slot: 2 } }), categories);
  assert.equal(moved.counts.matched, 0);
  assert.equal(moved.targets[0].stale, true);
});

test("38 · compare only paired work on the same baseline; grading and delivery stay distinct", () => {
  const a = job(1);
  const draft = material(a, { kind: "draft", parts: 0 });
  const final = material(
    { ...a, result: "human", human: "rewrite", costs: { ...a.costs, human: 10 } },
    { corrected: true },
  );
  const b = job(2);
  const r = impact(
    book(
      draft,
      final,
      { row: b },
      material({ ...b, reference: { source: "paired", seconds: 999 } }),
      material(job(3)),
    ),
    categories,
  );
  assert.equal(r.pairs, 1);
  assert.deepEqual([r.earlier, r.later, r.reversed], [5, -5, true]);
  assert.equal(r.rows[0].row.proof?.passed, 1);
  assert.equal(r.rows[0].cost.path, "human");
  assert.equal(r.rows[0].changed, true);
  assert.equal(r.rows[1].delta, undefined);
  assert.equal(r.rows[2].old, undefined);
  const unpaired = impact(book({ row: a }, material({ ...a, costs: {} })), categories);
  assert.equal(unpaired.pairs, 0);
  assert.equal(unpaired.earlier, undefined);
  assert.equal(unpaired.later, undefined);
});

test("39–40 · require an eligible job and explicit checks; checkpoint is reversible without inherited prompts or actions", () => {
  const original = [{ task: "complex", stage: "check", condition: "handoff" }] as const;
  const existing = [...original];
  const row = material(job(2, { result: "other", outage: "sensitive-incident" }), { conflicts: 1 }).row;
  assert.equal(addCheck(existing, job(1), "format", "draft"), undefined);
  assert.equal(addCheck(existing, row, "", "draft"), undefined);
  assert.equal(addCheck(existing, row, "value", ""), undefined);
  const next = addCheck(existing, row, "value", "draft")!;
  assert.deepEqual(next, [...original, { task: "regular", condition: "value", stage: "draft" }]);
  assert.equal(addCheck(next, row, "value", "draft"), undefined);
  assert.deepEqual(existing, original);
  assert.doesNotMatch(JSON.stringify(next), /sensitive|incident|work-2|event|costs|original|active|permission/);
});

test("43 · only confirmed, complete, comparable logs yield differences; explicit zero and increased effort are preserved", () => {
  const assisted = { fill: 3, fixes: 2, active: 12.5, missing: 0 };
  const manual = { fill: 6, fixes: 1, active: 10, missing: 0 };
  assert.deepEqual(compareEffort(assisted, manual, true), {
    full: true,
    weaker: false,
    fill: 3,
    fixes: -1,
    active: -2.5,
    missing: 0,
  });
  assert.equal(compareEffort(assisted, manual, false).active, undefined);
  assert.equal(compareEffort(assisted, {}, true).fill, undefined);
  const incomplete = compareEffort({ ...assisted, missing: 1 }, manual, true);
  assert.ok(incomplete.weaker);
  assert.equal(incomplete.fill, undefined);
  assert.equal(compareEffort(assisted, { ...manual, active: NaN }, true).fill, undefined);
  assert.equal(compareEffort(assisted, { ...manual, fill: 1.1 }, true).fill, undefined);
});

test("44–45 · erasure withdraws suggested checks; exports contain only coarse coverage and limitations", () => {
  const b = book(
    material(job(1, { human: "restart", outage: "incident-private" }), { active: 105847.9, conflicts: 1 }),
  );
  const r = impact(b, categories);
  assert.equal(r.issues.length, 1);
  const summary = impactBands(r, true);
  assert.deepEqual(summary, {
    format: "studio.adoption.coverage.v1",
    sample: true,
    matched: "suppressed",
    manual: "suppressed",
    partial: "suppressed",
    uncovered: ["suppressed", "suppressed"],
    limited: true,
  });
  assert.doesNotMatch(JSON.stringify(summary), /complex|regular|105847|work-1|private|event|history|proof|before/);
  const cleared = impact(eraseRange(b, 1, 1).next, categories);
  assert.equal(cleared.issues.length, 0);
  assert.equal(cleared.counts.matched, 0);
  const complete = book(
    ...[1, 2, 3, 4].map((i) => material(job(i))),
    material(job(5, { task: "complex", slot: 1 })),
  );
  const enough = impactBands(impact(complete, categories), false);
  assert.equal(enough.matched, "5–9");
  assert.equal(enough.limited, false);
});
