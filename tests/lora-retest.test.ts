import test from "node:test";
import assert from "node:assert/strict";
import { inspectLoraRetest, readLoraJson, type LoraReceipt } from "@/features/finetune/lora-retest";
import { runLoraRetest } from "@/features/finetune/lora-retest-service";

const sha = "a".repeat(64);
const answer = (seed: number | null, text = '{"refund":110}') => ({
  effectiveSeed: seed,
  ms: 100,
  text,
  peakBytes: 500,
  finish: "stop" as const,
});
function fixture(n = 3): LoraReceipt {
  const cases = Array.from({ length: n }, (_, i) => ({
    id: String(i),
    source: "group-" + i,
    material: "退款记录" + i,
    instruction: "输出退款金额",
    expected: { refund: 110 },
  }));
  const seeds = [17, 43, 91];
  return {
    schema: "studio.lora-retest.v1",
    baseSha256: sha,
    adapterSha256: sha,
    checkpointSha256: sha,
    templateSha256: sha,
    baseRevision: "rev",
    bits: 4,
    mounted: 32,
    mode: "standard",
    mlxLm: "0.31.3",
    limit: 80,
    temperature: 0.3,
    audit: { train: 11, validation: 1, dataSha256: sha, overlap: [], custom: false },
    sentinel: { prompt: "白鹭", before: answer(null, "白鹭"), after: answer(null, "白鹭"), remaining: 0 },
    cost: { loadMs: 200, mountMs: 10, unloadMs: 2 },
    cases,
    seeds,
    rows: cases.flatMap((c) =>
      seeds.map((seed) => ({ id: c.id, seed, baseline: answer(seed), candidate: answer(seed) })),
    ),
  };
}

test("planned cells survive one-sided absence, unknown or mismatched effective seeds, and truncation", () => {
  const full = inspectLoraRetest(fixture());
  assert.deepEqual([full.verified, full.expected, full.sources], [9, 9, 3]);
  for (const option of ["missing", "absent", "unknown", "mismatch", "truncated"]) {
    const d = fixture();
    const sample = d.rows[0];
    if (option === "missing") d.rows.shift();
    if (option === "absent") delete sample.candidate;
    if (option === "unknown") sample.baseline!.effectiveSeed = null;
    if (option === "mismatch") sample.candidate!.effectiveSeed = 43;
    if (option === "truncated") sample.candidate!.finish = "length";
    const report = inspectLoraRetest(d);
    assert.deepEqual([report.verified, report.expected, report.sources], [8, 9, 3], option);
    assert.deepEqual(report.missing, [{ id: "0", seed: 17 }]);
    assert.equal(report.verdict, "unverified");
  }
  const duplicate = fixture();
  duplicate.rows[0] = duplicate.rows[1];
  assert.throws(() => inspectLoraRetest(duplicate), /重复/);
  const repeated = fixture();
  repeated.cases[0].material = "退款记录 １";
  assert.throws(() => inspectLoraRetest(repeated), /去重/);
});

test("4/4 parse and 3/4 exact per seed remain unchanged. Wrong types and code fences never count as confirmed values", () => {
  const d = fixture(4);
  for (const row of d.rows.slice(0, 3)) row.baseline!.text = row.candidate!.text = '{"refund":10}';
  const result = inspectLoraRetest(d);
  assert.equal(result.verdict, "no-gain");
  for (const seed of d.seeds) {
    const round = result.planned.filter((r) => r.seed === seed);
    for (const side of ["baseline", "candidate"] as const) {
      assert.equal(round.filter((r) => r[side]?.parse).length, 4);
      assert.equal(round.filter((r) => r[side]?.value).length, 3);
    }
  }
  d.rows[0].candidate!.text = '{"refund":"110"}';
  d.rows[1].candidate!.text = '```json\n{"refund":110}\n```';
  const mixed = inspectLoraRetest(d);
  assert.equal(mixed.candidate.parse, 11);
  assert.equal(mixed.candidate.types, 10);
  assert.equal(mixed.candidate.unknownValue, 2);
  assert.equal(mixed.candidate.strict, 9);
  assert.equal(mixed.verdict, "no-gain");
});

