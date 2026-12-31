import test from "node:test";
import assert from "node:assert/strict";
import { createPortablePlan } from "@/features/benchmark/portable-sheet";
import { freezeScope, makeBudget, reviewReturn, outstanding } from "@/features/benchmark/portable-scope";
import { appendPortable, portableReport } from "@/features/benchmark/portable-review";
import {
  prepareIntake,
  pairMaterial,
  readMaterial,
  inspectFiles,
  limits,
  type Material,
} from "@/features/benchmark/portable-intake";
import {
  mappingBasis,
  readMapping,
  saveMapping,
  reviewLines,
  qualityReport,
  missingReport,
} from "@/features/benchmark/portable-intake-map";
const plan = createPortablePlan(
  {
    scenario: "SecretDesk",
    at: null,
    draft: null,
    tasks: [1, 2, 3].map((n) => ({
      source: "SecretCompany",
      prompt: "SecretTask " + n,
      critical: n === 3,
      exact: true,
      fields: [{ key: "count", type: "number" as const, value: "11" }],
    })),
  },
  [2, 3],
  "zh-CN",
  "SecretBatch",
);
const [x, y] = plan.tasks;
const scope = () => freezeScope(plan, [], makeBudget(plan, [2, 3], "both"), 4, [], "2026-01-01T00:00:00.000Z");
const ask = (t = x) => ({ custom_id: t.id, prompt: t.prompt });
const reply = (t = x) => ({ custom_id: t.id, status: "complete", output: t.expected });
const lines = (...xs: unknown[]) => xs.map((v) => JSON.stringify(v)).join("\n");
async function pair(texts: string[], mode: Material = "pair") {
  const active = await scope(),
    files = (await readMaterial(
      texts.map((t) => new Blob([t])),
      () => true,
    ))!;
  const items = (await pairMaterial(plan, active, "B", files, mode))!;
  const basis = await mappingBasis(plan, active, mode, files, items);
  return { active, items, basis };
}
test("01–05 · missing input is never replaced by the original; manual evidence never backs a fresh run", async () => {
  const raw = JSON.stringify({
    status: "complete",
    output: x.expected,
    id: "external",
    model: "SecretModel",
    studio: { cache: "miss", runId: "new", responseId: "external", at: "2026-01-02T00:00:00Z" },
  });
  const { items, active } = await pair([raw], "raw");
  assert.equal(items[0].prompt, undefined);
  assert.equal(reviewLines(plan, [3], items, { [items[0].key]: 2 }, [])[0].reason, "scope");
  const match = prepareIntake(plan, active, [], "B", [{ line: 2, reply: raw }]);
  assert.ok("stage" in match);
  assert.deepEqual(match.manual, [1]);
  assert.equal(match.stage.replies[0].association, "manual");
  const result = appendPortable(plan, [], "B", match.stage);
  assert.equal(result.issue, undefined);
  assert.equal(portableReport(plan, result.rows).summary.history.backed, 0);
  assert.equal(portableReport(plan, result.rows).summary.B.personal.passed, 1);
  assert.deepEqual(outstanding(plan, active, result.rows).B, [3]);
  assert.deepEqual(outstanding(plan, active, []).B, [2, 3]);
  const direct = reviewReturn(
    plan,
    active,
    [],
    JSON.stringify({ custom_id: x.id, scope: active.scope, side: "B", prompt: null, reply: JSON.parse(raw) }),
  );
  assert.ok("issue" in direct && direct.issue === "prompt");
  const plain = await pair([x.expected], "plain");
  assert.equal(JSON.parse(plain.items[0].reply!).output, x.expected);
});
test("06–09 · join by request key in any order and quarantine ambiguous or incomplete rows", async () => {
  const a = lines(ask(), ask(y)),
    b = lines(reply(y), reply());
  for (const files of [
    [a, b],
    [b, a],
  ]) {
    const { items } = await pair(files);
    assert.equal(items.length, 2);
    for (const item of items) {
      assert.equal(item.prompt, plan.tasks.find((t) => t.id === item.id)!.prompt);
      assert.equal(JSON.parse(item.reply!).custom_id, item.id);
      assert.equal(item.problem, undefined);
    }
  }
  const { items } = await pair([lines(ask(), { ...ask(), prompt: "wrong" }), b]);
  assert.equal(items[0].problem, "ambiguous");
  assert.equal(items[1].problem, "request");
  assert.deepEqual(items[1].source, ["2.1"]);
  assert.equal((await pair([a])).items[0].problem, "reply");
});
test("10 · scope, declared task, side, timestamp, round and repetition checks apply before acceptance", async () => {
  const active = await scope();
  const raw = {
    ...reply(),
    id: "R1",
    model: "m",
    studio: { round: 1, at: "2026-02-02T00:00:00Z", runId: "run", cache: "miss" },
  };
  const stage = (extra: object = {}, prompt = x.prompt) =>
    prepareIntake(plan, active, [], "B", [{ line: 2, prompt, reply: JSON.stringify({ ...raw, ...extra }) }]);
  for (const e of [
    { custom_id: y.id },
    { side: "A" },
    { scope: "older" },
    { studio: { round: 2 } },
    { studio: { at: "2025-02-01T00:00:00Z" } },
  ])
    assert.ok("issue" in stage(e));
  assert.ok("issue" in stage({}, "different"));
  const ok = stage();
  assert.ok("stage" in ok);
  const saved = appendPortable(plan, [], "B", ok.stage);
  assert.equal(saved.issue, undefined);
  const again = prepareIntake(plan, active, saved.rows, "B", [
    { line: 2, prompt: x.prompt, reply: JSON.stringify(raw) },
  ]);
  assert.ok("issue" in again);
});
test("26–27 · check endpoint, batch and selected input independently of filenames", async () => {
  const req = {
    custom_id: x.id,
    method: "POST",
    url: "/v1/chat/completions",
    body: { messages: [{ role: "user", content: x.prompt }] },
  };
  const answer = {
    custom_id: x.id,
    response: {
      status_code: 200,
      body: {
        id: "1",
        object: "chat.completion",
        choices: [{ message: { role: "assistant", content: x.expected }, finish_reason: "stop" }],
      },
    },
  };
  const review = async (r: object, a: object = answer) => (await pair([lines(r), lines(a)])).items[0];
  assert.equal((await review(req)).problem, undefined);
  assert.equal((await review({ ...req, url: "/v1/files" })).problem, "endpoint");
  assert.equal((await review({ ...req, url: "/v1/responses", body: { input: x.prompt } })).problem, "endpoint");
  const res = { ...req, url: "/v1/responses", body: { input: x.prompt } };
  const native = {
    custom_id: x.id,
    response: {
      status_code: 200,
      body: {
        id: "resp1",
        object: "response",
        status: "completed",
        output: [
          {
            type: "message",
            role: "assistant",
            status: "completed",
            content: [{ type: "output_text", text: x.expected }],
          },
        ],
      },
    },
  };
  assert.equal((await review(res, native)).problem, undefined);
  assert.equal((await review(req, native)).problem, "endpoint");
});
test("28–30 · failed attempts, retries, repeated copies and wrong batch are not new observations", async () => {
  const { items } = await pair([
    lines({ ...ask(y), batch_id: "Other" }, reply(y)),
    lines(ask(), { custom_id: x.id, error: "offline" }, reply(), reply()),
    "{",
  ]);
  const good = items.find((t) => t.question === 2)!;
  assert.equal(items[0].problem, "batch");
  assert.equal(good.failures, 1);
  assert.equal(good.copies, 1);
  assert.equal(items.length, 3);
  const desc = reviewLines(plan, [2, 3], items, {}, []);
  assert.equal(desc.filter((t) => t.included).length, 1);
  assert.deepEqual(JSON.parse(missingReport(plan, "B", [3], desc)), { custom_id: y.id, reason: "missing" });
  assert.doesNotMatch(qualityReport(desc), /Secret|offline|custom_id|scope|prompt/);
});
test("36–40 · content-bound mappings reuse only unchanged inputs and never carry approval or output", async () => {
  const a = lines(ask(), ask(y)),
    b = lines(reply(), reply(y));
  const base = await pair([a, b]),
    other = await pair([b, a]);
  const before = reviewLines(plan, [2, 3], base.items, {}, []);
  const map = saveMapping(base.basis, before);
  assert.doesNotMatch(map, /Secret|count|response|prompt|model|side|approved/);
  assert.equal(readMapping(map, other.basis, [2, 3]).exact, true);
  const next = await pair([a, lines({ ...reply(), output: "new" }, reply(y))]);
  const restored = readMapping(map, next.basis, [2, 3]);
  assert.equal(restored.exact, false);
  assert.equal(Object.keys(restored.choices).length, 2);
  const changed = await pair([lines({ ...ask(), prompt: "change" }, ask(y)), b]);
  assert.equal(readMapping(map, changed.basis, [2, 3]).missed, 1);
  assert.throws(() => readMapping(map.replace('"line":2', '"line":2.00000000000000001'), base.basis, [2, 3]));
  const raw = await pair(["a"], "plain"),
    fresh = await pair(["b"], "plain");
  const mapping = saveMapping(raw.basis, reviewLines(plan, [2, 3], raw.items, { [raw.items[0].key]: 2 }, []));
  assert.deepEqual(readMapping(mapping, fresh.basis, [2, 3]).choices, {});
  assert.equal(reviewLines(plan, [2, 3], base.items, {}, [base.items[0].key])[1].included, true);
});
test("41–45,47 · byte and row limits, invalid UTF-8 and replacement during read or pairing", async () => {
  assert.throws(() => inspectFiles([new Blob(["語".repeat(Math.floor(limits.bytes / 3) + 1)])]));
  await assert.rejects(readMaterial([new Blob(["{}\n".repeat(129)])], () => true));
  await assert.rejects(readMaterial([new Blob([new Uint8Array([255])])], () => true));
  let live = true;
  const read = readMaterial([new Blob(["old"])], () => live);
  live = false;
  assert.equal(await read, undefined);
  const f = (await readMaterial([new Blob([lines(ask(), reply())])], () => true))!;
  live = true;
  const work = pairMaterial(plan, await scope(), "A", f, "pair", () => live);
  live = false;
  assert.equal(await work, undefined);
  const { items } = await pair([lines(ask(), ask(y)), lines(reply(), reply(y))]);
  assert.deepEqual(
    items.map((t) => t.key).reverse(),
    (await pair([lines(reply(y), reply()), lines(ask(), ask(y))])).items.map((t) => t.key),
  );
});
test("A file match alone cannot certify a fresh run or expose transport metadata in the preview", async () => {
  const req = {
    custom_id: x.id,
    url: "/v1/chat/completions",
    method: "POST",
    body: { messages: [{ role: "user", content: x.prompt }] },
  };
  const res = {
    custom_id: x.id,
    response: {
      status_code: 200,
      headers: { "x-local": "SensitiveHeader" },
      body: { id: "R", choices: [{ message: { role: "assistant", content: x.expected }, finish_reason: "stop" }] },
    },
  };
  const {
    items: [row],
    active,
  } = await pair([lines(req), lines(res)]);
  assert.equal(row.display, x.expected);
  const stage = prepareIntake(plan, active, [], "B", [
    { line: 2, reply: row.reply!, prompt: row.prompt, manual: row.manual, paired: true },
  ]);
  assert.ok("stage" in stage);
  assert.equal(stage.stage.replies[0].association, "paired");
  assert.deepEqual(stage.manual, [1]);
  const saved = appendPortable(plan, [], "B", stage.stage);
  assert.equal(saved.issue, undefined);
  assert.equal(portableReport(plan, saved.rows).summary.history.backed, 0);
  const changed = { ...req, body: { messages: [{ role: "system", content: "Other" }, ...req.body.messages] } };
  const next = await pair([lines(changed), lines(res)]);
  assert.notEqual(row.inputShape, next.items[0].inputShape);
});
