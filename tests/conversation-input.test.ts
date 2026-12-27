import test from "node:test";
import assert from "node:assert/strict";
import {
  parseConversationInput,
  conversationExample,
  readConversationFile,
  conversationPrivacyHint,
  prepareConversationPack,
  CONVERSATION_MAX_BYTES,
  CONVERSATION_PROMPT_LIMIT,
  CONVERSATION_SELECTION_LIMIT,
  type ConversationProblem,
} from "../features/benchmark/conversation-input";
import { readPersonalImport } from "../features/benchmark/upgrade-import";
const json = (value: unknown) => JSON.stringify(value);
const msg = (content: unknown, role = "user") => ({ role, content });
const chat = (...messages: unknown[]) => ({ messages });
const file = (text: string, name = "private.json") => new File([text], name);
function valid(data: unknown, format: "json" | "jsonl" = "json") {
  const result = parseConversationInput(typeof data === "string" ? data : json(data), format);
  assert.ok(result.ok, json(result));
  return result;
}
function invalid(value: unknown, problem: ConversationProblem) {
  const result = parseConversationInput(typeof value === "string" ? value : json(value));
  assert.deepEqual(result, { ok: false, problem });
}
function openWebUI() {
  const item = (id: string, parentId: string | null, childrenIds: string[], role: string, content: string) => ({
    id,
    parentId,
    childrenIds,
    role,
    content,
    timestamp: 123,
  });
  return {
    meta: { tags: ["private"] },
    chat: {
      title: "private",
      history: {
        currentId: "child",
        messages: {
          side: item("side", "start", ["off-path"], "assistant", "private-branch"),
          "off-path": item("off-path", "side", [], "user", "off-path"),
          child: item("child", "reply", [], "user", "follow-up"),
          reply: item("reply", "start", ["child"], "assistant", "private-reply"),
          start: item("start", null, ["reply", "side"], "user", "first"),
        },
      },
    },
  };
}

