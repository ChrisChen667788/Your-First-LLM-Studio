import test from "node:test";
import assert from "node:assert/strict";
import { readSources, overlap, isPreference } from "@/features/agent/adoption-sources";
const lines = (...v: unknown[]) => v.map((x) => JSON.stringify(x)).join("\n");
test("02/06 · a named reply is not a user question, unlabeled text remains a manual excerpt", async () => {
  const report = await readSources(
    "**User:** hidden\n## Assistant\nanswer\n\n## 助手\n答复\n## ユーザー\nhidden\n## 어시스턴트\n최종",
  );
  assert.deepEqual(
    report.rows.map((r) => [r.turn, r.text]),
    [
      [1, "answer"],
      [2, "答复"],
      [3, "최종"],
    ],
  );
  assert.equal(report.kind, "lm");
  assert.equal((await readSources("只选择本段")).kind, "manual");
  assert.deepEqual((await readSources("User: hidden")).rows, []);
  assert.doesNotMatch(JSON.stringify(report.rows), /hidden/);
});
test("06 · an LM Studio export header is not a turn or evidence of who responded", async () => {
  const raw =
    "# Example\nModel: wrong-model\nCreated: yesterday\nExported from: LM Studio\n---\n## User\nprivate\n## Assistant\nonly reply\n---\n## User\nprivate";
  const report = await readSources(raw);
  assert.deepEqual(
    report.rows.map((r) => [r.text, r.turn]),
    [["only reply", 1]],
  );
  assert.deepEqual((await readSources("Model: wrong-model\nExported from: test")).rows, []);
  assert.deepEqual((await readSources("---\nAssistant: private\n---\nUser: private")).rows, []);
});
test("07/46 · a role inside excluded material cannot leak, even on an unterminated boundary", async () => {
  const report = await readSources(
    "System: private\nUser: private\n<attachment>\nAssistant: private\n</attachment>\nAssistant: before<think>private</think><context>İprivate</context>after\n附件：private\nAssistant: private",
  );
  assert.doesNotMatch(JSON.stringify(report), /private/);
  assert.equal(report.rows.length, 1);
  assert.equal(report.rows[0].text, "before\n\nafter");
  assert.equal(report.thoughts, 1);
  assert.ok(report.hidden >= 4);
  const cut = await readSources("Assistant: public\n<retrieval>private\nAssistant: private");
  assert.deepEqual(
    cut.rows.map((x) => x.text),
    ["public"],
  );
  const quote = await readSources("User: \n```\nAssistant: private\n```");
  assert.equal(quote.rows.length, 0);
});
test("08 · copied and forked replies do not merge and a repeated import retains identity", async () => {
  const a = await readSources("User: draft\nAssistant: Summary of reported costs");
  const b = await readSources(
    "User: draft\nAssistant: Summary of reported costs\nAssistant: Summary of revised costs",
  );
  assert.equal(overlap(b.rows[0], a.rows), "copy");
  assert.equal(overlap(b.rows[1], a.rows), "prefix");
  assert.equal(
    overlap((await readSources("User: draft\nAssistant: Summary of reported costs")).rows[0], a.rows),
    "conflict",
  );
});
test("09/46 · native Ollama separates tool and thought channels. Interrupted output stays unavailable", async () => {
  const a = {
    done: false,
    request_id: "request-1",
    message: { role: "assistant", thinking: "private", content: "first" },
  };
  const b = { done: true, request_id: "request-1", message: { role: "assistant", content: " second" } };
  const report = await readSources(lines(a, b));
  assert.equal(report.rows[0].text, "first second");
  assert.ok(report.rows[0].complete);
  assert.equal(report.thoughts, 1);
  assert.doesNotMatch(JSON.stringify(report), /request-1|private/);
  const partial = await readSources(lines(a));
  assert.equal(partial.rows[0].complete, false);
  assert.equal(partial.rows[0].event, report.rows[0].event);
  const tool = await readSources(lines(a, { ...b, message: { tool_calls: [{ name: "private" }] } }));
  assert.equal(tool.tools, 1);
  assert.equal(tool.rows[0].complete, false);
  await assert.rejects(readSources(lines(a, { ...b, request_id: "other" })));
});
test("10 · only an explicit edit marker relates an edit to the prior reply", async () => {
  const r = await readSources("Assistant: draft\nEdited by user: edited\nAssistant: second");
  assert.deepEqual(
    r.rows.map((x) => [x.turn, x.text, x.edit]),
    [
      [1, "draft", false],
      [1, "edited", true],
      [2, "second", false],
    ],
  );
  const only = await readSources("Assistant:\n用户修改：改写");
  assert.deepEqual(
    only.rows.map((x) => [x.text, x.edit]),
    [["改写", true]],
  );
});
const req = {
  method: "POST",
  url: "/v1/chat/completions",
  batch_id: "B",
  custom_id: "a",
  body: { model: "M", n: 2, messages: [{ role: "user", content: "private" }] },
};
const choice = (index: number, finish_reason = "stop") => ({
  index,
  finish_reason,
  message: { role: "assistant", content: "answer" + index },
});
const out = (choices = [choice(0), choice(1)]) => ({
  batch_id: "B",
  custom_id: "a",
  response: { status_code: 200, body: { model: "M", choices } },
});
test("26 · vLLM rejects wrong batch, mismatched request, render, vectors, scoring and missing request", async () => {
  for (const item of [
    lines(req, { ...out(), batch_id: "C" }),
    lines(req, { ...out(), custom_id: "z" }),
    lines(out()),
    lines({ ...req, batch_id: undefined }, out()),
    ...["/v1/embeddings", "/render", "/score"].map((url) => lines({ ...req, url }, out())),
  ]) {
    await assert.rejects(readSources(item));
  }
});
test("27 · independent choice positions but exactly one attempt per verified request", async () => {
  const batch = await readSources(lines(out(), req, req));
  assert.equal(batch.rows.length, 2);
  assert.equal(batch.hidden, 1);
  assert.equal(batch.rows[1].text, "answer1");
  assert.equal(batch.rows[0].complete, true);
  assert.equal(overlap(batch.rows[0], [batch.rows[1]]), "conflict");
  assert.doesNotMatch(JSON.stringify(batch), /private/);
  const short = await readSources(lines(req, out([choice(0), choice(1, "length")])));
  assert.equal(short.rows[1].complete, false);
  await assert.rejects(readSources(lines(req, out([choice(0), choice(0)]))));
});
test("28/29 · assertion failures may have usable text. Never substitute errors, reasoning or scores", async () => {
  const base = {
    testIdx: 1,
    promptIdx: 2,
    provider: { id: "engine" },
    response: { output: "real" },
    success: true,
  };
  const rows = [
    base,
    { ...base, testIdx: 2, success: false, failureReason: 1, error: "private" },
    { ...base, testIdx: 3, response: { error: "private", output: "private" } },
    { ...base, testIdx: 4, gradingResult: { reason: "private" }, response: {} },
  ];
  const report = await readSources(lines({ results: { version: 3, results: rows } }));
  assert.deepEqual(
    report.rows.map((r) => [r.text, r.complete, r.grade]),
    [
      ["real", true, "pass"],
      ["real", true, "fail"],
      ["", false, undefined],
      ["", false, "pass"],
    ],
  );
  assert.match(report.rows[0].label!, /engine · 1 \/ 2/);
  assert.doesNotMatch(JSON.stringify(report), /private/);
  assert.equal((await readSources(lines(...rows))).rows.length, 4);
  const csv = await readSources(
    'testIdx,promptIdx,provider,response.output,success\n1,2,engine,"answer, final",true',
  );
  assert.equal(csv.rows[0].text, "answer, final");
});
test("41 · preferences are format labels only, malformed material cannot be guessed into existence", async () => {
  for (const format of ["lm", "vllm", "promptfoo", "ollama"]) assert.ok(isPreference(format));
  for (const other of ["manual", "/tmp/chat", "lm.json", { format: "ollama" }, ["lm"], null])
    assert.equal(isPreference(other), false);
  for (const raw of [
    '{"done":true,"done":false}',
    '{"done":true},"other":true',
    "{}",
    "x\0y",
    " ".repeat(1048577),
  ])
    await assert.rejects(readSources(raw));
});

test("indented attachment headers and inline role metadata hide embedded transcript turns", async () => {
  for (const header of [
    "  Attachment: private",
    "\t### **附件**：private",
    "  <!-- private -->",
    "  ![private](link)",
    "> **Documents:** private",
    "- Sources: private",
    "User: Attachments: private",
  ]) {
    const report = await readSources("Assistant: visible\n" + header + "\nAssistant: private");
    assert.deepEqual(
      report.rows.map((r) => r.text),
      ["visible"],
      header,
    );
    assert.ok(report.hidden > 0);
  }
});
