import test from "node:test";
import assert from "node:assert/strict";
import { fragments, manualRun, canWitness, canVerify, witness, type Run } from "@/features/agent/basis-input";
import { readBasisInput, regrade } from "@/features/agent/basis-input-protocols";
import { inputWords } from "@/features/agent/basis-input-copy";
const row = "ID,Qty,Unit\n0012,12,kg";
const id = { batch_id: "A", request_id: "r1", attempt: 1, candidate: 0 };
const messages = [
  { role: "system", content: "wrong 21" },
  { role: "user", content: row },
];
const request = { model: "A", messages, max_tokens: 80, temperature: 0 };
const response = { model: "A", message: { role: "assistant", content: "12 kg" } };
const lm = { ...id, request, response, actual: { messages }, artifact: "a2" };
const enclose = (...items: unknown[]) => items.map((x) => JSON.stringify(x)).join("\n");
const ps = (patch = {}) => ({
  models: [{ name: "A", digest: "a".repeat(64), context_length: 4096, ...patch }],
});
const log = { ...lm, before: ps(), after: ps(), response: { ...response, done: true } };
const check = (run: Run) => witness({ run, meta: run, delivered: true, verified: true, exception: false });
const grades = (g = {}, patch = {}) =>
  JSON.stringify({
    evalId: "e1",
    rubricVersion: "r1",
    results: {
      version: 3,
      results: [
        {
          id: "r1",
          attempt: 1,
          testIdx: 0,
          promptIdx: 0,
          provider: { id: "A" },
          protocol: "responses",
          request: { ...request, messages: undefined, input: messages },
          response: { model: "A", output: "12 kg" },
          success: true,
          score: 1,
          grader: "B",
          ...g,
          ...patch,
        },
      ],
    },
  });

