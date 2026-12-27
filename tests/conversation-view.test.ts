import assert from "node:assert/strict";
import test from "node:test";
import {
  conversationExample,
  parseConversationInput,
  prepareConversationPack,
  readConversationFile,
  CONVERSATION_SELECTION_LIMIT,
} from "@/features/benchmark/conversation-input";
import {
  questions,
  findQuestions,
  noPicks,
  pickBatch,
  pickOne,
  undoBatch,
  conversationCounts,
  selectionFor,
} from "@/features/benchmark/conversation-view";
import { blankFields, inspectDraft, selectDraft } from "@/features/benchmark/task-review";

function source() {
  const value = parseConversationInput(conversationExample);
  assert.ok(value.ok);
  return value;
}

test("5.10 · local example and real File reads exclude assistant content; failed input is never shown", async () => {
  const loaded = source();
  assert.equal(loaded.rows.length, 5);
  assert.doesNotMatch(JSON.stringify(loaded), /Example reply/);
  assert.deepEqual(await readConversationFile(new File([conversationExample], "example.json")), loaded);
  const bad = await readConversationFile(new File(["private raw text"], "file.json"));
  assert.deepEqual(bad, { ok: false, problem: "syntax" });
  assert.equal(loaded.rows.length, 5);
});

test("5.11 · independent filters respect source, order and currently selected rows", () => {
  const rows = questions(source().rows, new Map());
  const chosen = pickOne(noPicks(), 3);
  assert.deepEqual(
    findQuestions(rows, chosen.ids, "dependent", 1, false).map((q) => q.id),
    [2],
  );
  assert.deepEqual(
    findQuestions(rows, chosen.ids, "risk", 0, false).map((q) => q.id),
    [5],
  );
  assert.deepEqual(
    findQuestions(rows, chosen.ids, "duplicate", 0, false).map((q) => q.duplicateOf),
    [3],
  );
  assert.deepEqual(
    findQuestions(rows, chosen.ids, "independent", 0, true).map((q) => q.id),
    [1, 3, 5],
  );
  assert.deepEqual(
    findQuestions(rows, chosen.ids, "selected", 0, false).map((q) => q.id),
    [3],
  );
});

test("5.12 · edited risk and duplicate flags are recalculated, undo restores the original", () => {
  const data = source();
  const rows = questions(
    data.rows,
    new Map([
      [5, "Make a concise delivery update."],
      [4, "A new standalone question"],
    ]),
  );
  assert.equal(rows[4].privateHint, false);
  assert.equal(rows[3].duplicateOf, null);
  assert.equal(rows[4].edited, true);
  assert.equal(questions(data.rows, new Map())[4].privateHint, true);
  assert.equal(data.rows[3].duplicateOf, 3);
  const result = prepareConversationPack(data.rows, selectionFor(rows, new Set([5])));
  assert.ok(result.ok);
  assert.equal(result.pack.cases[0].prompt, "Make a concise delivery update.");
  assert.doesNotMatch(JSON.stringify(result), /demo@example/);
});

test("5.13 · bulk picks omit risky, dependent and duplicate prompts, including manually picked copies outside filter", () => {
  const rows = questions(source().rows, new Map());
  assert.equal(noPicks().ids.size, 0);
  const manual = pickOne(noPicks(), 2);
  const all = pickBatch(manual, rows);
  assert.deepEqual([...all.ids], [2, 1, 3]);
  assert.deepEqual([...undoBatch(all).ids], [2]);
  const manualCopy = pickOne(noPicks(), 4);
  const subset = pickBatch(
    manualCopy,
    rows.filter((row) => row.id === 3),
    rows,
  );
  assert.deepEqual([...subset.ids], [4]);
  const repicked = pickOne(pickOne(all, 1), 1);
  assert.deepEqual([...undoBatch(repicked).ids], [2, 1]);
  const many = Array.from({ length: CONVERSATION_SELECTION_LIMIT + 10 }, (_, i) => ({
    ...rows[0],
    id: i + 1,
    prompt: "prompt " + i,
  }));
  assert.equal(pickBatch(noPicks(), many).ids.size, CONVERSATION_SELECTION_LIMIT);
});

test("5.14 · existing draft validation preserves original conversation grouping in every locale", () => {
  const data = source();
  const rows = questions(data.rows, new Map([[2, "Rephrase this shipping update in formal English."]]));
  const picked = new Set([1, 2, 3]);
  for (const locale of ["zh-CN", "en", "zh-TW", "ja", "ko"] as const) {
    const prepared = prepareConversationPack(data.rows, selectionFor(rows, picked), locale);
    assert.ok(prepared.ok);
    const draft = inspectDraft(JSON.stringify(prepared.pack), "json", blankFields, locale);
    const nested = selectDraft(draft, new Set(), locale);
    assert.deepEqual(
      nested.cases.map((c) => c.sourceGroupId),
      ["chat-1", "chat-1", "chat-2"],
    );
    assert.ok(nested.cases.every((c) => !c.jsonRule && !c.choiceRule));
    assert.doesNotMatch(JSON.stringify(nested), /Example reply|demo@example/);
  }
  const protectedRow = prepareConversationPack(data.rows, selectionFor(rows, new Set([5])));
  assert.equal(protectedRow.ok, false);
  const summary = conversationCounts(rows, picked, data.issues.length, data.ignored);
  assert.equal(summary.selectedSources, 2);
  assert.equal(summary.selectedDependent, 1);
  assert.ok(Object.values(summary).every((v) => Number.isSafeInteger(v) && v >= 0));
  assert.doesNotMatch(JSON.stringify(summary), /chat-1|delivery|demo@example|Example reply/);
});
