import test from "node:test";
import assert from "node:assert/strict";
import { replaySample } from "@/features/benchmark/capture-replay";
import { publicWaitPlan } from "@/features/benchmark/capture-sample";
import { readPiece, canRead, pairPieces, previewPairs } from "@/features/benchmark/capture-pairs";
import { parseTiming, timingDigest, timingFormat, revealText } from "@/features/benchmark/portable-client-clock";
import { analyzeWait } from "@/features/benchmark/portable-wait";
import { pauseCounts, stageCheck } from "@/features/benchmark/capture-pauses";
import { reuseLimits } from "@/features/benchmark/capture-limits";

const log = (model = "SecretModel") =>
  ["{", '"left":', "5}"].map((response, i) => JSON.stringify({ model, response, done: i === 2 })).join("\r\n");
async function meta(raw: string, id = "req", times: (number | null)[] = [2, 4, 6]) {
  return JSON.stringify({
    format: timingFormat,
    unit: "ms",
    request: id,
    clock: "unit",
    started: 0,
    sent: 1,
    ended: 1000,
    digest: await timingDigest(raw),
    frames: times.map((at, i) => ({ seq: i + 1, at })),
  });
}
const piece = (raw: string, key: number) => readPiece(new File([raw], "same.log"), key);
async function two() {
  const a = log(),
    b = log("other");
  return await Promise.all([piece(a, 1), piece(await meta(b, "reqB"), 2), piece(await meta(a), 3), piece(b, 4)]);
}
test("01 · replay uses the public rule and two deadlines without inference", async () => {
  const { runs } = await replaySample();
  assert.deepEqual(
    runs.map((r) => r.pass),
    [true, true],
  );
  assert.deepEqual(
    analyzeWait(runs, 250, 2000).rows.map((r) => r.onTime),
    ["yes", "no"],
  );
  assert.deepEqual(
    analyzeWait(runs, 500, 1000).rows.map((r) => r.onTime),
    ["no", "yes"],
  );
  assert.equal(runs[0].pauses?.peak?.high, 1300);
});
test("02–04 · identical names and arbitrary order, incomplete, ambiguous, replacing one invalidates only that approval", async () => {
  const items = await two();
  const groups = pairPieces(items);
  assert.deepEqual(
    groups.map((g) => g.other),
    [3, 4, 1, 2],
  );
  assert.equal(pairPieces([items[2]])[0].status, "missing");
  assert.equal(pairPieces([...items, items[0]])[2].status, "ambiguous");
  const replaced = pairPieces([items[0], items[1], await piece(await meta(log()), 5), items[3]]);
  assert.notEqual(groups[0].pair?.id, replaced[0].pair?.id);
  assert.equal(groups[3].pair?.id, replaced[3].pair?.id);
  const bad = await piece((await meta(log())).replace('"unit":', '"unit":"ms","unit":'), 6);
  assert.equal(pairPieces([bad, items[0]])[1].status, "conflict");
  const mismatch = pairPieces([items[2], await piece(log().replace(/\r/g, ""), 7)]);
  assert.ok(mismatch.every((g) => g.status === "missing"));
});
test("05 · no autoassignment, no stale approval, no double count or reassignment", async () => {
  const { active } = await replaySample();
  const ctx = { plan: publicWaitPlan(), active, rows: [] };
  const pairs = pairPieces(await two()).flatMap((g) => (g.pair ? [g.pair] : []));
  assert.equal(previewPairs(ctx, pairs, {}, []).additions.length, 0);
  const selection = { "1-3": { slot: "A1", checked: ctx.rows }, "4-2": { slot: "B1", checked: ctx.rows } };
  const { additions } = previewPairs(ctx, pairs, selection, []);
  assert.equal(additions.length, 2);
  assert.equal(previewPairs({ ...ctx, rows: [] }, pairs, selection, []).additions.length, 0);
  assert.equal(previewPairs(ctx, pairs, selection, additions).duplicates, 2);
  selection["1-3"].slot = "B1";
  assert.equal(previewPairs(ctx, pairs, selection, additions).conflicts, 1);
  pairs[0].timing.request = "reqB";
  assert.equal(previewPairs(ctx, pairs, selection, []).conflicts, 2);
  assert.equal(ctx.rows.length, 0);
});
test("16–17 · whitespace, reasoning, SSE comments and usage are not text; simultaneous arrivals survive", async () => {
  const raw =
    [
      { choices: [{ index: 0, delta: { role: "assistant" } }] },
      { choices: [{ index: 0, delta: { content: "a" } }] },
      { choices: [{ index: 0, delta: { reasoning_content: "hide" } }] },
      { choices: [{ index: 0, delta: { content: " " } }] },
      { choices: [{ index: 0, delta: { content: "b" } }] },
      { choices: [{ index: 0, delta: { content: "c" }, finish_reason: "stop" }] },
      { choices: [], usage: { prompt_tokens: 1, completion_tokens: 2 } },
    ]
      .map((o) => "data: " + JSON.stringify({ model: "m", id: "req", ...o }) + "\n\n: ping\n\n")
      .join("") + "data: [DONE]\n\n";
  const p = (await parseTiming(raw, await meta(raw, "req", [1, 2, 3, 20, 100, 100, 500, 510]))).pauses!;
  assert.deepEqual([p.text, p.peak?.high, p.simultaneous, p.segments[0].high], [3, 98, 1, 98]);
  assert.equal(stageCheck(2, p, 2, 97).stalled, true);
  assert.equal(stageCheck(2, p, 2, 98).stalled, false);
});
test("18 · tool boundary excludes the entire inter-message gap", async () => {
  const msg = (content: string) => [
    { type: "message.start" },
    { type: "message.delta", content },
    { type: "message.end" },
  ];
  const raw = [
    { type: "chat.start", model_instance_id: "M" },
    ...msg("a"),
    { type: "tool_call.start", tool: "lookup" },
    { type: "tool_call.success", tool: "lookup", arguments: {}, output: "private" },
    ...msg("b"),
  ]
    .map((o) => "data: " + JSON.stringify(o) + "\n\n")
    .join("");
  const p = (await parseTiming(raw, await meta(raw, "req", [1, 2, 3, 4, 5, 555, 600, 610, 620]))).pauses!;
  assert.equal(p.peak, undefined);
  assert.equal(p.tools[0].high, 550);
  assert.equal(p.segments.length, 2);
  assert.equal(stageCheck(3, p, 5, 10).gap, "unknown");
});
test("19–20 · missing arrival only bounds intervals and revealing a line requires the original log", async () => {
  const raw = log();
  const r = await parseTiming(raw, await meta(raw, "req", [2, null, 302]));
  assert.equal(r.pauses?.peak, undefined);
  assert.equal(r.pauses?.unknown, 2);
  assert.deepEqual(
    r.pauses?.gaps.map((g) => [g.low, g.high]),
    [
      [0, 300],
      [0, 300],
    ],
  );
  assert.equal(await revealText(raw, r.digest, 2), '"left":');
  await assert.rejects(revealText(raw + "\n", r.digest, 2));
  const thought = JSON.stringify({ done: false, thinking: "hidden", response: "" });
  await assert.rejects(revealText(thought, await timingDigest(thought), 1));
  assert.doesNotMatch(JSON.stringify(r), /Secret|left/);
});
test("41–45 · save only explicit numeric limits and export reviewed counts", async () => {
  let value = "";
  const store = {
    getItem: () => value,
    setItem: (_: string, v: string) => {
      value = v;
    },
    removeItem: () => {
      value = "";
    },
  };
  const { runs } = await replaySample();
  const limits = [2000, 10000, 1000];
  reuseLimits("save", limits, store);
  assert.equal(value, "[2000,10000,1000]");
  assert.deepEqual(reuseLimits("restore", [], store), limits);
  const counts = JSON.parse(pauseCounts(runs, ...([2000, 1000] as const)));
  assert.deepEqual(counts, {
    format: "studio.pause-counts.v1",
    attempts: 2,
    firstUnknown: 0,
    gapUnknown: 0,
    gapOver: 1,
    fastThenStalled: 1,
  });
  value = '[0,0,0,"permission"]';
  assert.equal(reuseLimits("restore", [], store), undefined);
  value = "[0,-1,300]";
  assert.equal(reuseLimits("restore", [], store), undefined);
  reuseLimits("clear", [], store);
  assert.equal(value, "");
  assert.equal(
    reuseLimits("restore", [], {
      ...store,
      getItem() {
        throw Error("blocked");
      },
    }),
    undefined,
  );
});
test("46 · oversize and invalid UTF-8 rejected, bounded bulk and 2048-frame import", async () => {
  const huge = await readPiece(
    {
      size: 1048577,
      name: "test",
      arrayBuffer() {
        assert.fail("must not read");
      },
    },
    11,
  );
  assert.equal(huge.data.kind, "invalid");
  assert.equal(canRead(Array.from({ length: 17 }, () => ({ size: 1 }))), false);
  assert.equal(canRead(Array.from({ length: 5 }, () => ({ size: 1048576 }))), false);
  const bad = await readPiece(new File([new Uint8Array([255])], "test"), 12);
  assert.equal(bad.data.kind, "invalid");
  const raw = Array.from({ length: 2048 }, (_, i) =>
    JSON.stringify({ model: "m", response: "a", done: i === 2047 }),
  ).join("\n");
  const p = pairPieces([await piece(raw, 13), await piece(await meta(raw, "req", Array(2048).fill(2)), 14)]);
  assert.equal(p[0].pair?.timing.pauses?.simultaneous, 2047);
});

test("20 · never disclose or time data after an early Ollama terminal event", async () => {
  for (const flag of [{ truncated: true }, { refusal: true }, { error: "stop" }]) {
    const raw =
      JSON.stringify({ done: false, response: "end", ...flag }) +
      "\n" +
      JSON.stringify({ done: true, response: "another" });
    await assert.rejects(parseTiming(raw, await meta(raw, "req", [1, 2])));
    await assert.rejects(revealText(raw, await timingDigest(raw), 2));
  }
});
