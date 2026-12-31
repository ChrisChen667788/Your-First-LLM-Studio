import assert from "node:assert/strict";
import test from "node:test";
import { APP_LOCALES } from "@/lib/i18n";
import { createPortablePlan, portableKey, portableTasks } from "@/features/benchmark/portable-sheet";
import { assessHistory, historyBudget } from "@/features/benchmark/portable-history";
import { portableReport, type ScoredReply } from "@/features/benchmark/portable-review";
import { addImport, preflightFiles, queueLimit, splitBudget, undoImport } from "@/features/benchmark/portable-queue";
import { openReturningPlan, readReminders, reminderFile } from "@/features/benchmark/portable-reminders";
import { parsePortableResponses, stagePortableResponses } from "@/features/benchmark/portable-responses";
import type { PortableSide } from "@/features/benchmark/portable-types";

function fixture(batch = "localfixture", answer = "private-007", critical = true) {
  return createPortablePlan(
    {
      scenario: "Private shipping",
      draft: null,
      at: null,
      tasks: [1, 2, 3].map((n) => ({
        source: "hidden-reference-" + n,
        prompt: (n === 1 ? "配送便📦".repeat(5) : "包裹") + n,
        exact: true,
        critical: n === 1 && critical,
        fields: [{ type: "string", key: "code", value: n === 1 ? answer : "private-009" }],
      })),
    },
    [1, 3],
    "zh-CN",
    batch,
  );
}
const plan = fixture();
const [one, three] = plan.tasks;
const notes = { [one.id]: "value", [three.id]: "history" } as const;
const trials = { [one.id]: ["fence", "order"], [three.id]: ["extras"] };
const file = (data: string) => new File([data], "secret-local-file.json");
function answer(side: PortableSide, n: number, output = plan.tasks[n].expected) {
  return JSON.stringify({
    custom_id: plan.tasks[n].id,
    model: "model-" + side,
    id: "secret-receipt-" + side + n,
    status: "complete",
    output,
    studio: { round: 1, runId: "run-" + side, mode: "prompt", cache: "miss", template: "template" },
  });
}
const stage = (raw: string) => stagePortableResponses(plan, parsePortableResponses(raw)).stage;
function imported(...args: Parameters<typeof addImport>) {
  const result = addImport(...args);
  assert.equal(result.issue, undefined);
  return result.rows;
}
const budget = (rows: ScoredReply[]) => historyBudget(assessHistory(plan, rows), "gaps");

test("31–32 · split by original task and side, including UTF-8 and newline bytes", () => {
  const all = portableTasks(plan);
  const bytes = Buffer.byteLength(all);
  const [first, last] = all.split("\n");
  assert.ok(bytes > all.length);
  const wanted = { A: [3, 1, 1], B: [3], total: 3 };
  const exact = splitBudget(plan, wanted, bytes, 2);
  assert.deepEqual(exact, [
    { side: "A", lines: [1, 3], bytes, data: all, oversize: false },
    { side: "B", lines: [3], bytes: Buffer.byteLength(last), data: last, oversize: false },
  ]);
  for (const [cap, count] of [
    [bytes - 1, 2],
    [bytes, 1],
  ]) {
    const parts = splitBudget(plan, wanted, cap, count);
    assert.deepEqual(
      parts.map((p) => p.data),
      [first, last, last],
    );
    assert.ok(parts.every((p) => p.bytes === Buffer.byteLength(p.data) && !p.oversize));
  }
  const tiny = splitBudget(plan, wanted, Buffer.byteLength(first) - 1, 2);
  assert.deepEqual(
    tiny.filter((p) => p.oversize).flatMap((p) => p.lines),
    [1],
  );
  assert.doesNotMatch(all, /private-|hidden-reference|critical|Private shipping/);
  assert.throws(() => splitBudget(plan, { ...wanted, B: [2] }, bytes, 1), /mapping/);
  for (const cap of [0, -1, 0.1, NaN, Infinity]) {
    assert.throws(() => splitBudget(plan, wanted, cap, 2), /budget/);
    assert.throws(() => splitBudget(plan, wanted, bytes, cap), /budget/);
  }
});

