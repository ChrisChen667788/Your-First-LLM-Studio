import assert from "node:assert/strict";
import test from "node:test";
import {
  loadBudget,
  loadCommand,
  maxHandoffBytes,
  parseHandoff,
  retryPlan,
  safeModel,
  safePort,
  shareCounts,
} from "../features/benchmark/load-handoff";
import { loadRecovery } from "../features/benchmark/load-recovery";
import { parseLocalLoad } from "../features/benchmark/local-load-import";
import { defaultLoadPlan, loadReportPayload, services, type LocalLoad } from "../features/benchmark/local-load";
import { planLoad } from "../scripts/local-load-plan";
import { interruptedWarmup, loadFixture, oldLoad, repeatedFixture } from "./fixtures/local-load";

const roundTrip = (data: unknown) => parseHandoff(JSON.stringify(data));
const run = (r: LocalLoad) => parseLocalLoad(JSON.stringify(loadReportPayload(r)));
const plan = () => retryPlan(defaultLoadPlan, 2, "level");
const abort = () => {
  const r = loadFixture();
  r.status = "failed";
  const b = r.batches[1];
  b.rows = b.rows.slice(0, 2);
  b.rows[1] = { ...b.rows[1], outcome: "busy", tokens: null, visibleMs: null, firstMs: null };
  return run(r);
};

