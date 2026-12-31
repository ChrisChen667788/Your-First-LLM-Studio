import assert from "node:assert/strict";
import test from "node:test";
import {
  chatBytes,
  chatSummary,
  copyChatSummary,
  readChatParagraphs,
  selectChatParagraphs,
  chatEntry,
  chatSegment,
  chatStarts,
  readChatLog,
} from "@/features/benchmark/portable-conversation";
import { freezeScope, makeBudget } from "@/features/benchmark/portable-scope";
import { createPortablePlan } from "@/features/benchmark/portable-sheet";
import { prepareIntake } from "@/features/benchmark/portable-intake";
import { appendPortable, portableReport } from "@/features/benchmark/portable-review";

const user = { role: "user", content: "追问📦" };
const answer = { role: "assistant", content: '{"count":11}', model: "m1" };
const system = { role: "system", content: "System" };
const load = (messages: unknown[]) => readChatLog(JSON.stringify({ messages }));
const simple = (extra: Record<string, unknown>) => chatSegment(load([user, { ...answer, ...extra }]), 1, 2);

test("11 · only bounded messages, reject duplicate roles, unknown formats and large files", () => {
  assert.throws(() => readChatLog("# User\nprivate\n# Assistant\nanswer"), /unknown/);
  assert.throws(() => readChatLog('{"messages":[{"role":"user","r\\u006fle":"assistant"}]}'), /invalid/);
  assert.throws(() => readChatLog(" ".repeat(chatBytes + 1)), /size/);
  assert.throws(() => load([...Array(513).fill(user), answer]), /size/);
  const log = readChatLog(
    JSON.stringify({
      conversations: [
        { from: "human", value: user.content },
        { from: "gpt", value: answer.content },
      ],
    }),
  );
  assert.equal(chatSegment(log, 1, 2).question.text, user.content);
  assert.equal(load([{ role: "other" }, user, answer]).unrecognized, 1);
});

test("12–13 · no future turns, no model inferred from the header, switches apply only within the excerpt", () => {
  const log = readChatLog(
    JSON.stringify({
      model: "title-model",
      messages: [
        system,
        user,
        answer,
        user,
        { ...answer, model: "m2" },
        user,
        { ...answer, model: undefined, content: "SecretLast" },
      ],
    }),
  );
  assert.equal(chatStarts(log, 0).length, 0);
  assert.throws(() => chatSegment(log, 4, 3), /branch/);
  const span = chatSegment(log, 1, 5);
  assert.deepEqual(span.models, ["m1", "m2"]);
  assert.deepEqual(chatSegment(log, 4, 5).models, ["m2"]);
  assert.doesNotMatch(JSON.stringify(span), /title-model|SecretLast/);
  assert.equal(chatSegment(log, 6, 7).answer.model, undefined);
});

test("14 · require a selected branch, including graph exports and explicit versions", () => {
  const log = readChatLog(
    JSON.stringify({
      chat: {
        history: {
          currentId: "b",
          messages: {
            a: { ...answer, id: "a", parentId: "u", childrenIds: [] },
            u: { ...user, id: "u", parentId: null, childrenIds: ["a", "b"] },
            b: { ...answer, id: "b", parentId: "u", childrenIds: [], model: "other", content: "Hidden" },
          },
        },
      },
    }),
  );
  assert.throws(() => chatSegment(log, 2, 0), /branch/);
  assert.equal(log.ends.length, 2);
  assert.deepEqual(
    chatStarts(log, 1).map((m) => m.number),
    [2],
  );
  assert.doesNotMatch(JSON.stringify(chatSegment(log, 2, 1)), /Hidden/);
  assert.equal(chatSegment(log, 2, 3).answer.text, "Hidden");
  assert.throws(
    () =>
      load([
        { ...user, id: "a", parentId: "b" },
        { ...answer, id: "b", parentId: "a" },
      ]),
    /branch/,
  );
  const variant = (text: string) => ({
    role: "assistant",
    type: "multiStep",
    steps: [{ type: "contentBlock", content: [{ type: "text", text }], genInfo: { indexedModelIdentifier: "local" } }],
  });
  const versions = load([
    { versions: [{ role: "user", type: "singleStep", content: [{ type: "text", text: user.content }] }] },
    { currentlySelected: 1, versions: [variant("old"), variant("new")] },
  ]);
  assert.deepEqual(
    versions.ends.map((m) => m.number),
    [2, 3],
  );
  assert.equal(chatSegment(versions, 1, 2).answer.text, "old");
  assert.equal(chatSegment(versions, 1, 2).answer.model, "local");
  const flat = load([user, answer, answer, user, answer]);
  assert.deepEqual(
    chatStarts(flat, 3).map((m) => m.number),
    [1],
  );
  assert.deepEqual(
    chatStarts(flat, 5).map((m) => m.number),
    [4],
  );
});