test("33 · a wrong batch, malformed UTF-8, ambiguous mapping or collision cannot discard an adjacent good file", async () => {
  const a = answer("A", 0);
  const foreign = answer("A", 1).replace(plan.batch, "otherfixture");
  const mixed = a + "\r\n" + foreign;
  const collision = a + "\n" + answer("A", 0, "wrong");
  const result = await preflightFiles(
    plan,
    [
      file(mixed),
      new File([Uint8Array.of(0xc3, 0x28)], "private.json"),
      file(collision),
      file(JSON.stringify({ output: "unbound", status: "complete" })),
      file(a + "\n" + a),
      file(answer("B", 1)),
    ],
    () => true,
  );
  assert.ok(result);
  assert.deepEqual(
    result.map((r) => [r.number, r.issue]),
    [
      [1, "mixed"],
      [2, "read"],
      [3, "conflict"],
      [4, "choose"],
      [5, undefined],
      [6, undefined],
    ],
  );
  assert.equal(result[0].line, 2);
  assert.equal(result[2].line, 1);
  assert.ok(result.slice(0, 4).every((r) => !r.stage));
  assert.doesNotMatch(JSON.stringify(result.slice(0, 4)), /private|secret|fixture|wrong/);
  assert.equal(result[4].stage?.duplicates, 1);
  assert.equal(result[4].stage?.replies.length, 1);
  assert.equal(result[5].stage?.replies[0].id, three.id);
  for (const raw of [mixed, collision]) assert.equal(addImport(plan, [], "A", stage(raw), 1).issue, "mapping");
  for (const items of [[], Array(queueLimit + 1).fill(file(a))])
    await assert.rejects(
      preflightFiles(plan, items, () => true),
      /count/,
    );
  let active = true;
  const pending = preflightFiles(plan, [file(a), file(a)], () => active);
  active = false;
  assert.equal(await pending, undefined);
});

test("34–35 · source and line identify both sides of a collision, atomic undo restores scores and cost", () => {
  const a = stage(answer("A", 0));
  const b = stage(answer("B", 0));
  const original = imported(plan, [], "A", a, 1);
  const paired = imported(plan, original, "B", b, 2);
  assert.equal(a.replies[0].source, undefined);
  const before = portableReport(plan, paired).summary;
  assert.equal(before.history.covered, 1);
  assert.deepEqual(before.A.personal, { passed: 1, checked: 1 });
  assert.deepEqual(budget(paired), { A: [3], B: [3], total: 2 });
  for (const source of [0, -1, 1, 2, 1.1, NaN]) assert.equal(addImport(plan, paired, "A", a, source).issue, "mapping");
  const conflict = imported(plan, paired, "A", stage(answer("A", 1) + "\n" + answer("A", 0, "private-wrong")), 3);
  const history = assessHistory(plan, conflict);
  assert.equal(history.tasks[0].latest.reason, "conflict");
  assert.equal(history.counts.conflicts, 2);
  assert.deepEqual(
    conflict.filter((r) => r.side === "A" && r.reply.id === one.id).map((r) => [r.reply.source, r.reply.line]),
    [
      [1, 1],
      [3, 2],
    ],
  );
  assert.notDeepEqual(budget(conflict), budget(paired));
  const restored = undoImport(conflict);
  assert.deepEqual(restored, paired);
  assert.deepEqual(portableReport(plan, restored).summary, before);
  assert.deepEqual(budget(restored), budget(paired));
  assert.deepEqual(undoImport(restored), original);
  assert.deepEqual(undoImport(original), []);
  assert.deepEqual(undoImport([]), []);
  assert.doesNotMatch(
    JSON.stringify(portableReport(plan, conflict).summary),
    /private|secret|fixture|配送|template|model-|run-/,
  );
});

