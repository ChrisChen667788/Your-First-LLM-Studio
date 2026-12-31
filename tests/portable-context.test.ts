import assert from "node:assert/strict";
import test from "node:test";
import { createPortablePlan } from "@/features/benchmark/portable-sheet";
import { parsePortableResponses, stagePortableResponses } from "@/features/benchmark/portable-responses";
import { assessHistory, historyBudget } from "@/features/benchmark/portable-history";
import { waitRange, savedWait } from "@/features/benchmark/portable-context";
import type { PortableObservation, PortableSide } from "@/features/benchmark/portable-types";
import { portableReport, appendPortable } from "@/features/benchmark/portable-review";

const plan = createPortablePlan(
  {
    scenario: "Local",
    at: null,
    draft: null,
    tasks: [1, 2].map((n) => ({
      source: "hidden-" + n,
      prompt: "Read parcel " + n,
      exact: true,
      critical: true,
      fields: [{ type: "string", key: "code", value: "007" }],
    })),
  },
  [1, 2],
  "en",
  "parentfixture",
);
const text = (output = "007") => JSON.stringify({ code: output });
const usage = {
  input_tokens: 80,
  input_tokens_details: { cached_tokens: 20 },
  output_tokens: 34,
  output_tokens_details: { reasoning_tokens: 10 },
};
function row(side: PortableSide, n: number, round: number, meta: object = {}, override: object = {}) {
  return JSON.stringify({
    custom_id: plan.tasks[n - 1].id,
    id: side + n + "-" + round,
    model: "test-" + side,
    usage,
    studio: {
      round,
      runId: "import" + side + round,
      cache: "miss",
      mode: "prompt",
      template: "temp",
      clock: "request",
      load: "serial",
      elapsedMs: round * 100,
      ...meta,
    },
    status: "complete",
    output: text(),
    ...override,
  });
}
function o(side: PortableSide, n: number, round = 1, meta: object = {}, override: object = {}): PortableObservation {
  const reply = stagePortableResponses(plan, parsePortableResponses(row(side, n, round, meta, override))).stage
    .replies[0];
  return { side, reply, verdict: "pass" };
}
const a = o("A", 1),
  b = o("B", 1),
  linkA = o("A", 2, 1, { previousResponseId: "A1-1" }),
  linkB = o("B", 2, 1, { previousResponseId: "B1-1" });
const current = (...rows: PortableObservation[]) => assessHistory(plan, rows).tasks[1].latest;
const transcript = [
  { role: "user", content: plan.tasks[0].prompt },
  { role: "assistant", content: text() },
];

test("21/23 · parent lookup is local, independent of import order, and equivalent to a supplied transcript", () => {
  const r = current(linkA, b, linkB, a);
  assert.equal(r.A.path.linked, true);
  assert.deepEqual(r.A.path.messages, transcript);
  assert.equal(r.context.status, "aligned");
  assert.equal(r.comparable, true);
  const explicit = current(linkA, a, o("B", 2, 1, { history: transcript }));
  assert.equal(explicit.B.path.linked, false);
  assert.equal(explicit.comparable, true);
  assert.equal(current(a, linkB, linkA).context.status, "broken");
  assert.equal(
    current(a, o("A", 2, 1, { history: [], previousResponseId: "A1-1" }), linkB, b).context.status,
    "inconsistent",
  );
  const native = o("B", 2, 1, {}, { previous_response_id: "B1-1" });
  assert.equal(native.reply.context?.previous, "B1-1");
  assert.throws(() => o("B", 2, 1, { previousResponseId: "wrong" }, { previous_response_id: "B1-1" }));
});

test("22 · a broken, circular, cross-side or ambiguous reference invalidates dependent coverage", () => {
  const cycle = o("A", 1, 1, { previousResponseId: "A2-1" });
  const collision = o("A", 1, 2, {}, { id: "A1-1", output: text("abc") });
  for (const [rows, issue] of [
    [[b, linkA, linkB], "broken"],
    [[cycle, linkA, b, linkB], "cycle"],
    [[a, collision, linkA, b, linkB], "ambiguous"],
    [[a, b, linkA, o("B", 2, 1, { previousResponseId: "A1-1" })], "broken"],
  ] as const) {
    const r = current(...rows);
    assert.deepEqual(r.context, { status: issue });
    assert.equal(r.reason, "history");
    assert.equal(r.comparable, false);
  }
  assert.equal(current(a, a, linkA, b, linkB).comparable, true);
});

test("24/25 · detect the first divergent assistant message and restart at its user prompt", () => {
  const changed = o("B", 1, 1, {}, { output: text("009") });
  const h = assessHistory(plan, [a, linkA, changed, linkB]);
  assert.deepEqual(h.tasks[1].latest.context, { status: "different", first: 2, A: 2, B: 2 });
  assert.equal(h.counts.comparable, 1);
  assert.deepEqual(h.unresolved, [plan.tasks[1].id]);
  assert.equal(historyBudget(h, "both").total, 2);
  const stage = stagePortableResponses(plan, parsePortableResponses(row("A", 2, 1, { history: transcript }))).stage;
  const result = appendPortable(plan, [], "A", stage);
  assert.ok(result.rows);
  assert.doesNotMatch(
    JSON.stringify(portableReport(plan, result.rows).summary),
    /parcel|assistant|parentfixture|importA|007/,
  );
});

test("26–28 · prompt cache is independent of answer reuse. Reasoning stays inside completion usage.", () => {
  assert.equal(a.reply.context?.cached, 20);
  assert.equal(a.reply.cache, "miss");
  assert.equal(a.reply.context?.reasoning, 10);
  assert.equal(a.reply.context?.output, 34);
  assert.equal(current(a, b, linkA, linkB).comparable, true);
  assert.equal(o("A", 1, 1, {}, { usage: undefined }).reply.context?.reasoning, undefined);
  assert.throws(() => o("A", 1, 1, {}, { usage: { ...usage, input_tokens: 0 } }));
  assert.throws(() => o("A", 1, 1, {}, { usage: { ...usage, output_tokens: 9 } }));
  assert.throws(() => o("A", 1, 1, { elapsedMs: -1 }));
  assert.throws(() => o("A", 1, 1, { clock: "timestamp" }));
  const observed = o("A", 1, 2, { clock: "received", at: "2026-12-29T12:00:00Z" });
  assert.equal(waitRange(assessHistory(plan, [a, observed]).tasks[0], "A"), undefined);
});

test("29/30 · comparable repeats yield serial ranges, not a mixed-load or cross-context wait estimate", () => {
  const repeat = (patch: object = {}) => assessHistory(plan, [a, b, o("A", 1, 2), o("B", 1, 2, patch)]);
  const h = repeat();
  assert.deepEqual(waitRange(h.tasks[0], "A"), { min: 100, max: 200, count: 2, load: "serial", clock: "request" });
  assert.deepEqual(savedWait(h, historyBudget(h, "both")), { requests: 2, wait: { min: 200, max: 400 } });
  for (const patch of [
    { clock: "dispatch" },
    { clock: "received" },
    { load: "parallel" },
    { history: transcript },
    { elapsedMs: undefined },
    { cache: "hit" },
  ]) {
    const mixed = repeat(patch);
    assert.equal(waitRange(mixed.tasks[0], "B"), undefined);
    assert.deepEqual(savedWait(mixed, historyBudget(mixed, "gaps")), { requests: 2 });
  }
});