test("15 · keep attachments and references out of previews and entries", () => {
  for (const sample of [
    { ...user, attachments: [{ text: "PrivateFile" }] },
    { ...user, citations: [{ text: "PrivateFile" }] },
    {
      ...user,
      content: [
        { type: "text", text: "question" },
        { type: "file", text: "PrivateFile" },
      ],
    },
  ]) {
    const span = chatSegment(load([sample, answer]), 1, 2);
    assert.ok(span.sensitive);
    assert.equal(span.ready, false);
    assert.doesNotMatch(span.question.text ?? "", /PrivateFile/);
    assert.throws(() => chatEntry(span, 1));
  }
});

test("16–17 · separate system, question, role and position changes with identical strings", () => {
  const compare = (messages: unknown[]) =>
    chatSegment(load([system, user, { ...answer, request: { messages } }]), 1, 3);
  const changed = compare([{ ...system, content: "other" }, user]);
  assert.equal(changed.systemChanged, true);
  assert.equal(changed.questionChanged, false);
  assert.equal(changed.orderChanged, false);
  assert.equal(changed.ready, false);
  const moved = compare([user, system]);
  assert.equal(moved.orderChanged, true);
  assert.equal(moved.changed, true);
  assert.equal(moved.questionChanged, false);
  const role = compare([{ ...system, role: "developer" }, user]);
  assert.equal(role.orderChanged, true);
  assert.equal(role.systemChanged, true);
  const question = compare([system, { ...user, content: user.content + " " }]);
  assert.equal(question.questionChanged, true);
  assert.equal(question.systemChanged, false);
  assert.equal(compare([system, user]).changed, false);
  const separate = chatSegment(
    load([system, user, { ...answer, request: { system: system.content, messages: [user] } }]),
    1,
    3,
  );
  assert.equal(separate.changed, false);
  assert.equal(simple({}).changed, undefined);
  assert.equal(simple({ request: { messages: [] } }).ready, false);
});

test("18 · an absent list is not an explicit omission, IDs are unique", () => {
  const task = { ...user, document_ids: ["x", "x", "y"] };
  const check = (ids?: string[]) => chatSegment(load([task, { ...answer, request: { sent_document_ids: ids } }]), 1, 2);
  assert.equal(check().omitted, undefined);
  assert.equal(check([]).omitted, 2);
  assert.equal(check(["x"]).omitted, 1);
  assert.equal(check(["y", "x"]).omitted, 0);
});

test("19–20 · Unicode lengths, backend counts and independent clipping signals", () => {
  const clipped = simple({ request: { messages: [user], input_truncated: true }, usage: { prompt_tokens: 12 } });
  assert.deepEqual(clipped.original, { chars: 3, bytes: 10 });
  assert.deepEqual(clipped.actual, clipped.original);
  assert.equal(clipped.tokens, 12);
  assert.equal(clipped.inputCut, true);
  assert.equal(clipped.outputCut, false);
  assert.equal(clipped.ready, false);
  assert.equal(simple({ usage: { prompt_tokens: 1, input_tokens: 2 } }).tokens, undefined);
  assert.equal(simple({ prompt_eval_count: 0 }).tokens, 0);
  const truncated = simple({ done_reason: "length" });
  assert.equal(truncated.outputCut, true);
  assert.equal(truncated.inputCut, false);
  assert.equal(truncated.tokens, undefined);
  assert.equal(JSON.parse(chatEntry(truncated, 1).reply).truncated, true);
});

