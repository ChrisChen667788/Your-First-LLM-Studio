import assert from "node:assert/strict";
import test from "node:test";
import { createPortablePlan, portableKey, portableTasks, readPortableKey } from "@/features/benchmark/portable-sheet";
import { appendPortable, portableReport, restoreIssues, type ScoredReply } from "@/features/benchmark/portable-review";
import { parsePortableResponses, stagePortableResponses } from "@/features/benchmark/portable-responses";
import { assessBatch, pairBatch } from "@/features/benchmark/personal-json-batch";
import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import { inspectReceipts, auditBatch, verifiedSwitchVisits, aggregateReceipt } from "@/features/benchmark/return-audit";
import type { DraftState } from "@/features/benchmark/draft-backup";

const local: DraftState = {
  scenario: "PrivateDesk",
  draft: null,
  at: null,
  tasks: [
    {
      prompt: "Return the code and count on the label",
      source: "HiddenBranch",
      exact: false,
      critical: true,
      fields: [
        { key: "code", type: "string", value: "007" },
        { key: "count", type: "number", value: "12" },
      ],
    },
    {
      prompt: "Read the payment flag",
      source: "HiddenBranch",
      exact: true,
      critical: false,
      fields: [{ key: "paid", type: "boolean", value: "false" }],
    },
  ],
};
const plan = createPortablePlan(local, [1, 2], "en", "session99");
const [first, second] = plan.tasks;
const normal = (output: string, id = first.id) => ({ custom_id: id, status: "complete", output });
const stage = (...items: unknown[]) =>
  stagePortableResponses(plan, parsePortableResponses(items.map((item) => JSON.stringify(item)).join("\n"))).stage;
function add(rows: ScoredReply[], side: "A" | "B", ...items: unknown[]) {
  const next = appendPortable(plan, rows, side, stage(...items));
  assert.ok(next.rows, next.issue);
  return next.rows;
}

test("13–15 · personal and strict checks preserve typed keys, source tokens and separate denominators", () => {
  const outputs = [
    '{"code":"007","count":12}',
    '{"count":12,"code":"007"}',
    '{"code":"007","count":12.0}',
    '{"code":"007","count":12,"more":0}',
    '{"code":"007","count":13}',
    '{"code":7,"count":12}',
    '{"code":"007","count":12,"count":9}',
  ];
  for (const [i, text] of outputs.entries()) {
    const [row] = add([], "A", normal(text));
    const { passed } = evaluatePersonalJson(text, first.rule, first.id);
    assert.equal(row.verdict, passed === null ? "pending" : passed ? "pass" : "fail");
    assert.equal(row.strict, i === 0 ? "pass" : "fail");
    if (i >= 1 && i <= 3) assert.equal(row.verdict, "pass");
    if (i === 4) assert.match(row.field ?? "", /count/);
    if (i === 6) assert.equal(row.problem, "duplicate");
  }
  const left = add([], "A", normal(outputs[1]), {
    custom_id: second.id,
    choices: [{ message: { role: "assistant", content: second.expected }, finish_reason: "length" }],
  });
  const both = add(left, "B", normal(outputs[0]), normal('{"paid":false,"unwanted":0}', second.id));
  const report = portableReport(plan, both);
  assert.deepEqual(report.summary.A, {
    personal: { passed: 1, checked: 1 },
    strict: { passed: 0, checked: 1 },
    different: 1,
  });
  assert.deepEqual(report.summary.B, {
    personal: { passed: 1, checked: 2 },
    strict: { passed: 1, checked: 2 },
    different: 0,
  });
  assert.equal(report.included.has(left[1]), false);
  assert.deepEqual(report.unresolved, [second.id]);
});

