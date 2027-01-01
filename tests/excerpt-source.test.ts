import test from "node:test";
import assert from "node:assert/strict";
import { readExport } from "@/features/agent/excerpt-source";

const inspect = (obj: unknown) => readExport(JSON.stringify(obj)).turns;
const lines = (...rows: unknown[]) => rows.map((r) => JSON.stringify(r)).join("\n");
const labels = (raw: string) => readExport(raw).turns.map((t) => [t.task, t.attempt, t.status, t.text]);
const user = { role: "user", content: "private question" };

test("06–09 · local tasks, attempts and conflicting title stay separate with no implicit adoption", () => {
  const chat = {
    model: "last-model",
    messages: [
      user,
      { role: "assistant", error: "private", content: "private" },
      { role: "assistant", id: "a", model: "A", status: "edited", content: "0012 待核", evidence: "M5" },
      {
        role: "assistant",
        id: "b",
        model: "B",
        status: "adopted",
        content: "0012 已确认",
        sourceVersion: "M5",
      },
      { role: "assistant", late: true, content: "迟到" },
      user,
      { role: "assistant", content: "未选" },
    ],
  };
  assert.deepEqual(labels(JSON.stringify(chat)), [
    ["1", "1", "failed", ""],
    ["1", "2", "edited", "0012 待核"],
    ["1", "3", "adopted", "0012 已确认"],
    ["1", "4", "late", "迟到"],
    ["2", "1", "normal", "未选"],
  ]);
  const turns = inspect(chat);
  assert.equal(turns[1].titleModel, "last-model");
  assert.equal(turns[1].model, "A");
  assert.equal(turns[2].evidence, "M5");
  assert.equal(turns[3].model, undefined);
  assert.ok(turns[1].identity && turns[1].identity === inspect(chat)[1].identity);
  assert.notEqual(turns[1].identity, turns[2].identity);
  assert.equal(turns[4].identity, undefined);
  assert.doesNotMatch(JSON.stringify(turns), /private/);
});

test("06,11,14 · LM Studio versions, final step only and hidden blocks", () => {
  const version = (text: string) => ({
    role: "assistant",
    type: "multiStep",
    steps: [
      { type: "contentBlock", content: "private intermediate" },
      { type: "toolCall", output: "private" },
      {
        type: "contentBlock",
        genInfo: { indexedModelIdentifier: "local" },
        content: [
          { type: "reasoning", text: "private" },
          { type: "text", file: "private", text: "private" },
          { type: "text", text: "<analysis>private</analysis>" + text },
        ],
      },
    ],
  });
  const turns = inspect({
    messages: [
      { versions: [user] },
      { currentlySelected: 1, versions: [version("one"), version("two")] },
      { role: "tool", content: "private" },
      { role: "assistant", content: "", reasoning_content: "private" },
      { role: "assistant", content: null },
      { role: "assistant", content: "part", finish_reason: "length" },
    ],
  });
  assert.deepEqual(
    turns.map((t) => t.text),
    ["one", "two", "", "", "part"],
  );
  assert.equal(turns[0].model, "local");
  assert.deepEqual(
    turns.map((t) => t.reasoningOnly),
    [false, false, true, false, false],
  );
  assert.equal(turns[4].truncated, true);
  assert.doesNotMatch(JSON.stringify(turns), /private/);
});

test("06,07 · parent links take precedence over physical order and a missing parent blocks import", () => {
  const graph = {
    messages: [
      { ...user, id: "u", parentId: null },
      { ...user, id: "v", parentId: null },
      { role: "assistant", content: "one", id: "a", parentId: "u" },
      { role: "assistant", content: "two", id: "b", parentId: "v" },
      { role: "assistant", content: "retry", id: "c", parentId: "u" },
    ],
  };
  assert.deepEqual(labels(JSON.stringify(graph)), [
    ["1", "1", "normal", "one"],
    ["2", "1", "normal", "two"],
    ["1", "2", "normal", "retry"],
  ]);
  graph.messages[4].parentId = "missing";
  assert.throws(() => inspect(graph), /^Error: input$/);
});

test("08,11 · Markdown decontamination before speaker detection, localised speakers and explicit edit", () => {
  const raw =
    "# Title\nModel: not-author\nExported from: LM Studio\n---\n## User\nprivate\n<attachment>\nAssistant: private\n</attachment>\n## Assistant (local)\nfirst\nEdited by user: second\n## 用户\nprivate\n助手：第三\n## ユーザー\nprivate\n## 어시스턴트\n第四\nThe following content was found in the files provided by the user:\nAssistant: private";
  assert.deepEqual(labels(raw), [
    ["1", "1", "normal", "first"],
    ["1", "2", "edited", "second"],
    ["2", "1", "normal", "第三"],
    ["3", "1", "normal", "第四"],
  ]);
  const { turns } = readExport(raw);
  assert.equal(turns[0].model, "local");
  assert.equal(turns[0].titleModel, "not-author");
  assert.equal(turns[2].model, undefined);
  assert.equal(turns.at(-1)?.truncated, true);
  assert.doesNotMatch(JSON.stringify(turns), /private/);
  assert.throws(() => readExport("User: private\n~~~\nAssistant: private\n~~~"));
  assert.throws(() => readExport("User: private"));
});