test("5.5.1 Chat Completions and Ollama single messages object", () => {
  for (const extra of [
    { model: "private", stream: true },
    { options: { seed: 13 }, think: true },
  ]) {
    const result = valid({ ...chat(msg("hello")), ...extra });
    assert.equal(result.rows[0].kind, "messages");
    assert.equal(result.rows[0].prompt, "hello");
    assert.doesNotMatch(json(result), /\bprivate\b|options|seed/);
  }
  invalid({ choices: [{ message: msg("answer", "assistant") }] }, "unsupported");
});
test("5.5.2 multiple conversations preserve independent user turns", () => {
  const { rows } = valid([chat(msg("hi"), msg("next")), chat(msg("hello"))]);
  assert.deepEqual(
    rows.map((r) => [r.source, r.turn]),
    [
      [1, 1],
      [1, 2],
      [2, 1],
    ],
  );
  invalid([msg("not a conversation")], "unsupported");
});
test("5.5.3 JSONL keeps blank line positions and handles Windows line endings", async () => {
  const text = [json(chat(msg("a"))), "", json(chat(msg("b")))].join("\r\n");
  const result = await readConversationFile(file("\uFEFF" + text, "private.NDJSON"));
  assert.ok(result.ok);
  assert.deepEqual(
    result.rows.map((r) => r.source),
    [1, 3],
  );
  invalid(text, "syntax");
});
test("5.5.4 ShareGPT human turns only, ambiguous role mappings fail closed", () => {
  const { rows, ignored } = valid({
    conversations: [
      { from: "system", value: "private" },
      { from: "human", value: "task" },
      { from: "gpt", value: "private" },
    ],
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, "sharegpt");
  assert.equal(ignored, 2);
  invalid({ conversations: [{ from: "human", role: "assistant", value: "private" }] }, "ambiguous");
});
test("5.5.5 sequence numbers never reuse file names, metadata, remote IDs or scores", async () => {
  const fileResult = await readConversationFile(
    file(
      json([{ id: "remote-private", messages: [{ ...msg("hello"), score: 100, id: "my-id", answer: "hidden" }] }]),
    ),
  );
  assert.ok(fileResult.ok);
  assert.equal(fileResult.rows[0].id, 1);
  assert.doesNotMatch(json(fileResult), /\bprivate\b|my-id|hidden|score|answer/);
});
test("5.6.1 Open WebUI uses currentId even when object order differs", () => {
  const data = openWebUI();
  assert.deepEqual(
    valid([data]).rows.map((r) => r.prompt),
    ["first", "follow-up"],
  );
  data.chat.history.currentId = "off-path";
  assert.deepEqual(
    valid([data]).rows.map((r) => r.prompt),
    ["first", "off-path"],
  );
});
test("5.6.2 parent chain yields root-first order in legacy and wrapped exports", () => {
  const data = openWebUI();
  const left = valid([data]),
    right = valid([data.chat]);
  assert.deepEqual(left, right);
  assert.deepEqual(
    left.rows.map((r) => [r.kind, r.turn, r.dependent]),
    [
      ["openwebui", 1, false],
      ["openwebui", 2, true],
    ],
  );
  assert.equal(left.ignored, 1);
  assert.doesNotMatch(json(left), /off-path|\bprivate\b/);
});
test("5.6.3 missing parent, missing reverse edge and unknown current node invalidate the conversation", () => {
  const a = openWebUI();
  a.chat.history.messages.reply.parentId = "missing";
  invalid([a], "broken");
  const b = openWebUI();
  b.chat.history.messages.reply.childrenIds = [];
  invalid([b], "broken");
  const c = openWebUI();
  c.chat.history.currentId = "absent";
  invalid([c], "broken");
});
test("5.6.4 cycles in the active path or an orphaned component cannot yield partial tasks", () => {
  const a = openWebUI();
  a.chat.history.messages.start.parentId = "child";
  invalid([a], "cycle");
  const b = openWebUI();
  const m = b.chat.history.messages;
  m.start.childrenIds = ["reply"];
  m.side.parentId = "off-path";
  m["off-path"].childrenIds = ["side"];
  invalid([b], "cycle");
});
test("5.6.5 duplicated edges, incorrect IDs, multiple sources and a selected nonleaf are ambiguous", () => {
  const a = openWebUI();
  a.chat.history.messages.reply.childrenIds.push("off-path");
  invalid([a], "ambiguous");
  const b = openWebUI();
  b.chat.history.messages.side.id = "start";
  invalid([b], "ambiguous");
  invalid([{ ...openWebUI(), messages: [msg("sibling")] }], "ambiguous");
  const c = openWebUI();
  c.chat.history.currentId = "reply";
  invalid([c], "ambiguous");
});
test("5.7.1 system, developer, assistant and tool fields never enter tasks", () => {
  const { rows, ignored } = valid(
    chat(...["system", "developer", "assistant", "tool"].map((r) => msg("hidden", r)), msg("normal")),
  );
  assert.equal(ignored, 4);
  assert.equal(rows.length, 1);
  assert.doesNotMatch(json(rows), /hidden/);
  invalid(chat(msg("hidden", "assistant")), "empty");
});
test("5.7.2 preserve boundaries between plain text parts", () => {
  const { rows } = valid(
    chat(
      msg([
        { type: "text", text: "One" },
        { type: "text", text: "Two" },
      ]),
    ),
  );
  assert.equal(rows[0].prompt, "One\nTwo");
  invalid(chat(msg([])), "empty");
});
test("5.7.3 mixed media rejects the whole user turn, never a misleading text fragment", () => {
  const { rows, issues } = valid(
    chat(
      msg([
        { type: "text", text: "hidden" },
        { type: "image_url", image_url: "private" },
      ]),
      msg("keep"),
    ),
  );
  assert.deepEqual(issues, [{ problem: "media", source: 1 }]);
  assert.equal(rows[0].turn, 2);
  assert.equal(rows[0].dependent, true);
  for (const extra of [
    { images: ["private"] },
    { files: ["private"] },
    { attachments: [{}] },
    { image_url: "private" },
  ])
    invalid(chat({ ...msg("hidden"), ...extra }), "media");
});
test("5.7.4 whitespace and overlong prompts are excluded rather than truncated", () => {
  const max = "a".repeat(CONVERSATION_PROMPT_LIMIT);
  const { issues, rows } = valid(chat(msg("  "), msg(max + "b"), msg(max)));
  assert.equal(rows[0].prompt, max);
  assert.deepEqual(
    issues.map((i) => i.problem),
    ["empty", "long"],
  );
});
test("5.7.5 follow-up context is flagged without copying the previous answer", () => {
  const { rows } = valid(chat(msg("Explain this"), msg("private", "assistant"), msg("And again?")));
  assert.deepEqual(
    rows.map((r) => r.dependent),
    [false, true],
  );
  assert.equal(rows[1].prompt, "And again?");
});
test("5.8.1 byte and depth limits stop invalid files before extraction", async () => {
  invalid("界".repeat(Math.ceil(CONVERSATION_MAX_BYTES / 3)), "size");
  invalid("[".repeat(26) + "0" + "]".repeat(26), "depth");
  const huge = {
    size: CONVERSATION_MAX_BYTES + 1,
    arrayBuffer: () => {
      throw Error("must not read");
    },
  } as unknown as File;
  assert.deepEqual(await readConversationFile(huge), { ok: false, problem: "size" });
});
test("5.8.2 source and total message budgets apply across the entire file", () => {
  invalid(Array(257).fill(chat(msg("x"))), "limit");
  invalid(
    [chat(...Array(4000).fill(msg("ignored", "assistant"))), chat(...Array(97).fill(msg("too many")))],
    "limit",
  );
  assert.deepEqual(
    parseConversationInput(
      Array(257)
        .fill(json(chat(msg("x"))))
        .join("\n"),
      "jsonl",
    ),
    { ok: false, problem: "limit" },
  );
});
test("5.8.3 strict UTF-8, malformed Unicode and nested escaped duplicate keys", async () => {
  const bad = new File([new Uint8Array([0xc0, 0x80])], "private.json");
  assert.deepEqual(await readConversationFile(bad), { ok: false, problem: "encoding" });
  invalid(chat(msg("\ud800")), "encoding");
  invalid('{"messages":[{"role":"assistant","ro\\u006ce":"user","content":"private"}]}', "duplicate-key");
});
test("5.8.4 malformed JSONL records do not alter later source numbers or join conversations", () => {
  const line = json(chat(msg("ok")));
  const { rows, issues } = valid([line, "{", json({ messages: [], conversations: [] }), line].join("\n"), "jsonl");
  assert.deepEqual(
    rows.map((r) => r.source),
    [1, 4],
  );
  assert.deepEqual(issues, [
    { source: 2, problem: "syntax" },
    { source: 3, problem: "ambiguous" },
  ]);
});
test("5.8.5 errors contain only enumerated causes and local positions", () => {
  const result = valid([
    chat(msg("keep")),
    { mapping: { secret: "NEVER_ECHO" } },
    chat(msg("NEVER_ECHO", "unknown")),
  ]);
  assert.equal(result.issues.length, 2);
  assert.doesNotMatch(json(result), /NEVER_ECHO/);
  invalid("NEVER_ECHO", "syntax");
});
test("5.9.1 NFC duplicate prompts preserve sources and only conflict if both are selected", () => {
  const { rows } = valid([chat(msg("é")), chat(msg("e\u0301"))]);
  assert.deepEqual(
    rows.map((r) => [r.source, r.duplicateOf]),
    [
      [1, null],
      [2, 1],
    ],
  );
  assert.deepEqual(prepareConversationPack(rows, rows), { ok: false, problem: "duplicate", id: 2 });
  assert.ok(prepareConversationPack(rows, [rows[1]]).ok);
});
test("5.9.2 risk hints prompt local review, existing task privacy rules still apply", () => {
  const { rows } = valid(conversationExample);
  assert.equal(conversationPrivacyHint("See /Users/name/docs"), true);
  assert.equal(rows[4].privateHint, true);
  assert.deepEqual(prepareConversationPack(rows, [rows[4]]), { ok: false, problem: "privacy", id: 5 });
  assert.ok(prepareConversationPack(rows, [{ id: 5, prompt: "Write a test message." }]).ok);
});
test("5.9.3 no implicit selection, foreign IDs, duplicated IDs or excess selections", () => {
  const { rows } = valid(conversationExample);
  for (const selection of [
    [],
    [rows[0], rows[0]],
    [{ id: 99, prompt: "x" }],
    Array(CONVERSATION_SELECTION_LIMIT + 1).fill(rows[0]),
  ])
    assert.deepEqual(prepareConversationPack(rows, selection), { ok: false, problem: "selection" });
});
test("5.9.4 revalidate edited text, including privacy and collisions", () => {
  const { rows } = valid(conversationExample);
  for (const [text, problem] of [
    [" ", "empty"],
    ["x".repeat(8193), "long"],
    ["x@y.invalid", "privacy"],
    ["\u0000", "encoding"],
  ] as const)
    assert.deepEqual(prepareConversationPack(rows, [{ id: 1, prompt: text }]), { ok: false, id: 1, problem });
  assert.deepEqual(prepareConversationPack(rows, [rows[0], { id: 2, prompt: rows[0].prompt }]), {
    ok: false,
    id: 2,
    problem: "duplicate",
  });
});
test("5.9.5 handoff through the real pack reader with local group IDs and only chosen text", () => {
  const { rows } = valid(conversationExample);
  const result = prepareConversationPack(
    rows,
    [rows[0], { id: 2, prompt: "Summarize the delay for a customer." }, rows[2]],
    "en",
  );
  assert.ok(result.ok);
  assert.deepEqual(readPersonalImport(json(result.pack), "json", "en"), result.pack);
  const [first, next, other] = result.pack.cases;
  assert.equal(first.sourceGroupId, next.sourceGroupId);
  assert.notEqual(first.sourceGroupId, other.sourceGroupId);
  assert.doesNotMatch(json(result.pack), /Example reply|email|@|more formal|answer|model|score/);
});
