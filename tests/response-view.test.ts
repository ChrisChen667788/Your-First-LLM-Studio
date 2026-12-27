import { test } from "node:test";
import assert from "node:assert/strict";
import { compareReplies, readReply, responseExample } from "../features/benchmark/response-comparison";

const [thought, final] = responseExample.map(readReply);
test("reply examples distinguish delivery from usage or reasoning", () => {
  assert.equal(compareReplies(thought, final), "fixed");
  assert.equal(compareReplies(final, thought), "lost");
  assert.equal(compareReplies(final, final), "both");
  assert.equal(compareReplies(thought, thought), "neither");
  assert.ok(final?.ok && final.outputTokens === 15 && final.reasoningTokens === 10);
  assert.ok(thought?.ok && !thought.delivered && thought.reasoningTokens === null);
});
test("missing evidence never becomes a win", () => {
  assert.equal(compareReplies(null, readReply("   ")), "empty");
  assert.equal(compareReplies(final, null), "single");
  for (const text of ["{}", "bad", '{"message":{"content":"秘密"},"done":true}']) {
    const result = readReply(text);
    assert.equal(compareReplies(final, result), "unknown");
    assert.doesNotMatch(JSON.stringify(result), /秘密/);
  }
  assert.ok(final?.ok);
  assert.equal(compareReplies({ ...final, finish: "tool", delivered: false }, final), "tool");
});
test("a valid response cut at length is not counted complete", () => {
  const cut = readReply(responseExample[1].replace('"stop"', '"length"'));
  assert.ok(cut?.ok && cut.hasText && !cut.delivered);
  assert.equal(compareReplies(cut, final), "fixed");
});