test("06/11 · Studio exports exclude titles, prompts, retrieval results and tool runs", () => {
  const data = {
    turns: [
      {
        id: "a",
        prompt: "private",
        response: "answer",
        resolvedModel: "local",
        completion: "complete",
        retrieval: { text: "private" },
        tools: [{ output: "private" }],
      },
    ],
  };
  const markdown =
    "### private\n\n- Target: t\n- Provider: p\n- Model: local\n\n#### Prompt\n\nprivate\n\n#### Response\n\nanswer\n\n#### Tool Runs\n\nprivate";
  for (const raw of [JSON.stringify(data), markdown]) {
    const { turns } = readExport(raw);
    assert.equal(turns.length, 1);
    assert.equal(turns[0].model, "local");
    assert.equal(turns[0].text, "answer");
    assert.doesNotMatch(JSON.stringify(turns), /private/);
  }
});

test("21,24 · Promptfoo assertion failures preserve only response.output, execution errors remain empty", () => {
  const row = {
    provider: { id: "not-a-model" },
    testIdx: 0,
    promptIdx: 1,
    id: "r",
    prompt: "private",
    error: "private verdict",
    response: { output: "valid", model: "A" },
    success: false,
    failureReason: 1,
  };
  const turns = inspect({
    evalId: "run",
    results: {
      version: 3,
      results: [
        row,
        { ...row, promptIdx: 2, id: "s", failureReason: 2, response: { output: "private" } },
        { ...row, testIdx: 1, id: "other", response: { output: "private", finish_reason: "length" } },
      ],
    },
  });
  assert.deepEqual(
    turns.map((t) => [t.kind, t.task, t.attempt, t.text]),
    [
      ["result", "0", "1", "valid"],
      ["result", "0", "2", ""],
      ["result", "1", "1", ""],
    ],
  );
  assert.equal(turns[1].status, "failed");
  assert.equal(turns[2].truncated, true);
  assert.doesNotMatch(JSON.stringify(turns), /private|not-a-model/);
  assert.deepEqual(labels('testIdx,promptIdx,provider,response.output,success\n1,2,engine,"okay",true'), [
    ["1", "2", "normal", "okay"],
  ]);
  assert.throws(() => inspect({ results: { version: 4, results: [row] } }));
});

test("23 · chat completions do not concatenate saved and streamed copies or count conflicts twice", () => {
  const head = { id: "completion-A", model: "m" };
  const frame = {
    ...head,
    choices: [
      {
        index: 0,
        delta: { role: "assistant", content: "0012", reasoning_content: "private" },
        finish_reason: "stop",
      },
    ],
  };
  const finished = (content: string) => ({
    ...head,
    choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content } }],
  });
  const same = readExport(lines(frame, finished("0012"))).turns;
  assert.equal(same.length, 1);
  assert.equal(same[0].text, "0012");
  assert.equal(same[0].truncated, false);
  const conflict = readExport(lines(frame, finished("0021"))).turns;
  assert.deepEqual(
    conflict.map((t) => t.text),
    ["0012", "0021"],
  );
  assert.ok(conflict[0].identity && conflict[0].identity === conflict[1].identity);
  assert.doesNotMatch(JSON.stringify(conflict), /private/);
  assert.throws(() => readExport(lines(frame, { ...finished("0012"), id: "bad" })));
  assert.equal(inspect(frame)[0].truncated, true);
  assert.equal(readExport("data: " + JSON.stringify(frame) + "\n\ndata: [DONE]").turns[0].truncated, false);
});

test("23 · LM Studio saved final and repeated Ollama tokens follow their own protocol", () => {
  const start = { request_id: "same", model_instance_id: "local", type: "chat.start" };
  const frames = [
    start,
    { type: "message.start" },
    { type: "message.delta", content: "first" },
    { type: "message.end" },
  ];
  const end = (content: string) => ({
    type: "chat.end",
    result: { model_instance_id: "local", request_id: "same", output: [{ type: "message", content }] },
  });
  assert.deepEqual(
    inspect([...frames, end("first")]).map((t) => t.text),
    ["first"],
  );
  assert.deepEqual(
    inspect([...frames, end("other")]).map((t) => t.text),
    ["first", "other"],
  );
  const part = {
    request_id: "x",
    done: false,
    message: { role: "assistant", content: "0", thinking: "private" },
  };
  const turns = readExport(lines(part, { ...part, done: true })).turns;
  assert.deepEqual(
    turns.map((t) => t.text),
    ["00"],
  );
  assert.doesNotMatch(JSON.stringify(turns), /private/);
  assert.throws(() => inspect([part, { ...part, request_id: "y", done: true }]));
});

