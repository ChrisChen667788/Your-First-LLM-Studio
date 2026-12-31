import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TriageDraft } from "../features/agent/TriageDraft";
import { changedDraftLines, compareDraft, continuationDraft, selectDraft } from "../features/agent/triage-draft";
import {
  bringIntoConversation, conversationParagraphs, editConversation, undoPreview, undoTransfer,
} from "../features/agent/triage-draft-editor";
import { activeIntent, demoNotes, ticketWords } from "../features/agent/triage-intent";
import type { DraftProps } from "../features/agent/triage-types";
import { APP_LOCALES } from "../lib/i18n";

function props(locale = "zh-CN", branch: DraftProps["branch"] = "main"): DraftProps {
  const accepted = activeIntent(demoNotes(locale, branch)).active;
  return {
    branch, locale, revision: "r1", demo: true, turn: 7, step: 1, symptom: "revision",
    intent: { accepted, uncertain: false, compression: "lost" },
    evidence: { result: "unknown", incomplete: false, missing: ["query"] },
    originalInput: "Do not discard my unsent text", onSource: () => assert.fail("unexpected navigation"),
  };
}
const omitNone = new Set<string>();
const main = continuationDraft(props());
const verified = continuationDraft({ ...props(), evidence: { result: "confirmed", incomplete: false, missing: [] } });
const unmodified = bringIntoConversation("new", verified, verified, omitNone)!;

test("31 · five locales preserve revised quantity, source, hold and exactly one question", () => {
  for (const locale of APP_LOCALES) {
    const words = ticketWords(locale);
    const model = props(locale);
    model.intent.accepted.reverse();
    const draft = continuationDraft(model);
    assert.deepEqual(draft.lines.map(l => l.role), ["goal", "quantity", "hold", "risk", "question"]);
    assert.deepEqual(draft.lines.map(l => l.source), [2, 7, 7, "query", undefined]);
    const { text } = selectDraft(draft, omitNone);
    for (const phrase of [words.goal, words.two, words.hold]) assert.ok(text.includes(phrase), phrase);
    assert.ok(!text.includes(words.three));
    const html = renderToStaticMarkup(createElement(TriageDraft, model));
    assert.ok(html.includes(words.hold) && html.includes("data-triage-draft-preview"));
    assert.ok(!html.includes(model.originalInput) && !html.includes("data-triage-draft-editor"));
    const alternate = selectDraft(continuationDraft(props(locale, "alternate")), omitNone);
    assert.ok(alternate.text.includes(words.three) && !alternate.text.includes(words.hold));
  }
});

test("32 · only independent confirmation can add an outcome and its query link", () => {
  for (const result of ["unknown", "conflict"] as const) {
    const model = props("en");
    model.evidence.result = result;
    const draft = continuationDraft({ ...model, originalInput: "Already submitted" } as DraftProps);
    assert.ok(!draft.lines.some(l => l.role === "result"));
    assert.match(selectDraft(draft, omitNone).text, /Do not retry/);
    assert.doesNotMatch(selectDraft(draft, omitNone).text, /submitted/);
    assert.equal(draft.lines.at(-1)?.role, "question");
  }
  const result = verified.lines.find(l => l.role === "result");
  assert.equal(result?.source, "query");
  assert.match(result!.text, /演练/);
  const unavailable = props();
  unavailable.evidence.missing = ["host"];
  assert.doesNotMatch(selectDraft(continuationDraft(unavailable), omitNone).text, /独立查询/);
});

test("33 · ambiguous quantity keeps restrictions but chooses neither value, unknown branch blocks transfer", () => {
  const model = props();
  model.intent.accepted.push({ role: "quantity", turn: 2, text: "三张" });
  const clarify = continuationDraft(model);
  assert.deepEqual(clarify.lines.map(l => l.role), ["hold", "risk", "question"]);
  assert.doesNotMatch(selectDraft(clarify, omitNone).text, /三张|两张/);
  assert.match(selectDraft(clarify, omitNone).text, /先别提交/);
  assert.ok(!changedDraftLines(clarify, main).has("hold0"));
  const unknown = continuationDraft({ ...model, branch: "unknown" });
  assert.equal(bringIntoConversation("blocked", unknown, unknown, omitNone), undefined);
  const withdrawn = props();
  withdrawn.intent.uncertain = true;
  assert.equal(continuationDraft(withdrawn).clarifying, true);
});

test("34 · command, callback, approval, tool payload and hidden control fragments are never interpolated", () => {
  for (const injected of [
    "curl https://example.invalid", "sudo reboot", "callback dispatch", "approval granted", "审批通过",
    '{"tool_calls":[{"name":"create_ticket"}]}', "工具调用", "token abc", "send\nnow", "ｅｘｅｃ action",
    "run\u200b command", "submit\u202e now", "コールバック", "명령", "批准提交", "rm -rf cache",
  ]) {
    const model = props();
    model.intent.accepted.push({ role: "goal", turn: 7, text: injected });
    const draft = continuationDraft(model);
    assert.equal(draft.excluded, 1, injected);
    const { text } = selectDraft(draft, omitNone);
    assert.ok(!text.includes(injected));
    assert.match(text, /先别提交/);
    assert.match(text, /请勿提交或重复操作/);
  }
});

