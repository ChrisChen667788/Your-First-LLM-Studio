import assert from "node:assert/strict";
import test from "node:test";
import { readExport } from "@/features/agent/excerpt-source";
import type { Picked } from "@/features/agent/excerpt-scope";
import { bookKey } from "@/features/agent/locate-memory";
import {
  ancestry,
  binding,
  originalFile,
  readTrace,
  readTraceFile,
  rememberFile,
  type Trace,
} from "@/features/agent/fair-source";
import {
  annotate,
  canExclude,
  chain,
  common,
  cover,
  deepest,
  differ,
  investigate,
  outline,
  scope,
  reselect,
  share,
  without,
  type Grant,
  type Part,
} from "@/features/agent/fair-compare";

const user = (content: string) => ({ role: "user", content });
const answer = (content: string) => ({ role: "assistant", content });
const sample = {
  request_id: "req1",
  response_id: "reply1",
  instance: "inst",
  boot: "epoch1",
  model: "m0",
  ordinal: 1,
  task: "job",
  answer: "0012",
  method: "first",
  actual: [user("甲仓数量")],
  effective: { loadedContext: 512, reserve: 32, shared: false, temperature: 0, output: 64 },
};
const guard = { task: true, identical: false, sample: false, partial: false };
const parse = (v: unknown) => readTrace(JSON.stringify(v));
const grant = (rows: Trace[], index = 0): Grant => ({
  rows,
  index,
  complete: true,
  manual: false,
  method: "fixed",
  collision: false,
});
const findings = (a: Trace, b: Trace) => investigate({ a: grant([a]), b: grant([b]) }, "first", 1, guard);

function pick(data: unknown, index = 0): Picked {
  const turns = readExport(JSON.stringify(data)).turns;
  const text = turns[index].text;
  return {
    source: { hash: "mock", turns },
    index,
    kind: "body",
    pieces: { answer: { start: 0, end: text.length, text } },
    phase: "first",
    alias: "",
    model: "",
    adopted: false,
    clipped: false,
  };
}

test("06 · a later request quoting an answer is not the request that produced it", () => {
  const p = pick({ messages: [user("甲仓数量"), { ...answer("0012"), id: "reply1", model: "m0" }] });
  const rows = parse({
    records: [
      sample,
      {
        ...sample,
        request_id: "req2",
        response_id: "reply2",
        previous_response_id: "reply1",
        actual: [answer("0012"), user("请复核")],
      },
      { ...sample, request_id: "req3", model: "m1" },
      { ...sample, request_id: "req4", answer: "0021" },
    ],
  });
  assert.deepEqual(
    rows.map((r) => binding(r, p)),
    ["exact", "conflict", "conflict", "conflict"],
  );
  assert.notEqual(binding(readTrace("0012")[0], p), "exact");
  assert.equal(binding(rows[0], pick({ messages: [user("数量"), answer("0012")] })), "manual");
});

test("07 · nonsequential choice indices identify two branches of one submission even if text is identical", () => {
  const response = {
    id: "reply1",
    model: "m0",
    choices: [7, 3].map((index) => ({ index, message: answer("0012") })),
  };
  const rows = parse({ ...sample, response });
  const target = pick(response, 1);
  assert.deepEqual(
    rows.map((r) => [r.branch, binding(r, target)]),
    [
      ["7", "conflict"],
      ["3", "exact"],
    ],
  );
  const h = outline(grant(rows, 1));
  assert.deepEqual(
    [h.requests, h.visible, h.branches, h.attempts[0].selected, h.lower],
    [1, 2, 2, true, false],
  );
  const x = grant(rows);
  assert.ok(investigate({ a: { ...x, method: "best" }, b: x }, "first", 1, guard).reasons.includes("picked"));
});

