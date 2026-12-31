import assert from "node:assert/strict";
import test from "node:test";
import {
  bindStudy,
  cells,
  compareGrid,
  gridFor,
  mergeRecords,
  readRecords,
  recent,
  schedule,
  summary,
  variations,
  lifetime,
  type Bound,
  type Entry,
  type Scored,
} from "@/features/agent/continuation-matrix";
import { readNotes, updateNotes, checkpoint, materialize } from "@/features/agent/triage-notes";
import type { StudyContext, ConfigReview, InputPair } from "@/features/agent/continuation-types";
const ctx: StudyContext = {
  turn: 7,
  step: 1,
  symptom: "revision",
  branch: "main",
  sessionId: "PRIVATE",
  turnId: "t7",
  decision: "reply",
  criteria: ["quantity", "hold", "claim"],
  demo: false,
  locale: "en",
  lines: [{ turn: 7, text: "Use two, wait." }],
  intent: { uncertain: false, compression: "unknown", accepted: [{ turn: 7, role: "quantity", text: "two" }] },
  evidence: { result: "unknown", incomplete: true, missing: [] },
};
const exp = { locale: "en", criteria: ctx.criteria, quantity: "two" };
const pair: InputPair = {
  original: [{ role: "user", content: "Three" }],
  variant: [
    { role: "user", content: "Three" },
    { role: "user", content: ctx.lines[0].text },
  ],
  verified: true,
  artificial: false,
  controlled: true,
  blocked: false,
  expected: [exp, exp],
  pick: { turn: 7, mode: "restore", position: 1 },
};
const a = { model: "privateA", fingerprint: "fa", window: 4096, reserve: 128 };
const config: ConfigReview = {
  level: "model",
  sides: [a, { ...a, model: "privateB", fingerprint: "fb" }],
  runnable: false,
};
const keys: Bound = { A0: "a".repeat(64), A1: "b".repeat(64), B0: "c".repeat(64), B1: "d".repeat(64) };
const now = 1760000000000;
function sample(pattern: string): Scored[] {
  return cells.map((cell, i) => ({
    cell,
    id: "ID-" + cell,
    answerId: "answer-" + cell,
    group: "private-group",
    attempt: 1,
    order: i + 1,
    key: keys[cell],
    at: now,
    source: "file",
    kind: "generation",
    prefix: "no",
    parallel: "no",
    warm: "warm",
    answer: { text: "private answer", reasoning: "private" },
    scores: { quantity: pattern[i] === "1" ? "pass" : "fail", hold: "pass", claim: "pass" },
  }));
}
function wire(e: Scored) {
  const { scores, source, ...row } = e;
  assert.ok(scores && source);
  return row;
}
function json(records: unknown[]) {
  return JSON.stringify({ format: "studio.crossover.v1", records });
}
test("01–05 · binds step, decision, source, rubric and expected versions but never leaks a later query", async () => {
  const { design } = await bindStudy("v", ctx, pair, config, "history");
  for (const diff of [
    { step: 0 },
    { turn: 8 },
    { decision: "proposal" as const },
    { criteria: ["claim"] as StudyContext["criteria"] },
  ])
    assert.notEqual((await bindStudy("v", { ...ctx, ...diff }, pair, config, "history")).design, design);
  assert.equal(
    (await bindStudy("v", { ...ctx, evidence: { ...ctx.evidence, result: "confirmed" } }, pair, config, "history"))
      .design,
    design,
  );
  assert.notEqual(
    (await bindStudy("v", ctx, { ...pair, provenance: "edited" }, config, "history")).design,
    design,
  );
  assert.ok(!JSON.stringify(pair.original).includes("confirmed"));
});
test("21–22 · reject duplicate receipts, aliases, wrong slot, foreign fields, stale and future claims", () => {
  const rows = sample("0101").map(wire);
  const fresh = readRecords(json(rows), keys, now);
  assert.equal(mergeRecords([], fresh).length, 4);
  for (const edit of [{ id: fresh[0].id }, { answerId: fresh[0].answerId }])
    assert.throws(() => mergeRecords(fresh.slice(0, 1), [{ ...fresh[1], ...edit }]));
  for (const edit of [{ cell: "A1" }, { at: now + 1 }, { path: "/private" }, { source: "local" }, { attempt: 0 }])
    assert.throws(() => readRecords(json([{ ...rows[0], ...edit }]), keys, now));
  assert.ok(!recent(fresh[0], keys, now + lifetime + 1));
  assert.ok(!recent({ ...fresh[0], kind: "incident" }, keys, now));
});
test("23–25 · complete missing cells only, on second pass swap only requested positions", () => {
  const input = sample("0101");
  const work = schedule(2, true, ["A1", "B0"], input.slice(0, 2));
  assert.deepEqual(
    work.map((v) => v.cell),
    ["B0", "B1", "A0", "B0", "A1", "B1"],
  );
  assert.equal(schedule(1, false, ["A0", "B0"], input).length, 0);
  assert.equal(
    schedule(
      1,
      true,
      ["A1", "B1"],
      input.map((r) => ({ ...r, kind: "cache" })),
    ).length,
    4,
  );
});
test("36–38,46 · preregistered factorial patterns, row order invariant, no diagonal substitution", () => {
  for (const [pattern, result] of Object.entries({
    "0011": "model",
    "0101": "restore",
    "0111": "interaction",
    "1001": "interaction",
    "1111": "same",
    "1100": "risk",
  })) {
    const rows = sample(pattern).reverse();
    const checked = compareGrid(gridFor(rows, 1), "quantity", "model", true, false);
    assert.equal(checked.conclusion, result, pattern);
    for (const row of rows) {
      assert.equal(
        compareGrid(
          gridFor(
            rows.filter((r) => r !== row),
            1,
          ),
          "quantity",
          "model",
          true,
          false,
        ).conclusion,
        "limited",
      );
    }
  }
});
test("38–40 · mixed runs, partial inputs, changing engine conditions and blind conflicts limit attribution", () => {
  const rows = sample("0011"),
    grid = gridFor(rows, 1);
  for (const change of [
    { order: 1 },
    { warm: "unknown" },
    { parallel: "yes" },
    { prefix: "yes" },
    { group: "new" },
    { source: "sample" },
    { answer: { text: "", truncated: true } },
  ] as Partial<Entry>[])
    assert.equal(
      compareGrid({ ...grid, B1: { ...rows[3], ...change } }, "quantity", "model", true, false).conclusion,
      "limited",
    );
  assert.equal(compareGrid(grid, "quantity", "unknown", true, false).conclusion, "limited");
  assert.equal(compareGrid(grid, "quantity", "model", true, true).conclusion, "limited");
  assert.equal(compareGrid(grid, "quantity", "model", false, false).conclusion, "limited");
  assert.equal(compareGrid(grid, "quantity", "bundle", true, false).conclusion, "bundle");
});
test("39 · new generations, parser replay, cache hits, rescoring and order flips count separately", () => {
  const x = sample("0101")[0],
    y = sample("1101")[0];
  const r = variations(
    [
      x,
      { ...y, attempt: 2, order: 3 },
      { ...x, kind: "replay", previous: { quantity: "pass" } },
      { ...y, kind: "cache" },
    ],
    "quantity",
  );
  assert.deepEqual(r, {
    generated: 2,
    cache: 1,
    replay: 1,
    incident: 0,
    rescored: 1,
    flips: ["A0"],
    order: ["A0"],
  });
});
test("41 · save locations only, reject extra fields, never silently restore changed sources", () => {
  const item = {
    ...checkpoint(ctx.lines, ctx.intent),
    id: crypto.randomUUID(),
    edit: crypto.randomUUID(),
    workspace: keys.A0,
    session: keys.A1,
    anchor: keys.B0,
    version: keys.B1,
    turn: 7,
    step: 1,
    symptom: ctx.symptom,
    demo: false,
    next: ["query" as const],
    study: {
      decision: ctx.decision,
      criteria: ctx.criteria,
      design: keys.A0,
      pick: { ...pair.pick, mode: "restore" as const },
    },
  };
  const out = updateNotes([], undefined, item);
  assert.ok(out.status === "saved");
  const raw = JSON.stringify({ schema: 1, cases: out.notes });
  assert.ok(!/private|wait|two|Three/i.test(raw));
  const [n] = readNotes(raw);
  assert.deepEqual(materialize(n, item, ctx.lines), ctx.intent.accepted);
  assert.equal(materialize(n, { ...item, version: keys.A0 }, ctx.lines), undefined);
  assert.throws(() =>
    readNotes(JSON.stringify({ schema: 1, cases: [{ ...item, study: { ...item.study, address: "private" } }] })),
  );
});
test("42–44 · C reuses A only under the unchanged design, source, setup and time horizon", async () => {
  const first = await bindStudy("s", ctx, pair, config, "history");
  const later = await bindStudy("s", ctx, pair, { ...config, sides: [a, { ...a, model: "C" }] }, "history");
  assert.equal(first.keys.A0, later.keys.A0);
  assert.equal(first.keys.A1, later.keys.A1);
  assert.notEqual(first.keys.B0, later.keys.B0);
  for (const next of [
    await bindStudy(
      "s",
      ctx,
      pair,
      { ...config, sides: [{ ...a, fingerprint: "other" }, config.sides[1]] },
      "history",
    ),
    await bindStudy("changed", ctx, pair, config, "history"),
    await bindStudy("s", ctx, pair, config, "today"),
  ])
    assert.notEqual(first.keys.A0, next.keys.A0);
});
test("43,45 · keep a hold failure alongside a count gain. Summary contains no reversible identifiers or bodies", () => {
  const rows = sample("0011");
  rows[2].scores.hold = "fail";
  const out = summary(rows, ctx.criteria, 1, "model", false);
  assert.equal(out.cells[2].criteria[0].fail, 0);
  assert.equal(out.cells[2].criteria[1].fail, 1);
  assert.equal(summary(rows.slice(0, 3), ctx.criteria, 1, "unknown", true).cells[3].missing, 1);
  assert.doesNotMatch(JSON.stringify(out), /ID-|private|answerId|aaaaa|group|request|body|reasoning/);
  assert.throws(() => readRecords(JSON.stringify(out), keys, now));
});

test("39 · replay requires a matching original, even if supplied in reverse order", () => {
  const original = wire(sample("0101")[0]);
  const replay = {
    ...original,
    id: "repeat",
    answerId: "revision",
    kind: "replay",
    replayOf: original.answerId,
    previous: { quantity: "pass" },
  };
  const load = (r: unknown) => mergeRecords([], readRecords(json([r, original]), keys, now));
  assert.equal(load(replay).length, 2);
  for (const changed of [
    { answer: { text: "replacement" } },
    { group: "other" },
    { replayOf: "unknown" },
    { attempt: 2 },
    { replayOf: undefined },
    { at: now - 10 },
  ])
    assert.throws(() => load({ ...replay, ...changed }));
});
test("38 · one missing cell does not invent cache, order, source or review failures", () => {
  const partial = gridFor(sample("0101").slice(0, 3), 1);
  assert.deepEqual(compareGrid(partial, "quantity", "model", true, false).issues, {
    missing: true,
    mix: false,
    conditions: false,
    order: false,
    cache: false,
    review: false,
  });
});