test("11–20 · a selected chat goes through the scope guard, is manual and cannot count as a fresh run", async () => {
  const plan = createPortablePlan(
    {
      scenario: "Conversation",
      tasks: [
        {
          source: "Demo",
          prompt: "Question",
          exact: true,
          critical: true,
          fields: [{ key: "count", type: "number", value: "11" }],
        },
      ],
      at: null,
      draft: null,
    },
    [1],
    "en",
    "testchat123",
  );
  const active = await freezeScope(plan, [], makeBudget(plan, [1], "B"), 2, []);
  const exact = { ...user, content: plan.tasks[0].prompt };
  function entry(extra: Record<string, unknown> = {}) {
    const span = chatSegment(load([exact, { ...answer, ...extra }]), 1, 2);
    return prepareIntake(plan, active, [], "B", [chatEntry(span, 1)]);
  }
  assert.deepEqual(entry({ batch: "other" }), { issue: "scope", line: 1 });
  assert.deepEqual(entry({ round: 27 }), { issue: "round", line: 1 });
  assert.deepEqual(entry({ side: "A" }), { issue: "outside", line: 1 });
  assert.equal("issue" in entry({ custom_id: "invalid" }), true);
  const receipt = entry({
    request: { messages: [exact] },
    studio: { runId: "run", responseId: "reply", cache: "miss", at: active.issued },
  });
  assert.ok("stage" in receipt);
  assert.deepEqual(receipt.manual, [1]);
  assert.equal(receipt.stage.replies[0].association, "manual");
  const added = appendPortable(plan, [], "B", receipt.stage);
  assert.equal(added.issue, undefined);
  const report = portableReport(plan, added.rows).summary;
  assert.equal(report.B.personal.passed, 1);
  assert.equal(report.history.backed, 0);
  assert.doesNotMatch(JSON.stringify(report), /Question|count|m1/);
  const length = entry({ finish_reason: "length" });
  assert.ok("stage" in length);
  assert.equal(length.stage.replies[0].state, "truncated");
});

test("21/23 · attachment and reference counts follow the selected branch and message span only", () => {
  const log = load([
    { ...system, attachments: [{ name: "my-private-file" }] },
    user,
    answer,
    { ...user, references: ["url"] },
    answer,
    { ...user, files: ["secret"] },
    answer,
  ]);
  const middle = chatSegment(log, 2, 3);
  assert.deepEqual([middle.attachments, middle.references, middle.ready], [0, 0, true]);
  const extended = chatSegment(log, 1, 5);
  assert.deepEqual([extended.attachments, extended.references, extended.ready], [1, 1, false]);
  assert.equal(chatSegment(log, 4, 5).attachments, 0);
  assert.throws(() => chatEntry(extended, 2));
  const unrecognized = simple({
    request: {
      messages: [
        { role: "other", content: "x" },
        { ...user, attachments: ["known"] },
      ],
    },
  });
  assert.equal(unrecognized.sensitive, true);
});
test("22 · ambiguous paragraphs require explicit, ordered, bounded selection and no discarded text enters scoring", () => {
  const parts = readChatParagraphs("Private export\n\nQuestion\n\nPrivate citation\n\nanswer\n\nNot in scope");
  for (const [q, a] of [
    [0, 4],
    [2, 1],
    [2, 2],
    [2, 7],
  ])
    assert.throws(() => selectChatParagraphs(parts, q, a));
  const log = selectChatParagraphs(parts, 2, 4);
  assert.doesNotMatch(JSON.stringify(log), /Private|Not in scope/);
  const row = chatEntry(chatSegment(log, 1, 2), 2);
  assert.equal(row.prompt, "Question");
  assert.equal(row.manual, true);
  assert.equal(JSON.parse(row.reply).output, "answer");
  assert.throws(() => readChatParagraphs('{"foo":"x"}\n\nFoo'));
  assert.throws(() => readChatParagraphs("x\n\n".repeat(513)));
});
test("24/25 · copy exactly the counts preview, recover on denial and keep the selected answer intact", async () => {
  const segment = chatSegment(load([system, user, answer]), 1, 3);
  const entry = chatEntry(segment, 2);
  const summary = chatSummary(segment);
  assert.equal(JSON.parse(summary).messages, 3);
  assert.doesNotMatch(summary, /m1|追问|count|System/);
  let clipboard = "";
  assert.equal(
    await copyChatSummary(summary, {
      async writeText(text) {
        clipboard = text;
      },
    }),
    true,
  );
  assert.equal(clipboard, summary);
  assert.equal(
    await copyChatSummary(summary, {
      async writeText() {
        throw Error("denied");
      },
    }),
    false,
  );
  assert.equal(await copyChatSummary(summary, undefined), false);
  assert.deepEqual(chatEntry(segment, 2), entry);
  assert.equal(JSON.parse(chatSummary(segment, true)).referenceMessages, null);
});