test("07,12 · LM Studio version wrappers select the user draft without inventing an assistant ancestor", () => {
  const data = {
    messages: [
      { currentlySelected: 1, versions: [user("撤回的问题"), user("已修订的问题")] },
      {
        currentlySelected: 0,
        versions: [
          { ...answer("甲"), id: "r1" },
          { ...answer("乙"), id: "r2" },
        ],
      },
      user("新问题"),
      { role: "assistant", versions: [{ content: "丙", id: "r3" }] },
    ],
  };
  const rows = parse(data);
  assert.deepEqual(
    rows.map((t) => t.answer),
    ["甲", "乙", "丙"],
  );
  assert.deepEqual(
    rows.map((t) => binding(t, pick(data, 1))),
    ["conflict", "exact", "conflict"],
  );
  assert.deepEqual(
    rows.map((t) => deepest(t).map((p) => p.text)),
    [["已修订的问题"], ["已修订的问题"], ["已修订的问题", "新问题"]],
  );
  assert.ok(rows.every((t) => t.layers.draft && !t.layers.sent && !t.layers.actual));
  const unknown = parse({ messages: [{ versions: [user("低"), user("高")] }, answer("未知")] })[0];
  assert.ok(deepest(unknown)[0].hidden);
  const branches = parse({
    messages: [
      user("问"),
      { versions: ["甲", "乙"].map((content) => ({ ...answer(content), request_id: "same-request" })) },
    ],
  });
  assert.deepEqual(
    branches.map((t) => [t.branch, t.conflict]),
    [
      ["0", false],
      ["1", false],
    ],
  );
  assert.equal(outline(grant(branches)).requests, 1);
});

test("07 · ambiguous multi-choice indices are rejected; exactly one implicit branch is allowed", () => {
  const choices = (...ids: (number | undefined)[]) =>
    parse({ ...sample, choices: ids.map((index) => ({ index, message: answer("0012") })) });
  assert.equal(choices(undefined)[0].branch, "0");
  for (const indices of [
    [0, 0],
    [undefined, 2],
    [1, undefined],
    [undefined, undefined],
    [-1],
    [1.5],
    [Number.MAX_SAFE_INTEGER + 1],
  ]) {
    assert.throws(() => choices(...indices));
  }
  assert.equal(choices(...Array.from({ length: 64 }, (_, i) => i)).length, 64);
});

test("07,41 · hidden or interrupted completion branches never count as successful visible answers", () => {
  const rows = parse({
    ...sample,
    choices: [
      { index: 0, message: { ...answer("private"), channel: "analysis" } },
      { index: 1, message: answer("private"), finish_reason: "error" },
      { index: 2, message: answer("cut"), finish_reason: "length" },
      { index: 3, message: { ...answer("private"), visibility: "hidden" } },
      { index: 4, message: { ...answer("private"), refusal: "blocked" } },
      { index: 5, message: { ...answer("private"), error: "failed" } },
    ],
  });
  assert.ok(rows.every((t) => t.state !== "success"));
  assert.doesNotMatch(JSON.stringify(rows), /private/);
  assert.ok(rows[2].interrupted && findings(rows[2], rows[2]).reasons.includes("failed"));
});

test("08 · Promptfoo row and column are insufficient without both run and result identity", () => {
  const run = (evalId?: string, id = "rr") => ({
    evalId,
    results: {
      version: 3,
      results: [
        {
          provider: { id: "not-a-model" },
          testIdx: 0,
          promptIdx: 1,
          id,
          prompt: "历史问题",
          response: { output: "0012", model: "m0" },
          success: true,
        },
      ],
    },
  });
  const p = pick(run("eval1"));
  const first = parse(run("eval1"))[0],
    second = parse(run("eval2"))[0];
  assert.deepEqual(
    [first, second, parse(run("eval1", "diff"))[0], parse(run())[0]].map((r) => binding(r, p)),
    ["exact", "conflict", "conflict", "conflict"],
  );
  assert.equal(first.layers.draft?.[0].text, "历史问题");
  assert.equal(first.layers.actual, undefined);
  assert.notEqual(first.domain, second.domain);
  assert.equal(parse(run())[0].conflict, true);
  assert.deepEqual(scope([first, second], first), [first]);
});

test("09 · identical JSONL records coalesce only within an instance and boot; contradictory copies stay disputed", () => {
  const source = [sample, sample, { ...sample, boot: "epoch2" }, { ...sample, instance: "other" }];
  const rows = readTrace(source.map((v) => JSON.stringify(v)).join("\r\n"));
  assert.equal(rows.length, 3);
  assert.equal(new Set(rows.map((v) => v.request)).size, 3);
  assert.deepEqual(scope(rows, rows[0]), [rows[0]]);
  assert.ok(
    investigate(
      { a: { ...grant(rows), collision: true }, b: grant(rows, 1) },
      "first",
      1,
      guard,
    ).reasons.includes("collision"),
  );
  const conflict = parse([sample, { ...sample, answer: "0021" }]);
  assert.equal(conflict.length, 2);
  assert.ok(conflict.every((r) => r.conflict));
  assert.ok(outline(grant(conflict)).lower);
});