test("04 · accept one selected attempt with the supplied settings and no row metadata", async () => {
  const manual = {
    ...manualRun(),
    request: "R1",
    settings: "temperature=0",
    artifact: "a1",
    budget: "80",
    segments: [row],
    answer: "12 kg",
  };
  const a = await check(manual),
    b = await check({ ...manual, attempt: "2" });
  assert.equal(a.confirmed, true);
  assert.equal(a.stable, true);
  assert.notEqual(a.identity, b.identity);
  assert.equal("warnings" in a, false);
  await assert.rejects(check({ ...manual, artifact: "" }));
  await assert.rejects(
    witness({ run: manual, meta: manual, verified: true, delivered: false, exception: false }),
  );
});
test("04 · cancelled, late, replaced, retry and repeated attempts never count by position", async () => {
  const rows = await readBasisInput(
    enclose(
      { ...lm, cancelled: true },
      lm,
      { ...lm, attempt: 2, status: "superseded" },
      { ...lm, attempt: 3, status: "retry" },
    ),
    "lmstudio",
  );
  assert.deepEqual(
    rows.map((r) => r.status),
    ["cancelled", "late", "superseded", "retry"],
  );
  for (const v of rows) await assert.rejects(check(v));
  const accepted = await witness({
    run: rows[1],
    meta: rows[1],
    verified: true,
    delivered: true,
    exception: true,
  });
  assert.equal(accepted.answer, "12 kg");
  const duplicates = await readBasisInput(enclose(lm, lm), "lmstudio");
  for (const d of duplicates) assert.equal(canWitness(d), false);
});
test("11 · LM transcript, retrieved fragments, render and execution remain distinct", async () => {
  const [chat] = await readBasisInput(
    JSON.stringify({ messages: [...messages, response.message] }),
    "lmstudio",
  );
  assert.deepEqual(chat.segments, []);
  assert.equal(canWitness(chat), false);
  const [run] = await readBasisInput(
    JSON.stringify({
      ...lm,
      retrieval: [{ text: "v1" }, { text: "v2" }, { text: "v1" }],
      rendered: { messages: [{ role: "user", content: "draft" }] },
      attachment: "secret",
    }),
    "lmstudio",
  );
  assert.deepEqual(run.retrieval, ["v1", "v2", "v1"]);
  assert.deepEqual(run.rendered, ["draft"]);
  const accepted = await check(run);
  assert.deepEqual(accepted.segments, [row]);
  assert.doesNotMatch(JSON.stringify(accepted), /secret|draft|wrong 21/);
});
test("11 · native LM prediction events need matching request, instance and complete text", async () => {
  const input = {
    timestamp: 1,
    data: { type: "llm.prediction.input", predictionId: "p1", modelIdentifier: "A", input: row },
  };
  const output = {
    timestamp: 2,
    data: { type: "llm.prediction.output", predictionId: "p1", modelIdentifier: "A", output: "12 kg" },
  };
  const [ok] = await readBasisInput(enclose(input, output), "lmstudio");
  assert.equal(canWitness(ok), true);
  for (const patch of [
    { predictionId: "p2" },
    { modelIdentifier: "B" },
    { output: "Finished streaming response." },
  ]) {
    const [v] = await readBasisInput(enclose(input, { data: { ...output.data, ...patch } }), "lmstudio");
    assert.equal(canWitness(v), false);
  }
});
test("16,20 · Ollama load snapshots must agree on artifact, window and instance", async () => {
  const [run] = await readBasisInput(JSON.stringify(log), "ollama");
  assert.equal((await check(run)).artifact, "a".repeat(64));
  for (const after of [
    undefined,
    ps({ digest: "b".repeat(64) }),
    ps({ context_length: 8192 }),
    ps({ instance_id: "other" }),
    { models: [...ps().models, ...ps().models] },
  ]) {
    const [v] = await readBasisInput(JSON.stringify({ ...log, after }), "ollama");
    assert.equal(canVerify(v), false);
    await assert.rejects(check(v));
  }
});
test("17–19 · preserve the before and after material, never infer exact omitted fields from counts", async () => {
  const [x] = await readBasisInput(
    JSON.stringify({ ...log, actual: { messages: [{ role: "user", content: "0012,12" }] } }),
    "ollama",
  );
  assert.deepEqual(x.requested, [row]);
  assert.deepEqual(x.segments, ["0012,12"]);
  assert.ok(x.warnings.includes("shorter"));
  const [y] = await readBasisInput(
    JSON.stringify({ ...log, actual: undefined, response: { ...log.response, prompt_eval_count: 2 } }),
    "ollama",
  );
  assert.deepEqual(y.segments, []);
  assert.ok(y.warnings.includes("length"));
  assert.equal(canWitness(y), false);
  assert.deepEqual(
    fragments([
      { role: "developer", content: "ref" },
      { role: "user", example: true, content: "sample" },
      { role: "user", content: row },
    ]).segments,
    [row],
  );
});
test("21 · vLLM links render and completed choices only within the selected batch, attempt and candidate", async () => {
  const req = { ...id, url: "/v1/chat/completions", body: request, artifact: "a2" };
  const render = { ...id, stage: "render", body: { messages } };
  const done = {
    ...id,
    response: {
      body: { model: "A", choices: [{ index: 0, message: response.message, finish_reason: "stop" }] },
    },
  };
  const [a] = await readBasisInput(enclose(req, render, done), "vllm");
  assert.deepEqual((await check(a)).segments, [row]);
  const [preview] = await readBasisInput(enclose(req, render), "vllm");
  assert.equal(canWitness(preview), false);
  for (const patch of [{ attempt: 2 }, { batch_id: "b" }, { candidate: 1 }, { request_id: "r2" }]) {
    const rows = await readBasisInput(enclose(req, render, { ...done, ...patch }), "vllm");
    assert.ok(rows.every((v) => !canWitness(v)));
  }
  await assert.rejects(readBasisInput(enclose(req, req, render, done), "vllm"));
});
test("21–25 · media order is observable and URLs are never material text", () => {
  const result = fragments([
    {
      role: "user",
      content: [
        { type: "image_url", uuid: "a", image_url: "https://invalid.example" },
        { type: "text", text: row },
        { type: "input_image", media_id: "b" },
        { type: "image_url", image_url: "file://path" },
      ],
    },
  ]);
  assert.deepEqual(result.media, ["a", "b", ""]);
  assert.deepEqual(result.segments, [row]);
  assert.doesNotMatch(JSON.stringify(result), /https|file:|invalid/);
});
test("26–28 · Promptfoo requests exclude labels and assertions, unresolved variables remain unverified", async () => {
  const [run] = await readBasisInput(
    grades({
      testCase: { assert: [{ type: "contains", value: "private-reference" }] },
      prompt: { raw: "template" },
    }),
    "promptfoo",
  );
  assert.equal(run.protocol, "responses");
  assert.deepEqual(run.segments, [row]);
  assert.equal(run.grade?.kind, "specified");
  assert.doesNotMatch(JSON.stringify(run.segments), /private-reference|wrong 21/);
  for (const [g, k] of [
    [{ grader: "A" }, "self"],
    [{ grader: undefined }, "unknown"],
    [{ manual: true }, "manual"],
    [{ metadata: { fallback: true } }, "unknown"],
  ] as const) {
    const [v] = await readBasisInput(grades(g), "promptfoo");
    assert.equal(v.grade?.kind, k);
  }
  const [unfilled] = await readBasisInput(grades({ request: { input: "{{qty}}" } }), "promptfoo");
  assert.equal(canWitness(unfilled), false);
  assert.ok(unfilled.warnings.includes("template"));
});
test("29–30 · grading-only changes preserve the answer, input, run identity and old score", async () => {
  const [a] = await readBasisInput(grades({ artifact: "a1" }), "promptfoo");
  const [b] = await readBasisInput(
    grades({ artifact: "a1", rubricVersion: "r2", score: 0.5, manual: true }),
    "promptfoo",
  );
  assert.equal(regrade(a, [b]).score, 0.5);
  assert.equal(a.grade?.score, 1);
  assert.deepEqual(await check(a), await check(b));
  for (const patch of [
    { request: { input: "other" } },
    { testIdx: 1 },
    { response: { model: "A", output: "other" } },
    { id: "r2" },
    { protocol: "chat" },
  ]) {
    const after = await readBasisInput(grades({ artifact: "a1" }, patch), "promptfoo");
    assert.throws(() => regrade(a, after));
  }
});
test("45,47 · refuse oversized and duplicate-key uploads, keep source and warning labels translated", async () => {
  for (const v of ['{"request_id":"p","request_id":"q"}', "x".repeat(1048577), "{bad}"])
    await assert.rejects(readBasisInput(v, "lmstudio"));
  const labels = ["zh-CN", "zh-TW", "en", "ko", "ja"].map(inputWords);
  assert.equal(new Set(labels.map((x) => x.check)).size, 5);
  assert.equal(new Set(labels.map((x) => x.warnings.drift)).size, 5);
});
test("11,21 · conflicting attempt metadata blocks delivery, excluded roles still bind the run", async () => {
  const [v] = await readBasisInput(
    JSON.stringify({ ...lm, actual: { messages, batch_id: "OTHER" } }),
    "lmstudio",
  );
  assert.equal(canWitness(v), false);
  const [a, b] = await Promise.all(
    [
      lm,
      {
        ...lm,
        actual: {
          messages: [
            { role: "system", content: "alternate" },
            { role: "user", content: row },
          ],
        },
      },
    ].map(async (x) => check((await readBasisInput(JSON.stringify(x), "lmstudio"))[0])),
  );
  assert.deepEqual(a.segments, b.segments);
  assert.notEqual(a.identity, b.identity);
  assert.doesNotMatch(JSON.stringify(b), /alternate/);
});
test("26,29 · rendered text alone remains a preview and contradictory grades cannot replace a score", async () => {
  const [r] = await readBasisInput(grades({ request: undefined, renderedPrompt: row }), "promptfoo");
  assert.equal(canWitness(r), false);
  assert.deepEqual(r.rendered, [row]);
  const [base] = await readBasisInput(grades(), "promptfoo");
  const changed = await readBasisInput(grades({ gradingResult: { pass: false, score: 0 } }), "promptfoo");
  assert.throws(() => regrade(base, changed));
});
