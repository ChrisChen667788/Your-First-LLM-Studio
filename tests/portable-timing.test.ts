import assert from "node:assert/strict";
import test from "node:test";
import { createPortablePlan, portableKey, portableTasks } from "@/features/benchmark/portable-sheet";
import { freezeScope, makeBudget } from "@/features/benchmark/portable-scope";
import { readTiming, suggestedBatch, TimingError, timingFormat } from "@/features/benchmark/portable-timing";
import { environmentTemplate, inspectMaterials, timingTemplate } from "@/features/benchmark/portable-timing-files";

const plan = createPortablePlan(
  {
    scenario: "HiddenParcel",
    tasks: [1, 2, 3].map((line) => ({
      source: "PrivateDesk",
      prompt: "Find the parcel code in document " + line,
      critical: line === 3,
      exact: true,
      fields: [{ key: "code", type: "string", value: "007" }],
    })),
    draft: null,
    at: null,
  },
  [1, 3],
  "en",
  "timing-test",
);
const budget = makeBudget(plan, [3], "both");
const all = makeBudget(plan, [1, 3], "both");
const row = (side: "A" | "B", line: number, shift: number) => ({
  side,
  line,
  load: [shift, shift + 3],
  queue: [shift + 2, shift + 5],
  generate: [shift + 5, shift + 9.5],
  save: [shift + 9, shift + 10],
});
const full = {
  kind: "full",
  host: "PrivateHost",
  clock: "start1",
  rows: [row("A", 1, 0), row("A", 3, 7), row("B", 1, 30), row("B", 3, 50)],
};
const selected = { kind: "selected", host: "PrivateHost", clock: "start2", rows: [row("A", 3, 0), row("B", 3, 0)] };
const data = (...runs: unknown[]) => JSON.stringify({ format: timingFormat, batch: plan.batch, runs });
const read = (...runs: unknown[]) => readTiming(plan, budget, data(...runs));
const error = (issue: string) => (e: unknown) => e instanceof TimingError && e.reason === issue;

test("31/33 · overlapping stages and concurrent requests count once, excluding idle gaps", () => {
  const result = read(selected, full);
  assert.equal(result.full?.active, 37);
  assert.equal(result.full?.phases.load.ms, 12);
  assert.equal(result.full?.phases.generate.ms, 18);
  assert.equal(result.selected?.active, 10);
  assert.equal(result.selected?.phases.queue.ms, 3);
  assert.equal(result.selected?.phases.save.ms, 1);
  assert.equal(result.difference, 27);
  assert.equal(read({ ...full, rows: [...full.rows].reverse() }).full?.active, 37);
  assert.equal(
    read(full, { ...selected, rows: [row("A", 3, 0), { ...row("B", 3, 1), save: [10, 55] }] }).difference,
    -18,
  );
});

test("32 · no cross-host or clock subtraction, no reversed interval or spoofed row", () => {
  const item = (extra: object) => ({ ...selected, rows: [{ ...selected.rows[0], ...extra }] });
  assert.throws(() => read(item({ clock: "start1" })), error("clock"));
  assert.throws(() => read(item({ host: "another" })), error("clock"));
  assert.throws(() => read(item({ generate: [5, 4] })), error("bounds"));
  assert.throws(() => read(item({ generate: [-1, 4] })), error("bounds"));
  assert.throws(() => read(item({ save: [3, 11] })), error("bounds"));
  assert.throws(() => read(item({ generate: [5, 5] })), error("bounds"));
  assert.throws(() => read(item({ line: 1 })), error("range"));
  assert.throws(() => read({ ...full, rows: [full.rows[0], full.rows[0]] }), error("duplicate"));
  assert.throws(() => read(item({ unexpected: 4 })), error("shape"));
  assert.throws(
    () => readTiming(plan, budget, data(full).replace('"line":1', '"line":1.0000000000000000001')),
    error("range"),
  );
  assert.throws(
    () => readTiming(plan, budget, data(full).replace('"line":1', '"line":1,"li\\u006ee":1')),
    error("shape"),
  );
  assert.throws(() => readTiming(plan, budget, data(full).replace(plan.batch, "other-batch")), error("batch"));
  const mixed = read(full, { ...selected, host: "SecondHost" });
  assert.ok(mixed.differentHosts);
  assert.equal(mixed.difference, undefined);
  assert.equal(mixed.selected?.active, 10);
  assert.equal(suggestedBatch(mixed, "A", 30, 2), undefined);
});