test("10 · rebinding, cancellation and revocation leave the source pair untouched", () => {
  const a = grant(parse([sample, { ...sample, request_id: "req2", response_id: undefined, ordinal: 2 }]));
  const b = grant(parse({ ...sample, model: "m1" }));
  const base = { a, b },
    change = reselect(base, { a: 1, b: 0 });
  assert.equal(base.a.index, 0);
  assert.equal(change.a?.index, 1);
  assert.equal(change.a?.manual, true);
  assert.deepEqual(change.b, base.b);
  assert.throws(() => reselect(base, { a: 0, b: 8 }));
  assert.deepEqual(without(change, "a"), { b });
  assert.ok(change.a);
});

test("11–12,15 · deeper evidence never fills another side's gaps, including clipped log previews", () => {
  const [a, b] = parse([
    { ...sample, draft: "草稿", sent: { messages: [user("发送")] }, received: [user("接收")] },
    {
      ...sample,
      model: "m1",
      request_id: "req9",
      actual: undefined,
      sent: { messages: [user("发送 [truncated]")] },
    },
  ]);
  assert.deepEqual(Object.keys(a.layers), ["draft", "sent", "received", "actual"]);
  assert.equal(common(a, b), "sent");
  assert.deepEqual(
    deepest(a).map((s) => s.text),
    ["甲仓数量"],
  );
  assert.equal(b.layers.sent?.[0].omitted, true);
  const report = findings(a, b);
  assert.ok(report.reasons.includes("input") && report.reasons.includes("coverage"));
  assert.equal(report.comparability, "unknown");
  const received = { ...b, layers: { received: a.layers.received } };
  assert.equal(common(a, received), "received");
  assert.notEqual(findings(a, received).comparability, "same");
  for (const ending of ["…", "[省略]", "..."])
    assert.ok(deepest(parse({ draft: "材料" + ending })[0])[0].omitted);
});

test("13 · Chat and Responses input blocks keep instruction roles and message boundaries", () => {
  const x = parse({
    ...sample,
    actual: { messages: [{ role: "system", content: "格式" }, user("甲仓数量")] },
  })[0];
  const y = parse({
    ...sample,
    actual: {
      instructions: "格式",
      input: [{ role: "user", content: [{ type: "input_text", text: "甲仓数量" }] }],
    },
  })[0];
  const delta = differ(deepest(x), deepest(y));
  assert.ok(delta.roles && delta.boundaries && delta.split);
  assert.ok(findings(x, y).reasons.includes("role"));
  const z = parse({ ...sample, actual: [user("格式甲仓数量")] })[0];
  assert.ok(differ(deepest(z), deepest(x)).split);
  const repeats = deepest(parse({ sent: [user("甲"), user("甲"), user("乙")] })[0]);
  const perm = differ(repeats, [repeats[0], repeats[2], repeats[1]]);
  assert.deepEqual(perm.moves, [
    { from: 1, to: 2 },
    { from: 2, to: 1 },
  ]);
  assert.deepEqual([perm.added, perm.removed], [0, 0]);
});

test("14 · parent IDs resolve only on the chosen branch and same runtime; cycles and ambiguity stay incomplete", () => {
  const rows = parse([
    sample,
    { ...sample, request_id: "req2", response_id: "reply2", previous_response_id: "reply1", ordinal: 2 },
    {
      ...sample,
      request_id: "other",
      response_id: "sibling",
      previous_response_id: "reply1",
      actual: [user("不加入")],
      task: "other",
    },
    {
      ...sample,
      request_id: "req3",
      response_id: "reply3",
      request: { previous_response_id: "reply2" },
      ordinal: 3,
    },
    { ...sample, instance: "inst2", actual: [user("另一台机器")] },
  ]);
  const last = rows[3];
  assert.deepEqual(
    chain(grant(rows, 3)).parents.map((t) => t.reply),
    ["reply1", "reply2"],
  );
  assert.equal(ancestry(rows, last).missing, false);
  assert.equal(ancestry(rows.slice(1), last).missing, true);
  assert.equal(ancestry([...rows, { ...rows[0], branch: "2" }], last).missing, true);
  const loop = { ...rows[0], parent: last.reply };
  assert.equal(ancestry([loop, ...rows.slice(1)], last).missing, true);
  assert.ok(findings(last, rows[2]).reasons.includes("earlier"));
});