test("source reuse, unverifiable deployment and failed unload block observed gains even with a speedup", () => {
  const d = fixture();
  d.rows[0].baseline!.text = '{"refund":10}';
  d.rows[1].candidate!.peakBytes = null;
  for (const r of d.rows) r.candidate!.ms = 8;
  const full = inspectLoraRetest(d);
  assert.equal(full.verdict, "observed");
  assert.equal(full.candidate.peakBytes, null);
  assert.equal(full.candidate.medianMs, 8);
  for (const defect of ["custom", "overlap", "single", "mount", "bits", "answer", "layers", "deterministic"]) {
    const changed = structuredClone(d);
    if (defect === "custom") changed.audit.custom = true;
    if (defect === "overlap") changed.audit.overlap.push("1");
    if (defect === "single")
      changed.cases.forEach((t) => {
        t.source = "family";
      });
    if (defect === "mount") changed.mounted = 0;
    if (defect === "bits") changed.bits = null;
    if (defect === "answer") changed.sentinel.after.text = "乌鸦";
    if (defect === "layers") changed.sentinel.remaining = 1;
    if (defect === "deterministic") changed.temperature = 0;
    assert.equal(inspectLoraRetest(changed).verdict, "unverified", defect);
  }
  d.rows[8].candidate!.text = '{"refund":10}';
  assert.equal(inspectLoraRetest(d).verdict, "regression");
});

test("browser submits stored job IDs only, never model paths or unbounded test plans", async () => {
  const body = { action: "retest-lora", id: "ft-job-test", step: 3 };
  for (const input of [
    { ...body, adapter: "x" },
    { ...body, step: -1 },
    { ...body, cases: fixture(21).cases },
  ])
    await assert.rejects(runLoraRetest(input, new AbortController().signal), /请选择/);
});

test("report unchanged text separately and group opposing seed outcomes by source", () => {
  const d = fixture();
  assert.equal(inspectLoraRetest(d).unchanged, 9);
  d.rows[0].baseline!.text = '{"refund":10}';
  d.rows[1].candidate!.text = '{"refund":10}';
  d.rows[3].baseline!.text = '{"refund":10}';
  d.rows[4].baseline!.text = '{"refund":10}';
  const result = inspectLoraRetest(d);
  assert.equal(result.unchanged, 5);
  assert.deepEqual(result.bySource, { improved: 1, regressed: 0, mixed: 1 });
  assert.equal(result.verdict, "regression");
});

test("v2 requires tensors, distinct rendered inputs and same-seed rollback scores across all rounds", () => {
  const d = fixture();
  d.schema = "studio.lora-retest.v2";
  d.restoration = {
    before: sha,
    after: sha,
    trainSeed: 42,
    inputs: Object.fromEntries(d.cases.map((c) => [c.id, c.id.repeat(64)])),
  };
  for (const r of d.rows) r.rollback = answer(r.seed, '{ "refund": 110 }');
  const full = inspectLoraRetest(d);
  assert.equal(full.restored, true);
  assert.deepEqual(
    full.coverage.map((c) => c.stable),
    [3, 3, 3],
  );
  for (const gap of ["missing", "weights", "grade", "seed", "digest", "duplicate", "truncated"]) {
    const bad = structuredClone(d);
    const proof = bad.restoration!;
    if (gap === "missing") delete bad.rows[1].rollback;
    if (gap === "weights") proof.after = "c".repeat(64);
    if (gap === "grade") bad.rows[2].rollback!.text = '{"refund":10}';
    if (gap === "seed") bad.rows[0].rollback!.effectiveSeed = 43;
    if (gap === "digest") delete proof.inputs["0"];
    if (gap === "duplicate") proof.inputs["0"] = proof.inputs["1"];
    if (gap === "truncated") bad.rows[2].rollback!.finish = "length";
    const result = inspectLoraRetest(bad);
    assert.equal(result.restored, false, gap);
    assert.equal(result.verdict, "unverified", gap);
  }
});