test("28/32 · split imports cannot make two inconsistent completed receipts for the same slot comparable", () => {
  const r = {
    ...normal(first.expected),
    model: "local-A",
    id: "id1",
    studio: { template: "abc", cache: "miss", runId: "first", mode: "prompt" },
  };
  const a = add([], "A", r);
  const ab = add(a, "B", { ...r, id: "id2", studio: { ...r.studio, runId: "second" } });
  for (const other of [
    { ...r, id: "id3" },
    { ...r, studio: { ...r.studio, runId: "third" } },
    { ...r, id: "id4", studio: { ...r.studio, runId: "third" } },
  ]) {
    assert.equal(stage(r, other).conflicts, 1);
    const counts = portableReport(plan, add(ab, "A", other)).summary;
    assert.equal(counts.A.personal.checked, 0);
    assert.equal(counts.history.conflicts, 2);
    assert.equal(counts.history.covered, 0);
  }
  const unchanged = portableReport(plan, add(ab, "A", r)).summary;
  assert.equal(unchanged.A.personal.checked, 1);
  assert.equal(unchanged.history.duplicates, 1);
  assert.equal(unchanged.history.covered, 1);
  assert.equal(unchanged.history.repeated, 0);
});

test("30/45 · bad mappings and cumulative limits reject atomically", () => {
  const ok = stage(normal(first.expected));
  const base = add([], "A", normal(first.expected));
  const row = ok.replies[0];
  for (const replies of [[], [row, row], [{ ...row, round: 0 }], [{ ...row, id: "wrong" }]]) {
    assert.equal(appendPortable(plan, base, "B", { ...ok, replies }).issue, "mapping");
  }
  assert.equal(appendPortable(plan, Array(256).fill(base[0]), "B", ok).issue, "limit");
  const filled = Array.from({ length: 100 }, () => ({ ...base[0], reply: { ...row, text: "文".repeat(7000) } }));
  assert.equal(appendPortable(plan, filled, "B", ok).issue, "limit");
  assert.equal(base.length, 1);
  assert.equal(base[0].reply.text, first.expected);
});

test("40/42 · return original tasks in frozen order without duplicate weighting or silently replacing the draft", () => {
  const reopened = readPortableKey(portableKey(plan), "ja");
  assert.equal(portableTasks(reopened), portableTasks(plan));
  assert.equal(restoreIssues(local, reopened, [first.id, first.id]), null);
  assert.equal(restoreIssues(local, reopened, ["wrong"]), null);
  const entry = restoreIssues(local, reopened, [second.id, first.id]);
  assert.deepEqual(entry?.next.tasks, local.tasks);
  assert.equal(entry?.preview.added, 0);
  const reduced = { ...local, tasks: [local.tasks[0]] };
  const recovered = restoreIssues(reduced, reopened, [second.id]);
  assert.equal(recovered?.preview.added, 1);
  assert.deepEqual(recovered?.preview.merged?.tasks, local.tasks);
  assert.equal(reduced.tasks.length, 1);
});

test("43/47 · legacy checks stay available and importing their output cannot fabricate new-run evidence", () => {
  const old = JSON.stringify({ custom_id: first.id, expected: JSON.parse(first.expected) });
  const answer = normal(first.expected);
  assert.equal(assessBatch(pairBatch(old, JSON.stringify(answer))).counts.reviewed, 1);
  assert.throws(() => readPortableKey(old, "en"));
  const rows = add(add([], "A", answer), "B", { ...answer, model: "/Users/HiddenBranch/private-model" });
  const { summary } = portableReport(plan, rows);
  assert.equal(summary.A.personal.passed, 1);
  assert.equal(summary.history.covered, 0);
  assert.equal(summary.history.unknown, 2);
  assert.doesNotMatch(
    JSON.stringify(summary),
    /HiddenBranch|PrivateDesk|session99|Users|model|007|prompt|output|code|responseId|runId/,
  );
});

test("49/50 · portable replays, keys and aggregate counts provide no device or voluntary return proof", async () => {
  const replay = add([], "A", normal(first.expected));
  const { summary } = portableReport(plan, replay);
  const audit = auditBatch(
    await inspectReceipts(
      [portableKey(plan), portableTasks(plan), JSON.stringify(summary)].map((s) => new File([s], "answer.json")),
    ),
  );
  assert.equal(verifiedSwitchVisits(audit, true), null);
  assert.equal(aggregateReceipt(audit, true), null);
});