test("36–38/40–42 · the checklist carries selected categories only and never modifies the frozen policy", async () => {
  const key = portableKey(plan);
  const raw = await reminderFile(plan, { [one.id]: "format" }, trials);
  assert.doesNotMatch(
    raw,
    /secret|localfixture|hidden-reference|private|配送|包裹|code|critical|extras|Private shipping/,
  );
  const data = JSON.parse(raw);
  assert.deepEqual(Object.keys(data).sort(), ["entries", "format", "scope"]);
  assert.deepEqual(data.entries, [{ line: 1, rule: data.entries[0].rule, reason: "format", try: ["fence", "order"] }]);
  const read = await readReminders(plan, raw);
  assert.deepEqual(read, { notes: { [one.id]: "format" }, trials: { [one.id]: trials[one.id] }, changed: [] });
  assert.equal(portableKey(plan), key);
  assert.deepEqual((await readReminders(plan, await reminderFile(plan, { [three.id]: "missing" }, {}))).trials, {});
  await assert.rejects(reminderFile(plan, {}, {}), /selection/);
  await assert.rejects(reminderFile(plan, { other: "history" }, {}), /selection/);
  await assert.rejects(reminderFile(plan, notes, { [one.id]: ["fence", "fence"] }), /selection/);
});

test("39 · changing an expected value or critical flag invalidates that task only", async () => {
  const raw = await reminderFile(plan, notes, trials);
  for (const changed of [fixture(plan.batch, "new-answer"), fixture(plan.batch, undefined, false)]) {
    const saved = portableKey(changed);
    const result = await openReturningPlan([file(raw), file(saved)], "en");
    assert.deepEqual(result.plan.reminders, {
      changed: [1],
      notes: { [three.id]: "history" },
      trials: { [three.id]: ["extras"] },
    });
    assert.equal(portableKey(result.plan), saved);
  }
});

test("41–44 · reject hidden extra keys, duplicate JSON members, invalid reasons, trial types, wrong scope and oversized input", async () => {
  const raw = await reminderFile(plan, notes, trials);
  const data = JSON.parse(raw);
  const entry = data.entries[0];
  for (const bad of [
    { ...data, path: "/private" },
    { ...data, scope: "unknown" },
    { ...data, format: "unknown" },
    { ...data, entries: [] },
    { ...data, entries: [entry, entry] },
    ...[
      { line: 2 },
      { line: "1" },
      { reason: "free text" },
      { try: ["unknown"] },
      { try: ["order", "order"] },
      { try: "extras" },
      { rule: "bad" },
      { output: "private-answer" },
    ].map((patch) => ({ ...data, entries: [{ ...entry, ...patch }] })),
  ])
    await assert.rejects(readReminders(plan, JSON.stringify(bad)));
  await assert.rejects(readReminders(plan, raw.replace('"reason":', '"reason":"value","reason":')));
  await assert.rejects(readReminders(plan, raw.replace('"format":', '"format":"old","format":')));
  await assert.rejects(readReminders(plan, JSON.stringify({ ...data, scope: "字".repeat(2800) })), /size/);
  await assert.rejects(readReminders(fixture("otherfixture"), raw), /batch/);
  await assert.rejects(readReminders({ ...plan, locale: "en" }, raw), /batch/);
  await assert.rejects(readReminders({ ...plan, tasks: [three, one] }, raw), /batch/);
});

test("43–45 · legacy tasks and checklists restore in all five display languages in arbitrary file order", async () => {
  const key = file(portableKey(plan)),
    tasks = file(portableTasks(plan)),
    list = file(await reminderFile(plan, notes, trials));
  for (const locale of APP_LOCALES) {
    for (const files of [
      [key],
      [tasks, key],
      [key, list],
      [list, tasks, key],
      [key, list, tasks],
      [tasks, key, list],
    ]) {
      const result = await openReturningPlan(files, locale);
      assert.equal(result.files, files.includes(tasks) ? 2 : 1);
      assert.equal(portableKey(result.plan), portableKey(plan));
      assert.deepEqual(result.plan.tasks, plan.tasks);
      assert.deepEqual(result.plan.reminders, files.includes(list) ? { notes, trials, changed: [] } : undefined);
    }
  }
  const other = fixture("otherfixture");
  for (const files of [
    [],
    [list],
    [key, list, list],
    [tasks, list],
    [key, key, list],
    [key, list, tasks, tasks],
    [file(portableKey(other)), list],
    [key, list, file(portableTasks(other))],
  ]) {
    await assert.rejects(openReturningPlan(files, "en"));
  }
  assert.deepEqual((await openReturningPlan([key, list], "ja")).plan.reminders, { notes, trials, changed: [] });
});
