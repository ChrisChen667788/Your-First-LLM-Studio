import assert from "node:assert/strict";
import test from "node:test";
import {
  readPartitionFiles,
  planPartitions,
  partitionCopy,
  PartitionError,
  partitionLimits,
} from "@/features/benchmark/portable-partitions";
import { compareConstraints, ConstraintError } from "@/features/benchmark/portable-partitions-constraints";
import { readMaterial, pairMaterial } from "@/features/benchmark/portable-intake";
import { createPortablePlan } from "@/features/benchmark/portable-sheet";
import { freezeScope, makeBudget } from "@/features/benchmark/portable-scope";

const blob = (s: string) => new Blob([s]);
const line = (id: string, n = 0) => JSON.stringify({ custom_id: id, error: "retry" + n });
async function groups(...lines: string[]) {
  const data = await readPartitionFiles(lines.map(blob));
  assert.ok(data);
  return data;
}
test("11 · byte ranges use source UTF-8, BOM, CRLF and never echo malformed private text", async () => {
  const prefix = "\uFEFF" + line("課題") + "\r\n",
    privateRow = '{"private":"秘密' + "一".repeat(8500);
  await assert.rejects(groups(prefix + privateRow), (e) => {
    assert.ok(e instanceof PartitionError);
    assert.equal(e.code, "json");
    assert.deepEqual(e.location, {
      file: 1,
      line: 2,
      start: Buffer.byteLength(prefix),
      end: Buffer.byteLength(prefix + privateRow),
    });
    assert.doesNotMatch(JSON.stringify(e) + e.message, /private|秘密/);
    return true;
  });
  await assert.rejects(readPartitionFiles([new Blob([new Uint8Array([255])])]), { code: "encoding" });
  await assert.rejects(groups('{"custom_id":"X","custom_id":"Y"}'), { code: "json" });
  await assert.rejects(groups(line("X") + " ".repeat(12000)), { code: "line" });
  await assert.rejects(groups("x".repeat(partitionLimits.bytes + 1)), { code: "size" });
  await assert.rejects(groups('{"custom_id":"x","request_id":"y"}'), { code: "id" });
  await assert.rejects(groups('{"custom_id":"x","batch_id":"one"}', '{"custom_id":"x","batch":"two"}'), {
    code: "batch",
  });
});
test("12–13 · fit whole retries within byte AND row caps, cancel and fail before export", async () => {
  const rows = [line("問"), line("問", 1), line("题"), line("题", 1)];
  const data = await groups(rows.join("\n"));
  const largest = Math.max(...data.map((g) => g.bytes));
  for (const parts of [planPartitions(data, 3), planPartitions(data, 128, largest)]) {
    assert.equal(parts.length, 2);
    for (const part of parts) {
      assert.equal(part.groups.length, 1);
      assert.equal(part.rows, 2);
      const preview = partitionCopy(part, new Set(data.map((g) => g.id)));
      assert.equal(Buffer.byteLength(preview.text!), part.bytes);
    }
  }
  assert.throws(() => planPartitions(data, 1), { code: "group" });
  assert.throws(() => planPartitions(data, 128, largest - 1), { code: "group" });
  assert.throws(() => planPartitions(data, 129), { code: "size" });
  const oversize = await groups(Array.from({ length: 129 }, (_, i) => line("id", i)).join("\n"));
  assert.throws(() => planPartitions(oversize), { code: "group" });
  let live = true;
  const pending = readPartitionFiles([blob(rows.join("\n"))], () => live);
  live = false;
  assert.equal(await pending, undefined);
});
test("14 · only chosen request groups are copied, including original decimals; credential fields block export", async () => {
  const request = '{"custom_id":"id","prompt":"Task","body":{"id":9007199254740993,"cost":1.50}}';
  const other = '{"custom_id":"other","body":{"headers":{"Authorization":"secret"}},"private":"sensitive"}';
  const [part] = planPartitions(await groups(request, other));
  const preview = partitionCopy(part, new Set(["id"]));
  assert.equal(preview.text, request);
  assert.deepEqual(preview.fields, ["body", "custom_id", "prompt"]);
  assert.equal(partitionCopy(part, new Set(["id", "other"])).text, undefined);
  assert.equal(partitionCopy(part, new Set()).text, undefined);
});
test("15 · file order does not change grouping, original task IDs or outstanding scope eligibility", async () => {
  const plan = createPortablePlan(
    {
      scenario: "desk",
      at: null,
      draft: null,
      tasks: [1, 2].map((n) => ({
        source: "case",
        prompt: "test " + n,
        critical: false,
        exact: true,
        fields: [{ key: "x", type: "number" as const, value: "1" }],
      })),
    },
    [1, 2],
    "zh-CN",
    "testCase01",
  );
  const scope = await freezeScope(plan, [], makeBudget(plan, [1, 2], "both"), 4, [], "2026-01-01T00:00:00.000Z");
  const asks = plan.tasks.map((t) => JSON.stringify({ custom_id: t.id, prompt: t.prompt }));
  const replies = plan.tasks.map((t) => JSON.stringify({ custom_id: t.id, status: "complete", output: t.expected }));
  const input = [asks.join("\n"), [replies[1], replies[0], replies[0]].join("\n"), line(plan.tasks[0].id)];
  async function repack(lines: string[]) {
    const data = await groups(...lines),
      selected = new Set(data.map((g) => g.id));
    const packed = planPartitions(data, 3).map((p) => partitionCopy(p, selected).text!);
    const files = await readMaterial(packed.map(blob), () => true);
    const matched = await pairMaterial(plan, scope, "A", files!, "pair");
    assert.deepEqual(
      matched!
        .filter((row) => !row.problem)
        .map((row) => row.question)
        .sort(),
      [1, 2],
    );
    assert.equal(data[0].copies + data[1].copies, 1);
    return packed;
  }
  assert.deepEqual(await repack(input), await repack([...input].reverse()));
});
function sample(extra: object = {}, output = '{"count":1}') {
  return {
    request: JSON.stringify({ model: "m", prompt: "Q", ...extra }),
    reply: JSON.stringify({ status: "complete", output }),
  };
}
test("16–17 · retain omitted vs disabled constraints, reasoning channel and only final answer content", () => {
  const report = compareConstraints(sample(), sample({ format: false, think: false }));
  const native = sample({ text: { format: { type: "json_object" } } });
  assert.equal(compareConstraints(sample(), native).diagnosis, "candidate");
  assert.equal(
    compareConstraints(sample(), sample({ text: { format: { type: "json_object" }, verbosity: "high" } })).diagnosis,
    "multiple",
  );
  assert.equal(report.A.kind, "missing");
  assert.equal(report.B.kind, "off");
  assert.equal(report.A.thinking, "unknown");
  assert.equal(report.B.thinking, "off");
  const a = {
    ...sample({ format: "json", think: true }),
    reply: JSON.stringify({ message: { thinking: "SECRET", content: '{"count":2}' }, done: true }),
  };
  const b = sample({ format: { type: "object" }, think: true }, '<think>{"secret":123}</think>{"count":2}');
  const result = compareConstraints(a, b);
  assert.equal(result.A.channel, "mixed");
  assert.equal(result.B.channel, "mixed");
  assert.equal(result.A.kind, "json");
  assert.equal(result.B.kind, "schema");
  assert.equal(result.A.thinking, "on");
  assert.deepEqual(result.differences, []);
  assert.doesNotMatch(JSON.stringify(result), /SECRET|secret/);
  assert.equal(result.diagnosis, "candidate");
  const only = compareConstraints(
    { ...a, reply: JSON.stringify({ message: { thinking: "SECRET", content: "" }, done: true }) },
    b,
  );
  assert.equal(only.A.channel, "reason");
  assert.equal(only.diagnosis, "limited");
  assert.equal(only.differences, undefined);
});
test("18–19 · separate schema key order from field changes and preserve exact values and types", () => {
  const a = sample(
    { response_format: { type: "json_schema", json_schema: { schema: { type: "object", required: ["a"] } } } },
    '{"x":9007199254740993,"a":1}',
  );
  const b = sample(
    { response_format: { type: "json_schema", json_schema: { schema: { required: ["a"], type: "object" } } } },
    '{"a":"1","x":9007199254740992}',
  );
  const result = compareConstraints(a, b);
  assert.ok(result.order && result.outputOrder);
  assert.equal(result.diagnosis, "same");
  assert.deepEqual(result.constraintPaths, []);
  assert.equal(result.differences?.[0].a, "9007199254740993");
  assert.equal(result.differences?.[1].kindB, "string");
  const c = sample({
    response_format: { type: "json_schema", json_schema: { schema: { type: "object", required: ["b"] } } },
  });
  assert.deepEqual(compareConstraints(a, c).constraintPaths, ["/response_format/json_schema/schema/required/0"]);
});
test("20 · changed input, settings, response identity and incomplete answers block isolated attribution", () => {
  const a = sample({ format: "json" });
  assert.equal(compareConstraints(a, sample({ format: false, temperature: 0 })).diagnosis, "multiple");
  assert.equal(compareConstraints(a, sample({ format: false, prompt: "other" })).diagnosis, "input");
  assert.equal(compareConstraints(a, sample({ format: false, prompt: "other" })).differences, undefined);
  assert.throws(() => compareConstraints(a, { ...a, request: "{}" }), ConstraintError);
  assert.throws(
    () =>
      compareConstraints(a, {
        request: JSON.stringify({ custom_id: "a", prompt: "Q" }),
        reply: '{"custom_id":"b","status":"complete","output":"{}"}',
      }),
    ConstraintError,
  );
  const partial = { ...sample({ format: false }), reply: '{"status":"partial","output":"{}"}' };
  assert.equal(compareConstraints(a, partial).diagnosis, "limited");
});
