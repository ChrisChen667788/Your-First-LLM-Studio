import assert from "node:assert/strict";
import test from "node:test";
import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import {
  parseConversationInput, prepareConversationPack, conversationExample, readConversationFile,
  CONVERSATION_PROMPT_LIMIT, type ConversationRow,
} from "@/features/benchmark/conversation-input";
import { composeQuestion, type ConversationContext } from "@/features/benchmark/conversation-context";
import { questions, selectionFor, noPicks, pickBatch, findQuestions, conversationCounts } from "@/features/benchmark/conversation-view";
import { inspectDraft, blankFields, selectDraft } from "@/features/benchmark/task-review";
import { sameRegressionMaterial } from "@/features/benchmark/upgrade-regression-types";
import { rebuildUpgradePlan } from "@/features/benchmark/upgrade-planner";
import { readPersonalImport } from "@/features/benchmark/upgrade-import";

const chat = (...text: string[]) => ({ messages: text.map(content => ({ role: "user", content })) });
function rows(input: string = conversationExample) {
  const result = parseConversationInput(input);
  assert.ok(result.ok);
  return result.rows;
}
const first = rows()[0], followup = rows()[1];
const shared: ConversationContext = { mode: "premise", premise: "The post office opens at 8." };
const cited: ConversationContext = {
  material: "support", excerpts: "Bank opens at 10.\nPost office opens at 8.", citation: "2", answer: "8",
};
function prepare(row: ConversationRow, context?: ConversationContext, prompt = row.prompt) {
  return prepareConversationPack([row], [{ id: row.id, prompt, context }], "en");
}
function task(row: ConversationRow, context?: ConversationContext, prompt = row.prompt) {
  const result = prepare(row, context, prompt);
  assert.ok(result.ok, JSON.stringify(result));
  return result.pack.cases[0];
}

test("5.15.1 unresolved follow-ups can be located but never passed on, even when an export starts mid-chat", () => {
  const data = rows(JSON.stringify([chat("第一题", "再正式些"), chat("再正式些"), chat("Make it more formal.")]));
  const view = questions(data, new Map());
  const pending = findQuestions(view, new Set(), "pending", 0, false);
  assert.deepEqual(pending.map(row => row.id), [2, 3, 4]);
  assert.deepEqual([...pickBatch(noPicks(), view).ids], [1]);
  for (const row of pending) assert.deepEqual(prepare(row), { ok: false, problem: "needs-context", id: row.id });
});

test("5.15.2 numbering survives a skipped turn, filtering and a different selection order", () => {
  const data = rows(JSON.stringify([chat(""), chat("", "Clarify.")]));
  assert.deepEqual([data[0].source, data[0].turn, data[0].id], [2, 2, 1]);
  assert.equal(task(data[0], shared).caseId, "chat-2-2");
});

test("5.15.3 standalone edits can join bulk selection, punctuation changes cannot", () => {
  const contexts = new Map<number, ConversationContext>([[followup.id, { mode: "rewrite" }]]);
  const view = questions(rows(), new Map([[2, "Rewrite the notice ‘We open at 8’ formally."]]), contexts);
  assert.ok(pickBatch(noPicks(), view).ids.has(2));
  assert.ok(prepareConversationPack(rows(), selectionFor(view, new Set([2]))).ok);
  for (const text of [followup.prompt + "!!", "再正式些", followup.prompt.toUpperCase()])
    assert.equal(prepare(followup, { mode: "rewrite" }, text).ok, false);
});

test("5.15.4 deferring blocks even an otherwise valid question and removes it from automatic picks", () => {
  const context: ConversationContext = { mode: "defer" };
  const view = questions(rows(), new Map(), new Map([[first.id, context]]));
  assert.deepEqual(findQuestions(view, new Set(), "deferred", 0, false).map(q => q.id), [first.id]);
  assert.equal(pickBatch(noPicks(), view).ids.has(first.id), false);
  assert.deepEqual(prepare(first, context), { ok: false, problem: "deferred", id: first.id });
});

test("5.15.5 counts separate unresolved questions from set-aside questions and preserve original dependency", () => {
  const data = rows(JSON.stringify(chat("Task", "Next", "Next again", "One more")));
  const contexts = new Map<number, ConversationContext>([[2, shared], [3, { mode: "defer" }]]);
  const counts = conversationCounts(questions(data, new Map(), contexts), new Set([2, 4]), 0, 0);
  assert.deepEqual([counts.dependent, counts.deferred, counts.pending, counts.selectedIncomplete], [3, 1, 1, 1]);
  assert.ok(Object.values(counts).every(Number.isSafeInteger));
});