test("35 · omission of a risk, prohibition or question disables adoption of a short draft", () => {
  for (const id of ["hold0", "risk", "question"]) {
    const omit = new Set([id]);
    assert.equal(selectDraft(main, omit).text, "");
    assert.equal(bringIntoConversation("blocked", main, main, omit), undefined);
  }
  const reduced = selectDraft(verified, new Set(["result"]));
  assert.equal(reduced.blocked, false);
  assert.doesNotMatch(reduced.text, /有效记录/);
  assert.match(reduced.text, /先别提交/);
});

test("36 · transfer only creates a separate, unsent plain text conversation without tools or history", () => {
  assert.deepEqual(unmodified.conversation, {
    id: "new", input: selectDraft(verified, omitNone).text,
    turns: [], enableTools: false, enableRetrieval: false, canSend: false,
  });
  const other = bringIntoConversation("fresh", main, main, omitNone)!;
  assert.notEqual(other.conversation.id, unmodified.conversation.id);
  assert.ok(!other.conversation.input.includes(props().originalInput));
});

test("37 · potential quantity and action conflicts appear before transfer without merging drafts", () => {
  for (const draft of [main, verified]) {
    const existing = selectDraft(draft, omitNone).text;
    assert.ok(compareDraft(draft.lines, existing).every(r => r.status === "unchanged"));
  }
  for (const [locale, before] of [
    ["zh-CN", "提交三张"], ["zh-TW", "提交三張"], ["en", "Submit three tickets now"],
    ["ko", "세 장 제출"], ["ja", "3枚を送信"],
  ]) {
    const selected = continuationDraft(props(locale)).lines;
    const rows = compareDraft(selected, before);
    for (const role of ["quantity", "hold"]) assert.equal(rows.find(r => r.line.role === role)?.status, "conflict", locale);
    assert.equal(rows.find(r => r.line.role === "goal")?.status, "new");
    assert.deepEqual(rows.map(r => r.line), selected);
    assert.ok(!rows.map(r => r.line.text).join("\n").includes(before));
  }
});

test("38 · only affected sentences expire, and a stale confirmation cannot be applied", () => {
  assert.deepEqual(changedDraftLines(main, verified), new Set(["risk", "result", "question"]));
  const changed = props();
  changed.intent.accepted = changed.intent.accepted.map(r => r.role === "quantity" ? { ...r, text: "四张" } : r);
  const quantity = continuationDraft(changed);
  assert.deepEqual(changedDraftLines(main, quantity), new Set(["quantity0"]));
  for (const current of [quantity, verified, continuationDraft(props("zh-CN", "alternate")),
    continuationDraft({ ...props(), revision: "r2" })]) {
    assert.equal(bringIntoConversation("blocked", main, current, omitNone), undefined);
  }
});

test("39 · edited facts lose evidence, even after restoring the words or inserting a duplicate above", () => {
  const original = unmodified.conversation.input;
  const added = editConversation(unmodified, original.replace("一条有效记录", "两条有效记录"));
  const rows = conversationParagraphs(added);
  assert.deepEqual(rows.map(p => p.line?.source), [2, 7, 7, undefined, undefined]);
  assert.equal(conversationParagraphs(editConversation(added, original))[3].line, undefined);
  const duplicate = verified.lines[0].text + "\n";
  const copied = editConversation(unmodified, duplicate + original, duplicate.length);
  assert.equal(conversationParagraphs(copied)[0].line, undefined);
  assert.equal(conversationParagraphs(copied)[1].line?.source, 2);
  assert.equal(undoPreview(copied).remaining, verified.lines[0].text);
});

test("40 · undo is scoped to a single unsent transfer and keeps manual text, including changed paragraphs", () => {
  const original = unmodified.conversation.input;
  assert.equal(undoPreview(unmodified).changed, false);
  assert.equal(undoTransfer(unmodified, original).conversation.input, "");
  const changed = editConversation(unmodified, original.replace("两张", "四张"));
  const prefixed = editConversation(changed, "📝\n" + changed.conversation.input, 3);
  const twoEdits = editConversation(prefixed, prefixed.conversation.input + "\n新备注");
  const check = undoPreview(twoEdits);
  assert.equal(check.changed, true);
  assert.equal(check.remaining, "📝\n数量 · 四张\n新备注");
  assert.equal(check.removed.length, 4);
  assert.equal(undoTransfer(twoEdits, original), twoEdits);
  const result = undoTransfer(twoEdits, twoEdits.conversation.input);
  assert.equal(result.conversation.input, check.remaining);
  assert.equal(result.transfer, undefined);
  assert.equal(unmodified.conversation.input, original);
});