test("34–35 · missing stages are not zero and no estimate survives insufficient observations", () => {
  const partial = read({ ...selected, rows: [{ side: "A", line: 3, generate: [2, 5] }] });
  assert.equal(partial.selected?.observed, 1);
  assert.equal(partial.selected?.phases.queue.ms, null);
  assert.equal(partial.selected?.phases.generate.missing, 1);
  assert.equal(partial.selected?.phases.load.missing, 2);
  assert.equal(partial.selected?.active, 3);
  assert.equal(partial.selected?.complete, false);
  assert.equal(partial.difference, undefined);
  assert.equal(suggestedBatch(partial, "B", 30, 2), undefined);
  assert.equal(suggestedBatch(read(selected), "A", 30, 1), undefined);
  const report = read(full, selected);
  assert.equal(suggestedBatch(report, "A", 0.005, 2), 0);
  assert.equal(suggestedBatch(report, "B", 0.015, 2), 1);
  assert.equal(suggestedBatch(report, "B", 30, 4), 2);
  assert.equal(suggestedBatch(report, "A", 30, 1), 1);
});

const file = (text: string) => new File([text], "HiddenDesk.json");
const key = file(portableKey(plan));
const env = JSON.stringify({
  ...JSON.parse(environmentTemplate(plan)),
  host: "PrivateHost",
  system: "linux",
  chip: "chip-1",
  memoryGiB: 32,
  runtime: "Runtime-X",
  version: "1.2",
  models: { A: "SecretModelA", B: "SecretModelB" },
});
const attempt = (files: File[]) => inspectMaterials(plan, budget, files);
async function frozen() {
  return file(JSON.stringify(await freezeScope(plan, [], budget, 4, [], "2026-10-01T08:00:00.000Z")));
}

test("41 · exact scope, frozen key and complete environment are required for handoff", async () => {
  const scope = await frozen();
  const tasks = file(portableTasks({ ...plan, tasks: plan.tasks.slice(1) }));
  const result = await attempt([key, file(env), scope, tasks, file(data(full, selected))]);
  assert.ok(result?.complete);
  assert.deepEqual(result.missing, []);
  assert.ok(result.items[0].risk.includes("answers"));
  assert.ok(result.items[1].risk.includes("identity"));
  assert.ok(result.items[3].risk.includes("prompts"));
  assert.equal(result.timing?.difference, 27);
  assert.doesNotMatch(JSON.stringify(result), /SecretModel|Hidden|Private|timing-test|007|start2/);
  assert.deepEqual((await attempt([scope]))?.missing, ["key", "environment"]);
  const swapped = await inspectMaterials(plan, all, [key, file(env), scope]);
  assert.equal(swapped?.items[2].issue, "range");
  assert.deepEqual(swapped?.missing, ["scope"]);
  const badKey = file(portableKey(plan).replace("007", "009"));
  assert.equal((await attempt([badKey]))?.items[0].issue, "batch");
  assert.equal((await attempt([file(portableTasks(plan))]))?.items[0].issue, "range");
  assert.equal((await attempt([key, file(environmentTemplate(plan)), scope]))?.complete, false);
  assert.equal((await attempt([key, file(env), scope, scope]))?.complete, false);
  const duplicate = await attempt([file(data(full)), file(data(selected))]);
  assert.equal(duplicate?.timing, undefined);
  assert.deepEqual(
    duplicate?.items.map((i) => i.issue),
    ["duplicate", "duplicate"],
  );
});

test("42 · flag escaped paths, model IDs, private prompts and malformed files without retaining text", async () => {
  const result = await attempt([
    file('{"mo\\u0064el":"alias","prompt":"\\u002fUsers\\u002fexample\\u002fnotes"}'),
    file(JSON.stringify({ prompt: "C:\\Users\\owner\\data" })),
    file('{"api\\u005fkey":"placeholder"}'),
    new File([new Uint8Array([0xff])], "bad"),
    file(env.replace("SecretModelA", "/tmp/weights")),
  ]);
  assert.ok(result);
  for (const category of ["identity", "path", "prompts"] as const) assert.ok(result.items[0].risk.includes(category));
  assert.ok(result.items[1].risk.includes("path"));
  assert.ok(result.items[2].risk.includes("private"));
  assert.equal(result.items[3].issue, "read");
  assert.ok(result.items[4].risk.includes("path"));
  assert.doesNotMatch(JSON.stringify(result), /example|owner|placeholder|weights/);
  assert.equal(await inspectMaterials(plan, budget, [key], () => false), undefined);
  const template = JSON.parse(timingTemplate(plan, budget));
  assert.equal(template.runs[0].rows.length, 4);
  assert.deepEqual(
    template.runs[1].rows.map((r: { line: number }) => r.line),
    [3, 3],
  );
  assert.doesNotMatch(JSON.stringify(template), /007|Hidden|Private|Find/);
});