test("5.16.1 handoff uses only the manual premise and selected prompt, with local execution retained", () => {
  const item = task(followup, shared);
  assert.equal(item.localOnly, true);
  assert.match(item.prompt, /post office opens at 8/);
  assert.doesNotMatch(JSON.stringify(item), /delivery update|Example reply|Tuesday|premise":/);
  assert.deepEqual(prepare(followup, { ...shared, premise: "demo@example.invalid" }), { ok: false, problem: "privacy", id: 2 });
});

test("5.16.2 both previews use exactly the final draft prompt and retain local-only flags in all five languages", () => {
  for (const locale of ["zh-CN", "en", "zh-TW", "ja", "ko"] as const) {
    const view = questions(rows(), new Map(), new Map([[2, shared]]), locale);
    const result = prepareConversationPack(rows(), selectionFor(view, new Set([2])), locale);
    assert.ok(result.ok);
    const draft = inspectDraft(JSON.stringify(result.pack), "json", blankFields, locale);
    const item = selectDraft(draft, new Set(), locale).cases[0];
    assert.equal(item.prompt, view[1].preview);
    assert.equal(item.localOnly, true);
    assert.deepEqual(readPersonalImport(JSON.stringify(item), "jsonl", locale).cases[0], item);
  }
});

test("5.16.3 combined limits include all localized headings, separators and citation instructions", () => {
  const overhead = task(followup, { ...shared, premise: "x" }).prompt.length - 1;
  const premise = "x".repeat(CONVERSATION_PROMPT_LIMIT - overhead);
  assert.equal(task(followup, { ...shared, premise }).prompt.length, CONVERSATION_PROMPT_LIMIT);
  assert.deepEqual(prepare(followup, { ...shared, premise: premise + "x" }), { ok: false, problem: "long", id: 2 });
  assert.deepEqual(prepare(followup, { ...shared, premise, ...cited }), { ok: false, problem: "long", id: 2 });
});

test("5.16.4 changing the premise detaches earlier regression evidence without renumbering", () => {
  const before = task(followup, shared), after = task(followup, { ...shared, premise: "We now open at 9." });
  assert.equal(before.caseId, after.caseId);
  assert.equal(sameRegressionMaterial(before, after), false);
  assert.ok(sameRegressionMaterial(before, task(followup, shared)));
});

test("5.16.5 withdrawing a premise or clearing its text restores pending status and drops the preview", () => {
  for (const context of [{ ...shared, premise: " \t" }, { ...shared, mode: "pending" as const }]) {
    const view = questions(rows(), new Map(), new Map([[2, context]]));
    assert.equal(view[1].issue, "needs-context");
    assert.equal(view[1].preview, undefined);
    assert.equal(prepare(followup, context).ok, false);
  }
});

test("5.17.1 turning off material does not silently keep an excerpt or its grading rule", () => {
  const item = task(first, { ...cited, material: undefined });
  assert.equal(item.prompt, first.prompt);
  assert.equal(item.jsonRule, undefined);
  assert.equal(item.contextProbe, undefined);
});

test("5.17.2 missing material is isolated across filters independently from missing context", () => {
  const empty: ConversationContext = { material: "read", excerpts: "   \r\n" };
  const view = questions(rows(), new Map(), new Map([[1, empty], [2, empty]]));
  assert.equal(findQuestions(view, new Set(), "missing", 0, false).length, 2);
  assert.equal(conversationCounts(view, new Set([1]), 0, 0).missingMaterial, 2);
  assert.equal(view[0].issue, "materials");
  assert.equal(view[1].issue, "needs-context");
});

test("5.17.3 small pasted excerpts are sufficient for manual review and duplicates are rejected", () => {
  const context: ConversationContext = { material: "read", excerpts: "One\r\n\r\n Two " };
  const item = task(first, context);
  assert.match(item.prompt, /\[1\] One\n\[2\] Two/);
  assert.equal(item.jsonRule, undefined);
  for (const excerpts of ["e\u0301\né", "1\n2\n3\n4\n5\n6\n7\n8\n9"])
    assert.deepEqual(prepare(first, { ...context, excerpts }), { ok: false, problem: "segments", id: 1 });
});

test("5.17.4 source numbers never derive from a file name, conversation title or file path", async () => {
  const raw = JSON.stringify({ title: "private.pdf", path: "/private/path", ...chat("When do we open?") });
  const loaded = await readConversationFile(new File([raw], "confidential.json"));
  assert.ok(loaded.ok);
  const item = task(loaded.rows[0], cited);
  assert.equal(item.caseId, "chat-1-1");
  assert.doesNotMatch(JSON.stringify(item), /private|confidential|\.pdf|\/path/);
});

test("5.17.5 shareable counts contain no prompt, file names, paths, scoring keys or excerpts", () => {
  const context = { ...shared, ...cited, premise: "/Users/name/confidential.pdf" };
  const view = questions(rows(), new Map(), new Map([[2, context]]));
  assert.equal(view[1].privateHint, true);
  const counts = conversationCounts(view, new Set([2]), 0, 0);
  assert.doesNotMatch(JSON.stringify(counts), /confidential|Users|opens|answer|quote|formal|chat-/);
  assert.ok(Object.values(counts).every(Number.isSafeInteger));
});

test("5.18.1 exact citations use the real JSON scorer and the selected line including its number", () => {
  const item = task(first, cited);
  assert.equal(item.contextProbe, "verbatim-v1");
  assert.ok(item.jsonRule);
  const grade = (quote: string, answer = "8") => evaluatePersonalJson(JSON.stringify({ answer, quote }), item.jsonRule!, "test").passed;
  assert.ok(grade("[2] Post office opens at 8."));
  assert.equal(grade("[1] Post office opens at 8."), false);
  assert.equal(grade("[2] Post office opens at 8.", "10"), false);
  assert.equal(grade("Post office opens at 8."), false);
  assert.deepEqual(prepare(first, { ...cited, answer: "10" }), { ok: false, problem: "answer", id: 1 });
});

test("5.18.2 invalid or stale citation numbers do not reach grading", () => {
  for (const citation of ["0", "3", "-1", "1e0", "02", "1.0", "", " 2", "2\n"])
    assert.deepEqual(prepare(first, { ...cited, citation }), { ok: false, problem: "reference", id: 1 });
  assert.equal(prepare(first, { ...cited, excerpts: "Only one." }).ok, false);
});

test("5.18.3 negative controls use the same instructions and require both values to be null", () => {
  const item = task(first, { ...cited, material: "absent" });
  assert.equal(item.prompt, task(first, cited).prompt);
  assert.equal(sameRegressionMaterial(item, task(first, cited)), false);
  assert.ok(item.jsonRule);
  assert.ok(evaluatePersonalJson('{"answer":null,"quote":null}', item.jsonRule, "test").passed);
  for (const invalid of ['{"answer":"8","quote":null}', '{"answer":null}', '{}'])
    assert.equal(evaluatePersonalJson(invalid, item.jsonRule, "test").passed, false);
});

test("5.18.4 unavailable or damaged material cannot become a failed model answer", () => {
  for (const material of ["support", "absent", "read"] as const) {
    assert.deepEqual(prepare(first, { material }), { ok: false, problem: "materials", id: 1 });
    assert.deepEqual(composeQuestion(first, first.prompt, { ...cited, material, excerpts: "invalid \uFFFD\nPost office opens at 8." }), { ok: false, problem: "encoding" });
  }
});

test("5.18.5 source isolation is transitive across chat and excerpt links and survives the real split", () => {
  const data = rows(JSON.stringify([chat("A", "B"), chat("C"), chat("D"), chat("E")]));
  const contexts = new Map<number, ConversationContext>([
    [2, { ...shared, material: "read", excerpts: "first text" }],
    [3, { material: "read", excerpts: "first  text\nsecond text" }],
    [4, { material: "read", excerpts: "second text" }],
    [5, { material: "read", excerpts: "different" }],
  ]);
  const view = questions(data, new Map(), contexts);
  const selection = selectionFor(view, new Set(view.map(q => q.id)));
  const result = prepareConversationPack(data, selection.reverse());
  assert.ok(result.ok);
  assert.deepEqual(result.pack.cases.map(c => c.sourceGroupId), ["chat-4", "chat-1", "chat-1", "chat-1", "chat-1"]);
  const plan = rebuildUpgradePlan({ input: {
    pack: result.pack, baselineId: "a", candidateId: "b", seed: "fixed", rounds: 1,
    mode: "stratified", holdoutPercent: 50, subset: "all", budget: { kind: "calls", calls: 10 },
  } });
  assert.equal(plan.selected.length, 5);
  assert.equal(new Set(plan.selected.filter(c => c.sourceGroupId === "chat-1").map(c => c.partition)).size, 1);
  assert.equal(new Set(plan.selected.map(c => c.partition)).size, 2);
});