test("14,22,46 · pasted business fragments stay one excerpt, no guessed warehouse, later materials explicit", () => {
  for (const raw of [
    "id: 0012",
    "0012 待核",
    "id,status\n0012,pending",
    "|id|status|\n|---|---|\n|0012|pending|",
    "id\tstatus\n0012\tpending",
    '[{"id":"0012"}]',
    '{"id":"0012"}',
  ]) {
    const parsed = readExport(raw);
    assert.equal(parsed.kind, "plain");
    assert.deepEqual(
      parsed.turns.map((t) => t.text),
      [raw],
    );
    assert.equal(parsed.turns[0].identity, undefined);
  }
  const task = inspect({
    messages: [
      user,
      { role: "assistant", evidence: "M5", content: "0012 待核" },
      user,
      { role: "assistant", evidence: "M6", content: "甲仓 0012 已确认\n乙仓 0012 待核" },
    ],
  });
  assert.deepEqual(
    task.map((t) => [t.task, t.evidence, t.text]),
    [
      ["1", "M5", "0012 待核"],
      ["2", "M6", "甲仓 0012 已确认\n乙仓 0012 待核"],
    ],
  );
});

test("invalid inputs fail closed without exposing text, invalid labels and oversized data", () => {
  const over = JSON.stringify({
    messages: Array.from({ length: 513 }, () => ({ role: "assistant", content: "a" })),
  });
  for (const raw of [
    "",
    over,
    "private\0",
    "private\uFFFD",
    "a\n".repeat(8193),
    "中".repeat(350000),
    '{"messages":[],"m\\u0065ssages":[{"role":"assistant","content":"private"}]}',
    '[{"id":"0012"}],"other":"private"',
    '["private"]',
    '{"rows":[{"metadata":"private"}]}',
    '{"prompt":"private"}',
    "prompt,output\nprivate,private",
    '{"messages":[{"role":"user","content":"private"}]}',
  ]) {
    assert.throws(() => readExport(raw), /^Error: input$/);
  }
  const [reply] = inspect([
    { role: "assistant", id: "/private/local", model: "sk-private", content: "okay" },
  ]);
  assert.equal(reply.identity, undefined);
  assert.equal(reply.model, undefined);
});

test("11/14 · textarea offsets match CRLF files, and thought-only belongs to its own turn", () => {
  const raw = "id,status\r\n0012,pending\r0013,ok";
  for (const t of [readExport(raw).turns[0], inspect([{ role: "assistant", content: raw }])[0]]) {
    assert.equal(t.text, "id,status\n0012,pending\n0013,ok");
    assert.equal(t.text.slice(10, 14), "0012");
  }
  const t = readExport(
    "Assistant: <think>private\nAssistant: private</think>\r\nUser: private\r\nAssistant:",
  ).turns;
  assert.deepEqual(
    t.map((r) => [r.reasoningOnly, r.text]),
    [
      [true, ""],
      [false, ""],
    ],
  );
  assert.throws(() => readExport("Assistant: " + "<think ".repeat(50000)));
});

test("11,23 · channel and association conflicts cannot be salvaged by selecting a final copy", () => {
  const privateTurn = { role: "assistant", channel: "analysis", content: "private" };
  const t = inspect([
    user,
    privateTurn,
    {
      role: "assistant",
      content: [
        { type: "text", channel: "analysis", text: "private" },
        { type: "text", text: "valid" },
      ],
    },
  ]);
  assert.deepEqual(
    t.map((r) => r.text),
    ["", "valid"],
  );
  assert.equal(t[0].reasoningOnly, true);
  const start = { request_id: "same", model_instance_id: "local", type: "chat.start" };
  const frames = [
    start,
    { type: "message.start" },
    { type: "message.delta", content: "first" },
    { type: "message.end" },
  ];
  const end = {
    type: "chat.end",
    request_id: "other",
    result: {
      model_instance_id: "local",
      request_id: "same",
      output: [{ type: "message", content: "private" }],
    },
  };
  assert.throws(() => inspect([...frames, end]));
  assert.throws(() => inspect({ model: "local", done: true, message: privateTurn }));
});

test("06 · headings inside Studio responses survive, while multi-session metadata stays out", () => {
  const session = (id: string) =>
    "## private\n\n- Session ID: " + id + "\n- Updated: private\n- Target: private\n- Pinned: no\n\n";
  const reply = (value: string) =>
    "### private\n\n- Target: t\n- Provider: p\n- Model: local\n\n#### Prompt\n\nprivate\n\n#### Response\n\n## Result\n### Summary\n" +
    value;
  const raw =
    "# Agent Sessions Export\n\nGenerated: private\nSession count: 2\n\n" +
    session("s1") +
    reply("first") +
    "\n\n" +
    session("s2") +
    reply("second");
  const report = readExport(raw);
  assert.deepEqual(
    report.turns.map((t) => t.text),
    ["## Result\n### Summary\nfirst", "## Result\n### Summary\nsecond"],
  );
  assert.doesNotMatch(JSON.stringify(report), /private/);
});