function detailedReceipt() {
  const d = fixture();
  d.schema = "studio.lora-retest.v2";
  const inputs = Object.fromEntries(d.cases.map((c) => [c.id, c.id.repeat(64)]));
  d.restoration = { before: sha, after: sha, trainSeed: 43, inputs };
  const decode = (inputSha256: string, temperature: number) => ({
    inputSha256,
    temperature,
    limit: d.limit,
    promptTokens: 10,
    outputTokens: 7,
  });
  for (const record of [d.sentinel.before, d.sentinel.after]) record.decode = decode("f".repeat(64), 0);
  for (const r of d.rows) {
    r.rollback = answer(r.seed, '{ "refund": 110 }');
    for (const call of [r.baseline!, r.candidate!, r.rollback]) call.decode = decode(inputs[r.id], d.temperature);
  }
  return d;
}
test("v2 validates every recorded prompt digest and token budget, including the sentinel", () => {
  const d = detailedReceipt();
  const full = inspectLoraRetest(d);
  assert(full.decodeVerified && full.restored);
  assert.equal(full.verified, 9);
  assert.equal(full.coverage[0].exact, 0);
  for (const drift of ["temperature", "limit", "input", "promptTokens", "outputTokens", "absent", "sentinel"]) {
    const bad = structuredClone(d);
    const candidate = bad.rows[1].candidate!;
    if (drift === "temperature") candidate.decode!.temperature = 1;
    if (drift === "limit") candidate.decode!.limit++;
    if (drift === "input") candidate.decode!.inputSha256 = "d".repeat(64);
    if (drift === "promptTokens") candidate.decode!.promptTokens++;
    if (drift === "outputTokens") candidate.decode!.outputTokens = 90;
    if (drift === "absent") delete candidate.decode;
    if (drift === "sentinel") bad.sentinel.after.decode!.inputSha256 = sha;
    const result = inspectLoraRetest(bad);
    assert.equal(result.decodeVerified, false, drift);
    assert.equal(result.verdict, "unverified", drift);
    assert.equal(result.verified, drift === "sentinel" ? 9 : 8, drift);
  }
});
test("rollback cannot equate a factual error and a parse error just because neither passed", () => {
  const d = detailedReceipt();
  d.rows[0].baseline!.text = '{"refund":5}';
  d.rows[0].rollback!.text = "not JSON";
  const result = inspectLoraRetest(d);
  assert.equal(result.restored, false);
  assert.equal(result.rollback[0].stable, false);
  assert.equal(result.verdict, "unverified");
  d.temperature = 0;
  for (const r of d.rows)
    for (const call of [r.baseline!, r.candidate!, r.rollback!]) call.decode!.temperature = 0;
  assert(inspectLoraRetest(d).rollback.every((row) => !row.measured));
});
test("translations count once and any overlap excludes the complete source group", () => {
  const d = detailedReceipt();
  d.cases[1].originalSourceGroupId = " GROUP-０ ";
  assert.equal(inspectLoraRetest(d).sources, 2);
  d.audit.overlap = ["1"];
  d.rows[0].baseline!.text = '{"refund":10}';
  const result = inspectLoraRetest(d);
  assert.equal(result.sources, 1);
  assert.equal(result.bySource.improved, 0);
  assert.deepEqual(
    result.coverage.map((c) => c.sources),
    [1, 1, 1],
  );
  assert.equal(result.verdict, "unverified");
  assert(result.planned.slice(0, 6).every((row) => !row.independent));
  d.audit.overlap = ["other"];
  assert.throws(() => inspectLoraRetest(d), /题号/);
  assert.throws(() => readLoraJson('{"notes":[{"seed":17,"seed":43}]}'), /重复/);
});

test("6.13 multilingual filters retain translated lineage and distinguish compliance from value corrections", async ()=>{
  const {loraSignals}=await import("@/features/finetune/lora-signals");
  const d=detailedReceipt();
  d.cases[0].language="zh-CN";
  d.cases[1].language="ja";
  d.cases[1].originalSourceGroupId=d.cases[0].source;
  d.rows[0].baseline!.text=d.rows[0].rollback!.text="I cannot extract the field.";
  d.rows[1].baseline!.text=d.rows[1].rollback!.text='{"refund":100}';
  d.rows[3].candidate!.text='{"refund":99}';
  d.rows[6].candidate!.text="no result";
  const report=inspectLoraRetest(d);
  const {matches,summary}=loraSignals(report);
  assert.deepEqual([summary.sources,summary.comparableSources,summary.mixed],[2,0,1]);
  assert.deepEqual([summary.eligible,summary.comparable,summary.unknown],[9,7,2]);
  assert.deepEqual([summary.rescued,summary.damaged,summary.gain,summary.loss],[1,1,1,1]);
  assert.deepEqual(matches("mixed"),[0,1,2,3,4,5]);
  assert.deepEqual(matches("gain"),[1]);
  assert.deepEqual(matches("loss"),[3]);
  assert.deepEqual(loraSignals(report,"").matches("damaged"),[6]);
  assert.equal(loraSignals(report,"ja").summary.regressed,1);
  assert.equal(loraSignals(report,"zh-CN").summary.improved,0);
  assert.doesNotMatch(JSON.stringify(summary),/refund|ja|zh-CN|group-|sha256|seed/i);
  d.audit.overlap=["1"];
  const excluded=loraSignals(inspectLoraRetest(d));
  assert.equal(excluded.summary.gain,0);
  assert.equal(excluded.summary.loss,0);
  assert.equal(excluded.summary.overlap,6);
  assert.equal(loraSignals(inspectLoraRetest(fixture())).summary.restored,null);
});

test("6.14 changing an incorrect value after unload blocks a restored verdict even with matching grades",async()=>{
  const {loraSignals}=await import("@/features/finetune/lora-signals");
  const d=detailedReceipt();
  d.rows[2].baseline!.text='{"refund":20}';
  d.rows[2].rollback!.text='{"refund":30}';
  const report=inspectLoraRetest(d);
  assert.equal(report.rollback[2].stable,true);
  assert.equal(report.rollback[2].sameValue,false);
  assert.equal(report.restored,false);
  assert.equal(report.verdict,"unverified");
  assert.deepEqual(loraSignals(report).matches("drift"),[2]);
});
