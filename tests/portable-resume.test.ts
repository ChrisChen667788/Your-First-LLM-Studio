import test from "node:test";
import assert from "node:assert/strict";
import { createPortablePlan } from "@/features/benchmark/portable-sheet";
import { freezeScope, makeBudget } from "@/features/benchmark/portable-scope";
import { appendPortable, portableReport, type ScoredReply } from "@/features/benchmark/portable-review";
import { prepareIntake, pairMaterial, readMaterial } from "@/features/benchmark/portable-intake";
import { mappingBasis, reviewLines } from "@/features/benchmark/portable-intake-map";
import {
  makeTicket,
  priorise,
  readTicket,
  recoveryBudget,
  resumeStatus,
  retryPayload,
  type ResumeInput,
} from "@/features/benchmark/portable-resume";
import type { PortableReply } from "@/features/benchmark/portable-types";

const plan = createPortablePlan(
  {
    scenario: "PrivateCase",
    draft: null,
    at: null,
    tasks: [1, 2, 3, 4, 5].map((n) => ({
      source: "SensitiveSource",
      prompt: "SensitivePrompt" + n,
      critical: n === 3,
      exact: true,
      fields: [{ key: "count", type: "number" as const, value: "11" }],
    })),
  },
  [1, 2, 3, 4, 5],
  "zh-CN",
  "PrivateBatch",
);
const task = (n: number) => plan.tasks[n - 1];
const old = (n: number, text: string, round = 1, patch: Partial<PortableReply> = {}): PortableReply => ({
  id: task(n).id,
  line: n,
  round,
  text,
  state: "complete",
  mode: "prompt",
  model: "SecretModel",
  template: "fixed",
  runId: "run-" + n + "-" + round,
  responseId: "reply-" + n + "-" + round,
  cache: "miss",
  context: { clock: "request", cached: 0, load: "serial", elapsedMs: round * 100 },
  ...patch,
});
const fenced = "\x60\x60\x60json\n" + task(2).expected + "\n\x60\x60\x60";
function graded(...replies: PortableReply[]) {
  const result = appendPortable(plan, [], "B", { replies, unmatched: 0, conflicts: 0, duplicates: 0 });
  assert.equal(result.issue, undefined);
  return result.rows;
}
async function setup(rows: ScoredReply[] = graded(old(2, fenced), old(3, '{"count":15}')), reverse = false) {
  const active = await freezeScope(
    plan,
    rows,
    makeBudget(plan, [1, 2, 3, 4], "both"),
    8,
    ["fence"],
    "2025-10-01T00:00:00.000Z",
  );
  const files = [4, 1].map((n) => new Blob([JSON.stringify({ custom_id: task(n).id, prompt: task(n).prompt })]));
  files.push(new Blob([JSON.stringify({ custom_id: task(4).id, status: "complete", output: task(4).expected })]));
  const data = (await readMaterial(reverse ? files.reverse() : files, () => true))!;
  const items = (await pairMaterial(plan, active, "B", data, "pair"))!;
  const basis = await mappingBasis(plan, active, "pair", data, items);
  const lines = reviewLines(plan, active.B, items, {}, []);
  return { plan, active, rows, side: "B" as const, lines, basis };
}
test("36–37 · classify each authorized request once and retain a local cause", async () => {
  const input = await setup();
  const budget = recoveryBudget(input);
  assert.deepEqual(budget.counts, { pair: 1, inspect: 0, review: 1, infer: 2 });
  assert.deepEqual(
    budget.tasks.map((t) => [t.line, t.reason]),
    [
      [3, "old"],
      [2, "repair"],
      [1, "missing"],
      [4, "ready"],
    ],
  );
  assert.ok(!budget.tasks.some((t) => t.line === 5));
  const double = recoveryBudget({ ...input, lines: [...input.lines, ...input.lines] });
  assert.equal(double.counts.inspect, 2);
  assert.equal(double.tasks.length, 4);
  const untrusted = recoveryBudget({
    ...input,
    lines: input.lines.map((l) =>
      l.target === 4 ? { ...l, reply: '{"scope":"outside","status":"complete","output":"ok"}' } : l,
    ),
  });
  assert.equal(untrusted.tasks.find((t) => t.line === 4)?.reason, "invalid");
});
test("38 · critical failures lead, a small cap does not expand or silently discard pending work", async () => {
  const input = await setup();
  assert.deepEqual(priorise(recoveryBudget(input), 1), { now: [3], later: [1] });
  assert.deepEqual(priorise(recoveryBudget(input), 0), { now: [], later: [3, 1] });
  assert.throws(() => retryPayload(input, 0));
  assert.throws(() => retryPayload(input, 3));
  assert.deepEqual(JSON.parse(retryPayload(input, 1)), { custom_id: task(3).id, prompt: task(3).prompt });
  assert.equal(input.active.total, 8);
});
test("39 · previews and duplicate receipts do not decrement the balance twice", async () => {
  const input = await setup();
  const stage = prepareIntake(plan, input.active, input.rows, "B", [
    { line: 4, prompt: task(4).prompt, reply: input.lines.find((l) => l.target === 4)!.reply! },
  ]);
  assert.ok("stage" in stage);
  assert.equal(recoveryBudget(input).balance.total, 8);
  const result = appendPortable(plan, input.rows, "B", stage.stage);
  assert.equal(result.issue, undefined);
  for (const rows of [result.rows, [...result.rows, result.rows.at(-1)!]]) {
    const budget = recoveryBudget({ ...input, rows });
    assert.equal(budget.balance.total, 7);
    assert.deepEqual(budget.balance.B, [1, 2, 3]);
    assert.deepEqual(budget.balance.A, [1, 2, 3, 4]);
  }
  assert.equal(recoveryBudget(input).balance.total, 8);
});
test("40 · keep measured waits separate from same-task serial estimates and omit unknown durations", async () => {
  const one = await setup();
  assert.equal(recoveryBudget(one).tasks.find((t) => t.line === 2)?.estimate, undefined);
  const repeated = await setup(graded(old(2, fenced), old(2, fenced, 2)));
  const b = recoveryBudget(repeated);
  assert.equal(b.tasks.find((t) => t.line === 2)?.estimate?.max, 200);
  assert.deepEqual(b.observed, []);
  const measured = graded(old(1, task(1).expected, 3, { retest: repeated.active.scope }));
  assert.deepEqual(recoveryBudget({ ...repeated, rows: [...measured, ...repeated.rows] }).observed, [
    { line: 1, ms: 300 },
  ]);
  const mixed = await setup(
    graded(
      old(2, fenced),
      old(2, fenced, 2, { context: { clock: "request", cached: 0, load: "parallel", elapsedMs: 330 } }),
    ),
  );
  assert.equal(recoveryBudget(mixed).tasks.find((t) => t.line === 2)?.estimate, undefined);
});
test("41 · resume list contains only local fingerprints, side and ordinal positions", async () => {
  const input = await setup();
  const raw = makeTicket(recoveryBudget(input), input.basis)!;
  assert.doesNotMatch(raw, /Secret|Private|Sensitive|count|custom_id|reply|source|prompt|[\\/]/i);
  const valid = readTicket(raw);
  assert.equal(valid.links.length, 2);
  const first = valid.links[0];
  for (const addition of [
    { path: "/Users/private" },
    { links: [first, first] },
    { links: [{ ...first, token: "credential" }] },
    { scope: "wrong" },
    { side: "C" },
    { content: "/tmp/private" },
  ]) {
    assert.throws(() => readTicket(JSON.stringify({ ...valid, ...addition })));
  }
  assert.throws(() => readTicket(raw.replace('"side":', '"side":"A","side":')));
  assert.throws(() => readTicket(raw.replace('"line": ' + first.line, '"line": ' + first.line + ".0")));
});
test("42–43 · require the exact source set before restoring a stable location, independent of file order", async () => {
  const input = await setup();
  const b = recoveryBudget(input);
  const ticket = readTicket(makeTicket(b, input.basis)!);
  assert.equal(resumeStatus(ticket, b).status, "files");
  assert.equal(resumeStatus(ticket, b, { ...input.basis, content: "0".repeat(64) }).status, "mismatch");
  assert.equal(resumeStatus({ ...ticket, side: "A" }, b, input.basis).status, "side");
  assert.equal(resumeStatus({ ...ticket, scope: "0".repeat(64) }, b, input.basis).status, "scope");
  const next = await setup(undefined, true);
  const restored = resumeStatus(ticket, recoveryBudget(next), next.basis);
  assert.equal(restored.status, "ready");
  for (const point of restored.matched) assert.equal(next.lines.find((r) => r.key === point.key)?.target, point.line);
});
test("44–45 · a changed or cancelled handoff cannot add tasks, revive a pass or mutate scores", async () => {
  const input: ResumeInput = await setup();
  const before = JSON.stringify([input, portableReport(plan, input.rows).summary]);
  const b = recoveryBudget(input);
  const ticket = readTicket(makeTicket(b, input.basis)!);
  const changed = readTicket(
    JSON.stringify({ ...ticket, links: ticket.links.map((l, i) => (i ? l : { ...l, line: 5 })) }),
  );
  const status = resumeStatus(changed, b, input.basis);
  assert.equal(status.status, "partial");
  assert.equal(status.matched.length, 1);
  assert.ok(status.matched.every((r) => r.line !== 5));
  const pass = await setup(graded(old(4, task(4).expected)));
  const reduced = readTicket(makeTicket(recoveryBudget(pass), pass.basis)!);
  assert.deepEqual(
    reduced.links.map((l) => l.line),
    [1],
  );
  assert.equal(JSON.stringify([input, portableReport(plan, input.rows).summary]), before);
});
test("38 · an unassigned answer pauses the matching request, and a later opposite-side result cannot erase the old miss", async () => {
  const input = await setup();
  const other = graded(old(3, task(3).expected, 2)).map((r) => ({ ...r, side: "A" as const }));
  const newer = await setup([...input.rows, ...other]);
  assert.deepEqual(priorise(recoveryBudget(newer), 1).now, [3]);
  const pending = {
    ...input.lines[0],
    question: undefined,
    target: undefined,
    prompt: task(3).prompt,
    reason: "unbound",
    included: false,
    reply: '{"output":"unknown"}',
  };
  const b = recoveryBudget({ ...newer, lines: [...newer.lines, pending] });
  assert.deepEqual(priorise(b, 1).now, [1]);
  assert.equal(b.tasks.find((t) => t.line === 3)?.action, "inspect");
});
