import assert from "node:assert/strict";
import test from "node:test";
import { APP_LOCALES } from "@/lib/i18n";
import { createPortablePlan, portableKey } from "@/features/benchmark/portable-sheet";
import { appendPortable, portableReport } from "@/features/benchmark/portable-review";
import { parsePortableResponses, stagePortableResponses } from "@/features/benchmark/portable-responses";
import { repairTrial } from "@/features/benchmark/portable-repair";
import { changeReview, emptyReview, orderReview, reviewItems } from "@/features/benchmark/portable-lifecycle";
import {
  openReturningPlan,
  readReminders,
  reminderFile,
  rollbackLifecycle,
} from "@/features/benchmark/portable-reminders";

function fixture(changed = false) {
  return createPortablePlan(
    {
      scenario: "Current invoice",
      draft: null,
      at: null,
      tasks: [1, 2, 3].map((n) => ({
        prompt: "private-message-" + n,
        source: "private-source",
        critical: n === 3,
        exact: true,
        fields: [{ key: "code", type: "string", value: changed && n === 3 ? "new" : "secret" }],
      })),
    },
    [1, 2, 3],
    "zh-CN",
    "privatebatch99",
  );
}
const plan = fixture();
const [one, two, three] = plan.tasks;
const notes = { [one.id]: "value", [two.id]: "missing", [three.id]: "format" } as const;
const life = {
  [one.id]: { ...emptyReview, deferred: true },
  [three.id]: { ...emptyReview, keep: true, resolved: 2 },
};
const file = (s: string) => new File([s], "private.json");
function rows(output: string, round = 1, cache = "miss", model = "private-model", runId = "secret-run-" + round) {
  const { stage } = stagePortableResponses(
    plan,
    parsePortableResponses(
      JSON.stringify({
        custom_id: three.id,
        id: "secret-response-" + round,
        status: "complete",
        output,
        model,
        studio: { cache, runId, mode: "prompt", template: "private-template", round },
      }),
    ),
  );
  const result = appendPortable(plan, [], "B", stage);
  assert.ok(result.rows);
  return result.rows;
}
test("36/39/44 · reopen private deferrals and required tasks without authorizing a retest", async () => {
  const v1 = await reminderFile(plan, notes, {});
  assert.equal(JSON.parse(v1).format, "studio.task-reminders.v1");
  assert.equal((await readReminders(plan, v1)).lifecycle, undefined);
  const v2 = await reminderFile(plan, notes, {}, life);
  assert.equal(JSON.parse(v2).format, "studio.task-reminders.v2");
  assert.doesNotMatch(v2, /private|secret|score|ret[eE]st|output|prompt|response/i);
  for (const locale of APP_LOCALES) {
    const next = (await openReturningPlan([file(v2), file(portableKey(plan))], locale)).plan;
    assert.deepEqual(next.reminders, { notes, changed: [], trials: {}, lifecycle: life });
    assert.equal(portableKey(next), portableKey(plan));
    const full = rows(three.expected);
    const summary = portableReport(next, full);
    const items = reviewItems(next, life, full);
    assert.deepEqual(
      orderReview(items, next, summary.unresolved).map((t) => t.task.line),
      [3, 2, 1],
    );
    assert.deepEqual(portableReport(next, full), summary);
    assert.ok(summary.unresolved.includes(three.id));
  }
  const single = await reminderFile(plan, { [two.id]: "value" }, {}, life);
  assert.equal(JSON.parse(single).format, "studio.task-reminders.v1");
  assert.doesNotMatch(single, /resolved|deferred|keep|archived/);
});
test("37 · require a real B pass, never a trial, a cache hit, conflicting rows or missing provenance", () => {
  const bad = rows("```json\n" + three.expected + "\n```");
  assert.equal(repairTrial(plan, bad[0], ["fence"]).result.verdict, "pass");
  const pass = rows(three.expected, 2);
  for (const set of [
    bad,
    rows(three.expected, 2, "hit"),
    rows(three.expected, 2, "unknown"),
    [...pass, ...rows("{}", 2)],
    pass.map((r) => ({ ...r, side: "A" as const })),
    pass.map((r) => ({ ...r, reply: { ...r.reply, runId: undefined } })),
    pass.map((r) => ({ ...r, reply: { ...r.reply, model: undefined } })),
    pass.map((r) => ({ ...r, reply: { ...r.reply, context: { previous: "missing" } } })),
  ]) {
    assert.equal(reviewItems(plan, {}, set)[2].eligible, undefined);
  }
  assert.equal(reviewItems(plan, {}, pass)[2].eligible, 2);
  assert.deepEqual(rollbackLifecycle(plan, life, pass), life);
  assert.deepEqual(rollbackLifecycle(plan, life, [])[three.id], { ...emptyReview, keep: true });
});
test("38 · a new candidate can restart at round one, while rule drift suppresses historical markers", async () => {
  const saved = { ...life, [two.id]: { ...emptyReview, keep: false }, [three.id]: { ...life[three.id], keep: false } };
  const text = await reminderFile(plan, notes, {}, saved);
  const previous = { ...plan, reminders: await readReminders(plan, text) };
  const failed = rows("{}", 1, "miss", "another-model");
  const items = reviewItems(previous, saved, failed);
  assert.equal(items[2].recurred, true);
  assert.equal(orderReview(items, previous, [])[0].task.line, 3);
  assert.equal(reviewItems(previous, saved, rows("{}", 1, "hit"))[2].recurred, false);
  assert.equal(reviewItems(previous, saved, [])[2].recurred, false);
  assert.deepEqual(rollbackLifecycle(previous, saved, []), saved);
  const other = fixture(true);
  const changed = { ...other, reminders: await readReminders(other, text) };
  assert.deepEqual(changed.reminders.changed, [3]);
  assert.equal(changed.reminders.lifecycle?.[three.id], undefined);
  const drift = reviewItems(changed, changed.reminders.lifecycle!, failed);
  assert.equal(drift[2].changed, true);
  assert.equal(drift[2].recurred, false);
});
test("40 · undo archive restores priority, deferral, original order, reason and round on another display language", async () => {
  const before = await reminderFile(plan, notes, {}, life);
  const archived = changeReview(life, three.id, { ...life[three.id], archived: true });
  const saved = await reminderFile(plan, notes, {}, archived);
  const next = (await openReturningPlan([file(portableKey(plan)), file(saved)], "en")).plan;
  assert.equal(orderReview(reviewItems(next, archived, []), next, []).at(-1)?.task.line, 3);
  const restored = changeReview(archived, three.id, { ...archived[three.id], archived: false });
  assert.equal(await reminderFile(next, next.reminders!.notes, {}, restored), before);
  assert.deepEqual(
    orderReview(reviewItems(next, restored, []), next, []).map((t) => t.task.line),
    [3, 2, 1],
  );
  assert.equal(changeReview(restored, one.id, emptyReview)[one.id], undefined);
});
test("44 · closed whitelist rejects malformed flags, forged required-task status and ambiguous round values", async () => {
  const text = await reminderFile(plan, notes, {}, life);
  for (const bad of [
    text.replace('"resolved":2', '"resolved":1.9999999999999999999'),
    text.replace('"resolved":2', '"resolved":0'),
    text.replace('"resolved":2', '"resolved":10000'),
    text.replace('"resolved":2', '"resolved":2,"resolved":2'),
    text.replace('"resolved":2', '"resolved":"secret"'),
    text.replace('"keep":false', '"keep":true'),
    text.replace('"archived":false', '"archived":0'),
    text.replace('"archived":false', '"archived":false,"path":"private"'),
    text.replace("studio.task-reminders.v2", "studio.task-reminders.v1"),
  ]) {
    await assert.rejects(readReminders(plan, bad));
  }
  await assert.rejects(reminderFile(plan, notes, {}, { [one.id]: { ...emptyReview, keep: true } }));
});