test("6.26 incomplete level, unissued work and serialized timeout are not interchangeable", () => {
  const report = abort();
  const data = loadRecovery(report)!;
  assert.equal(data.unissued, 2);
  assert.deepEqual(loadBudget(data.level.plan), { timed: 4, maxCalls: 5, serialMs: 1500000, cappedMs: 900000 });
  assert.equal(data.level.plan.widths[0], 2);
  assert.equal(data.level.plan.rounds, report.plan.rounds);
  assert.deepEqual(report.plan.widths, [1, 2]);
  const stage = report.batches[1];
  stage.rows.push(...loadFixture().batches[1].rows.slice(2));
  [stage.rows[1], stage.rows[3]] = [loadFixture().batches[1].rows[1], { ...stage.rows[1], index: 3, startMs: 500 }];
  assert.equal(loadRecovery(run(report))!.unissued, 0);
});
test("6.26 one serial round without warm-up preserves workload, deadline, timeout and total limit", () => {
  const r = interruptedWarmup();
  r.plan = { ...r.plan, rounds: 8, workload: "json", deadlineMs: 100, timeoutMs: 500, budgetMs: 12000 };
  const data = loadRecovery(run(r))!;
  assert.equal(data.unissued, 32);
  assert.deepEqual(data.diagnostic.plan, { ...r.plan, widths: [1], warmups: 0, rounds: 1 });
  assert.deepEqual(loadBudget(data.diagnostic.plan), { timed: 4, maxCalls: 4, serialMs: 2000, cappedMs: 2000 });
  r.plan.warmups = 0;
  r.warmup = [];
  r.status = "budget";
  assert.equal(loadBudget(loadRecovery(run(r))!.level.plan).maxCalls, 32);
});
test("6.27 only a bounded, exact handoff round-trips, including escaped duplicate keys", () => {
  const wanted = plan();
  assert.deepEqual(roundTrip(wanted), wanted);
  const text = JSON.stringify(wanted);
  for (const invalid of [
    text.replace('"rounds":1', '"rounds":0,"\\u0072ounds":1'),
    text.replace('"schema":', '"schema":"invalid","schema":'),
    text.replace('"rounds":1', '"rounds":1.0000000000000000001'),
    text.replace('"rounds":1', '"rounds":1E0'),
    " ".repeat(maxHandoffBytes) + text,
    " ".repeat(maxHandoffBytes - 1) + "汉",
    '{"__proto__":{},' + text.slice(1),
  ])
    assert.throws(() => parseHandoff(invalid));
  for (const changed of [
    { ...wanted, service: "ollama" },
    { ...wanted, mode: "diagnostic" },
    { ...wanted, mode: "shell" },
    { ...wanted, plan: { ...wanted.plan, widths: [1, 2] } },
    { ...wanted, plan: { ...wanted.plan, widths: [5] } },
    { ...wanted, plan: { ...wanted.plan, rounds: 33 } },
    { ...wanted, plan: { ...wanted.plan, argv: "--model" } },
    { ...wanted, plan: { ...wanted.plan, workload: "text" } },
    loadFixture(),
  ])
    assert.throws(() => roundTrip(changed));
});
test("6.27 commands can only use locally chosen service, safe identifiers and loopback ports", () => {
  const file = plan();
  for (const service of services) {
    const command = loadCommand(file.plan, service, "a/b.c-90:Q4@gguf", "3111", false);
    const { model, port, plan, dry, legacy, service: target } = planLoad(command.split(" ").slice(2));
    assert.deepEqual(
      { model, port, plan, dry, legacy, service: target },
      { service, model: "a/b.c-90:Q4@gguf", port: 3111, plan: file.plan, dry: false, legacy: false },
    );
  }
  for (const id of ["", "x y", "x\ny", "--dry-run", "abc>file", "$(id)", "x;ls", "../private", "a".repeat(1025)]) {
    assert.equal(safeModel(id), false);
    assert.throws(() => loadCommand(file.plan, "ollama", id, "11434", false));
  }
  assert.throws(() => loadCommand(file.plan, "remote", "ok", "11434", false));
  for (const port of ["1023", "08080", "65536", "1e4", "1234 --dry-run"]) assert.equal(safePort(port), false);
});
test("6.27 local vLLM path IDs survive command parsing but cannot enter handoff files", () => {
  const file = plan();
  for (const id of ["/models/Qwen3-4B", "./models/Qwen3-4B"]) {
    const command = loadCommand(file.plan, "vllm", id, "8000", false);
    assert.equal(planLoad(command.split(" ").slice(2)).model, id);
    assert.throws(() => roundTrip({ ...file, model: id }));
    assert.throws(() => roundTrip({ ...file, plan: { ...file.plan, model: id } }));
    assert.ok(!JSON.stringify(roundTrip(file)).includes(id));
  }
  for (const id of ["/", "./", "//share/ID", "/models/../file", "./a b", "/m;echo", "./foo>bar", "/m/$(cmd)"]) {
    assert.equal(safeModel(id), false);
  }
});
test("6.26 minimal diagnostics keep the shortest allowed timeout and original deadline", () => {
  const original = { ...defaultLoadPlan, timeoutMs: 100, deadlineMs: 75, budgetMs: 1000 };
  const { plan } = retryPlan(original, 2, "diagnostic");
  const command = loadCommand(plan, "vllm", "MODEL_ID", "", true);
  assert.match(command, /--deadline-ms 75 --timeout-ms 100 --budget-ms 1000 --dry-run$/);
  assert.equal(loadBudget(plan).serialMs, 400);
});
test("6.32 counts drop identifiers, retain unsent work, avoid estimated deadlines on legacy reports", () => {
  const a = shareCounts(abort());
  assert.deepEqual(roundTrip(a), a);
  assert.deepEqual(a.totals, {
    planned: 8,
    sent: 6,
    completed: 5,
    failed: 1,
    unsent: 2,
    correct: 4,
    timely: 3,
    incorrect: 1,
    lateCorrect: 1,
  });
  assert.doesNotMatch(
    JSON.stringify(a),
    /model|service|artifact|protocol|intervals|platform|lm-studio|darwin|node|memory|measuredAt|tokens|rows|startMs|a{64}|b{64}/,
  );
  const b = shareCounts(run(interruptedWarmup()));
  assert.deepEqual(roundTrip(b), b);
  assert.equal(b.warmup.failed, 1);
  assert.equal(b.totals.unsent, 8);
  assert.throws(() => shareCounts(parseLocalLoad(JSON.stringify(oldLoad()))));
});
test("6.32 only measured completions contribute to coarse optional duration bands", () => {
  const a = shareCounts(run(repeatedFixture()), true);
  assert.deepEqual(roundTrip(a), a);
  assert.deepEqual(a.levels[0].intervals, [0, 8, 0, 0, 0]);
  const b = shareCounts(abort(), true);
  assert.deepEqual(b.levels[1].intervals, [0, 1, 0, 0, 0]);
  assert.equal(shareCounts(run(loadFixture())).levels[0].intervals, undefined);
});
test("6.32 validate nested counts, totals, wave order, deadline consistency and histogram length", () => {
  const file = shareCounts(run(loadFixture()), true);
  for (const key of Object.keys(file.totals)) {
    for (const scope of ["totals", "levels"] as const) {
      const copy = structuredClone(file);
      const row = scope === "totals" ? copy.totals : copy.levels[0];
      row[key as keyof typeof file.totals]++;
      assert.throws(() => roundTrip(copy));
    }
  }
  const edit = (mutate: (r: typeof file) => void) => {
    const copy = structuredClone(file);
    mutate(copy);
    assert.throws(() => roundTrip(copy));
  };
  edit((r) => r.levels.reverse());
  edit((r) => (r.levels[0].intervals = [4, 0, 0, 0, 0]));
  edit((r) => (r.levels[0].intervals = [0, 0, 0, 4, 0]));
  edit((r) => (r.levels[0].intervals = [0, 3, 0, 0, 0]));
  edit((r) => (r.levels[0].intervals = [0, 4, 0, 0]));
  edit((r) => (r.warmup.completed = 0));
  edit((r) => (r.warmup = { planned: 1, sent: 1, failed: 1, unsent: 0, completed: 0 }));
  edit((r) => (r.timing = false));
  assert.throws(() => roundTrip({ ...file, endpoint: "private" }));
  const malformed = abort();
  malformed.batches[1].rows.pop();
  assert.throws(() => shareCounts(malformed));
});
