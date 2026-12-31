import assert from "node:assert/strict";
import test from "node:test";
import { APP_LOCALES } from "@/lib/i18n";
import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import { TaskInputError } from "@/features/benchmark/task-input";
import type { DraftState } from "@/features/benchmark/draft-backup";
import type { TaskDraft } from "@/features/benchmark/extraction-draft";
import {
  answerInPrompt,
  createPortablePlan,
  openPortableFiles,
  portableKey,
  portableTasks,
  readPortableKey,
  verifyPortableTasks,
} from "@/features/benchmark/portable-sheet";

const task = (i: number): TaskDraft => ({
  source: "Sensitive desk",
  critical: true,
  exact: i === 1,
  prompt: "Read the parcel.\nBranch " + i,
  fields: [
    { key: "ticket", value: "007", type: "string" },
    { key: "paid", value: "false", type: "boolean" },
    { key: "count", value: "0", type: "number" },
  ],
});
const worksheet = (): DraftState => ({
  scenario: "Returns",
  tasks: [task(1), task(2), task(3)],
  draft: { ...task(2), prompt: "unfinished", source: "" },
  at: 1,
});
const batch = "local-experiment";
const plan = createPortablePlan(worksheet(), [3, 1], "en", batch);
const key = portableKey(plan);
const request = portableTasks(plan);
const file = (text: string) => new File([text], "renamed.data");

test("01–05 • tasks keep original line IDs and typed fields regardless of selection order", () => {
  assert.deepEqual(
    plan.tasks.map((r) => r.id),
    ["local-experiment-1", "local-experiment-3"],
  );
  assert.deepEqual(plan, createPortablePlan(worksheet(), [1, 3], "en", batch));
  const [exact, extra] = plan.tasks;
  assert.equal(exact.rule.exactKeys, true);
  assert.equal(extra.rule.exactKeys, false);
  for (const row of plan.tasks) {
    assert.deepEqual(JSON.parse(row.expected), { ticket: "007", paid: false, count: 0 });
    assert.equal(evaluatePersonalJson(row.expected, row.rule, row.id).passed, true);
    assert.equal(evaluatePersonalJson('{"ticket":7,"paid":false,"count":0}', row.rule, row.id).passed, false);
  }
  for (const selected of [[], [1, 1], [0], [4], [1.1], [NaN]]) {
    assert.throws(() => createPortablePlan(worksheet(), selected, "en"), TaskInputError);
  }
  assert.throws(() => createPortablePlan({ ...worksheet(), scenario: "" }, [1], "en"), TaskInputError);
});

test("06–09 • frozen originals and independent file projections exclude the editor and its private context", () => {
  const source = worksheet();
  const isolated = createPortablePlan(source, [2], "zh-CN");
  assert.match(isolated.batch, /^[\da-f]{32}$/);
  assert.notEqual(isolated.batch, createPortablePlan(source, [2], "zh-CN").batch);
  const raw = portableKey(isolated);
  source.tasks[1].fields[0].value = "changed";
  source.tasks[1].prompt = "different question";
  assert.equal(portableKey(isolated), raw);
  for (const line of request.split("\n")) {
    assert.deepEqual(Object.keys(JSON.parse(line)), ["custom_id", "prompt"]);
    assert.doesNotMatch(line, /007|false|Sensitive desk|Returns|critical|unfinished|expected|Branch 2/);
  }
  assert.doesNotMatch(key, /unfinished|Branch 2/);
  assert.equal(answerInPrompt(isolated.tasks[0]), false);
  for (const text of ["example answer", "007", "示例答案", "예시 답안", "正解例"]) {
    const input = worksheet();
    input.tasks[0].prompt += "\n" + text;
    const example = createPortablePlan(input, [1], "en");
    assert.equal(answerInPrompt(example.tasks[0]), true);
    assert.ok(example.tasks[0].prompt.includes(text));
  }
});

test("10 • enforce one-to-one IDs, batch and original prompts in either file order", async () => {
  const rows = request.split("\n");
  const tasks = file(rows.slice().reverse().join("\r\n") + "\r\n");
  for (const files of [[file(key)], [file(key), tasks], [tasks, file(key)]]) {
    assert.deepEqual(await openPortableFiles(files, "ja"), plan);
  }
  const single = createPortablePlan(worksheet(), [1], "ja");
  assert.deepEqual(await openPortableFiles([file(portableTasks(single)), file(portableKey(single))], "en"), single);
  for (const [text, n] of [
    [rows[0], 3],
    [rows[0] + "\n" + rows[0], 2],
    [request.replace(batch, "another-batch"), 1],
    [request.replace("Branch 3", "Branch 4"), 2],
    [request.replace('"prompt":', '"extra":true,"prompt":'), 1],
    [request.replace('"prompt":', '"prompt":"ignored","prompt":'), 1],
    [request + "\n" + rows[0], 3],
  ] as const) {
    assert.throws(
      () => verifyPortableTasks(plan, text, "en"),
      (e: unknown) => e instanceof TaskInputError && e.line === n,
    );
  }
  for (const files of [[tasks], [tasks, tasks], [file(key), file(key)], [], [tasks, tasks, file(key)]])
    await assert.rejects(() => openPortableFiles(files, "zh-TW"), TaskInputError);
});

test("11–12 • unsupported versions, malformed snapshots and hidden keys cannot change rules or revive old IDs", async () => {
  const invalid = [
    key.replace("@1", "@2"),
    key.replace('"scorer":"1.2"', '"scorer":"1.1"'),
    key.replace('"locale":"en"', '"locale":"xx"'),
    key.replace('"line":"1"', '"line":1.00000000000000001'),
    key.replace('"line":"1"', '"line":"01"'),
    key.replace("local-experiment-3", "local-experiment-1"),
    key.replace("ticket", "another key"),
    key.replace("Sensitive desk", "user@invalid.test"),
    key.replace('"critical":', '"\\u0063ritical":false,"critical":'),
    key.replace('"type":', '"__proto__":{},"type":'),
    key.replace('"fields":', '"hidden":0,"fields":'),
    key.replace('"type":"string"', '"type":"number"'),
    key.replace("Branch 3", "different"),
    key.replace('"exact":true', '"exact":false'),
    key.replace('"source":', '"source":0,"source":'),
  ];
  for (const source of invalid) assert.throws(() => readPortableKey(source, "en"), TaskInputError);
  const huge = new File(["a".repeat(1024 * 1024 + 1)], "too-large.json");
  huge.arrayBuffer = async () => {
    throw new Error("no read");
  };
  await assert.rejects(() => openPortableFiles([huge], "en"), /1 MiB/);
  await assert.rejects(() => openPortableFiles([new File([Uint8Array.of(0xff)], "bad")], "en"), /UTF-8/);
});

test("41–42 • UI locale does not change frozen instruction text or the scoring rule on reload", () => {
  const malformed = key.replace('"fields":', '"hidden":0,"fields":');
  assert.throws(() => readPortableKey(malformed, "ja"), /下書き/);
  assert.throws(() => readPortableKey(malformed, "zh-CN"), /草稿内容/);
  for (const source of APP_LOCALES) {
    const local = createPortablePlan(worksheet(), [1, 2, 3], source);
    const data = portableKey(local);
    for (const view of APP_LOCALES) {
      const restored = readPortableKey(data, view);
      assert.deepEqual(restored, local);
      assert.equal(portableTasks(restored), portableTasks(local));
    }
  }
});