test("41–42 · protected input blocks remain opaque and cannot become proof of identical context", () => {
  const text = "private";
  const [t] = parse({
    ...sample,
    actual: [
      { ...user(text), hidden: true },
      { role: "assistant", channel: "analysis", content: text },
      { role: "reasoning", content: text },
      {
        role: "user",
        content: [
          { type: "input_text", text, hidden: true },
          { type: "text", text, file: "bad" },
          { type: "text", text, visibility: "hidden" },
        ],
      },
      user("<think>private</think>"),
      user("公开片段"),
    ],
  });
  assert.deepEqual(
    deepest(t).map((p) => p.hidden),
    [true, true, true, true, true, true, true, false],
  );
  assert.doesNotMatch(JSON.stringify(t), /private/);
  assert.throws(() => cover(t, "actual", 0, 0, 1, false));
  assert.ok(findings(t, t).reasons.includes("coverage"));
});
test("20,41–42 · masks preserve UTF-16 offsets, block hidden differences and never affect source text", () => {
  const x = parse({ ...sample, actual: [user("仓😀甲仓 0012")] })[0];
  assert.throws(() => cover(x, "actual", 0, 1, 2, false));
  assert.throws(() => cover(x, "actual", 0, -1, 2, false));
  assert.throws(() => cover(x, "actual", 0, 0, 99, false));
  const hidden = cover(x, "actual", 0, 1, 5, true);
  assert.equal(deepest(x)[0].text, "仓😀甲仓 0012");
  assert.equal(deepest(hidden)[0].text, "仓████ 0012");
  assert.throws(() => annotate(hidden, "actual", 0, "unrelated"));
  const report = findings(hidden, hidden);
  assert.ok(report.reasons.includes("coverage") && report.comparability !== "same");
  assert.doesNotMatch(share(report, "first"), /0012|甲仓|█|reply1|inst|req1/);
});

test("20,42 · excluding a signature does not exclude contributors to a shared subtotal", () => {
  const [row] = parse({
    ...sample,
    actual: [user("0012"), { ...user("Name"), group: "A" }, { ...user("总数"), group: "A" }],
  });
  const unrelated = annotate(row, "actual", 1, "unrelated");
  const safe = cover(unrelated, "actual", 1, 0, 4, true);
  const signature = (v: Trace) => deepest(v)[1] as Part;
  assert.ok(signature(safe).excluded);
  assert.equal(findings(safe, safe).comparability, "same");
  const subtotal = annotate(safe, "actual", 2, "subtotal");
  assert.equal(signature(subtotal).excluded, false);
  assert.ok(findings(subtotal, safe).reasons.includes("coverage"));
  for (const group of [undefined, "A", "B"]) {
    const parts = deepest(unrelated);
    assert.equal(
      canExclude([parts[0], parts[1], { ...parts[2], note: "subtotal", group }], parts[1]),
      group === "B",
    );
  }
});

test("File grant and trace bounds · no implicit file lookup by hash, fatal UTF-8, exact count limits", async () => {
  const raw = JSON.stringify(sample);
  const file = new File([raw], "example.json"),
    chosen = pick({ messages: [user("问"), answer("0012")] });
  chosen.source.hash = await bookKey(raw);
  assert.equal(rememberFile(chosen.source, file), chosen.source);
  assert.equal(originalFile(chosen), file);
  assert.equal(originalFile({ ...chosen, source: { ...chosen.source } }), undefined);
  assert.deepEqual(await readTraceFile(file, chosen.source), parse(sample));
  await assert.rejects(readTraceFile(new File([raw + " "], "changed.json"), chosen.source));
  await assert.rejects(readTraceFile(new File([new Uint8Array([0xc3, 0x28])], "invalid.txt")));
  await assert.rejects(readTraceFile(new File([], "empty.txt")));
  for (const text of [
    "",
    "a\0b",
    "中".repeat(350000),
    "x".repeat(1048577),
    "[]",
    '{"messages":42}',
    '{"a":1,"a":2}',
  ])
    assert.throws(() => readTrace(text));
  const rows = (n: number) => Array.from({ length: n }, () => ({ draft: "ok" }));
  assert.equal(parse(rows(256)).length, 256);
  assert.throws(() => parse(rows(257)));
  assert.throws(() => parse({ actual: Array(257).fill(user("too many")) }));
  assert.throws(() => parse({ ...sample, choices: Array(65).fill({ message: answer("x") }) }));
});
