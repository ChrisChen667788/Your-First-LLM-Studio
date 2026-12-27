import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { options, check } from "../scripts/local-device-check.mjs";
import { parseDeviceReceipt, portableRecipe } from "@/features/benchmark/device-receipt";
import { pressureReader } from "@/features/benchmark/device-pressure";
import {
  assess,
  reading,
  remaining,
  prepareRetry,
  repeatBudget,
  blocksQuickRetry,
  freshnessMs,
} from "@/features/benchmark/pressure-recheck";
import { DEVICE_PRESSURE_API_PATH } from "@/features/benchmark/contracts";

test("3.42 · pressure reads require a local device opt-in and cannot prepare, start or stop a test", async (t) => {
  const names = ["FIRST_LLM_WEB_HOST", "FIRST_LLM_DEVICE_CHECK", "FIRST_LLM_OPERATOR_TOKEN"];
  const saved = names.map((key) => process.env[key]);
  t.after(() =>
    names.forEach((key, i) => {
      if (saved[i] === undefined) delete process.env[key];
      else process.env[key] = saved[i];
    }),
  );
  delete process.env.FIRST_LLM_OPERATOR_TOKEN;
  delete process.env.FIRST_LLM_DEVICE_CHECK;
  process.env.FIRST_LLM_WEB_HOST = "127.0.0.1";
  let sensor: number = 0;
  const read = pressureReader(() => {
    ++sensor;
    if (sensor === 2) return null;
    if (sensor === 3) throw Error("secret");
    if (sensor === 4) return { sensor: "unknown", level: "normal" };
    return { sensor: "darwin-vm", level: "warning", private: "secret" };
  });
  const host = "127.0.0.1:3022";
  const request = (headers: Record<string, string> = {}, body?: string, signal?: AbortSignal) =>
    read(
      new Request("http://" + host + DEVICE_PRESSURE_API_PATH, {
        method: "POST",
        body,
        signal,
        headers: {
          host,
          origin: "http://" + host,
          "sec-fetch-site": "same-origin",
          "x-studio-lab": "device-check",
          "x-device-action": "pressure",
          ...headers,
        },
      }),
    );
  assert.equal((await request()).status, 403);
  process.env.FIRST_LLM_DEVICE_CHECK = "1";
  for (const headers of [
    { "x-device-ticket": "wrong" },
    { "x-device-confirm": "local-ollama" },
    { "x-forwarded-host": "outside.example" },
    { "x-forwarded-for": "192.0.2.4" },
    { origin: "https://example.com" },
    { "sec-fetch-site": "cross-site" },
  ] as Record<string, string>[]) {
    assert.equal((await request(headers)).status, 403);
  }
  for (const action of ["start", "stop", "prepare", "available", ""])
    assert.equal((await request({ "x-device-action": action })).status, 403);
  assert.equal((await request({}, "{}")).status, 403);
  assert.equal((await request({}, undefined, AbortSignal.abort())).status, 403);
  process.env.FIRST_LLM_OPERATOR_TOKEN = "fixture";
  assert.equal((await request()).status, 403);
  delete process.env.FIRST_LLM_OPERATOR_TOKEN;
  assert.equal(sensor, 0);
  const data = await request();
  assert.equal(data.status, 200);
  assert.match(data.headers.get("cache-control")!, /no-store/);
  const value = await data.json();
  assert.ok(Number.isSafeInteger(value.at));
  assert.deepEqual(value, { at: value.at, level: "warning", sensor: "darwin-vm" });
  for (let i = 0; i < 3; i++) {
    const failure = await request();
    assert.equal(failure.status, 503);
    assert.deepEqual(await failure.json(), { unavailable: true });
  }
});

test("3.42 · sensor and clock validation prevents stale, mixed or replayed samples from opening a retry", () => {
  const base = { level: "normal", sensor: "darwin-vm", at: 100000 };
  const samples = [0, 1, 2].map((i) =>
    reading({ ...base, at: base.at + i * 1000 }, base.at + i * 1000, 5000 + i * 1000)!,
  );
  for (const invalid of [
    { ...base, at: 101000 },
    { ...base, at: "0" },
    { ...base, at: -1 },
    { ...base, level: "NORMAL" },
    null,
    { ...base, sensor: "" },
  ])
    assert.equal(reading(invalid, base.at, 5000), null);
  assert.equal(assess([], 102000, 7000), "missing");
  assert.equal(assess(samples.slice(0, 2), 102000, 7000), "single");
  assert.equal(assess(samples, 102000, 7000), "stable");
  assert.equal(assess([...samples, { ...samples[2], level: "warning" }], 102000, 7000), "warning");
  assert.equal(assess([...samples, { ...samples[2], level: "critical" }], 102000, 7000), "warning");
  assert.equal(assess([...samples, samples[2]], 102000, 7000), "inconsistent");
  assert.equal(
    assess([samples[0], samples[1], { ...samples[2], sensor: "available-ratio" }], 102000, 7000),
    "inconsistent",
  );
  assert.equal(assess(samples, 99999, 7000), "stale");
  assert.equal(assess(samples, 102000, 5000 + freshnessMs), "stale");
  assert.equal(assess(samples, base.at + freshnessMs, 7000), "stale");
  assert.equal(remaining(samples[0], base.at + freshnessMs - 1, 5001), 1);
});

for (const workload of ["short", "mixed", "control"])
  test(
    "3.46 · " +
      workload +
      " retries keep source identity and grading rules, use isolated filenames, and load in the CLI",
    async (t) => {
      const dir = mkdtempSync(join(tmpdir(), "studio-recheck-"));
      t.after(() => rmSync(dir, { recursive: true, force: true }));
      const cfg = options([
        "--model",
        "fixture",
        "--api",
        workload === "control" ? "openai" : "ollama",
        "--language",
        "ja",
        "--workload",
        workload,
        "--levels",
        "1,2",
        "--requests",
        "8",
        "--windows",
        "2",
        "--rate",
        "1",
        "--pressure-limit",
        "warning",
        "--min-goodput",
        "50",
        "--max-miss-pct",
        "10",
        "--deadline-ms",
        "2500",
        "--timeout-ms",
        "10000",
      ])!;
      const { summary } = await check(cfg, AbortSignal.abort(), () => ({ sensor: "darwin-vm", level: "warning" }));
      const r = await parseDeviceReceipt(new File([JSON.stringify(summary)], "r.json"));
      assert.equal(r.stopped, "memory-pressure");
      assert.ok(blocksQuickRetry(r));
      const size = workload === "mixed" ? 2 : workload === "short" ? 1 : 4;
      assert.deepEqual(repeatBudget(r), { original: 49, short: size + 1, reduced: true, requests: size });
      const before = JSON.stringify(r);
      const original = await prepareRetry(r, "original");
      const reduced = await prepareRetry(r, "short");
      assert.notEqual(original.id, reduced.id);
      assert.notEqual(original.id, r.runId);
      assert.deepEqual(original.plan, portableRecipe(r));
      assert.equal(reduced.plan.tasks.length, size + 1);
      assert.deepEqual(reduced.plan.recipe.levels, [1]);
      assert.equal(reduced.plan.recipe.rate, null);
      assert.equal(reduced.plan.recipe.pressureLimit, "warning");
      assert.notEqual(reduced.plan.recipeSha256, original.plan.recipeSha256);
      for (const p of [original, reduced]) {
        assert.ok(p.command.includes(p.file) && p.command.includes(p.output));
        assert.ok(!p.command.includes(r.runId));
        assert.ok(!JSON.stringify(p.plan).includes(r.modelHash));
        const file = join(dir, p.file);
        writeFileSync(file, JSON.stringify(p.plan), { flag: "wx" });
        const args = p.command
          .split(" ")
          .slice(2)
          .map((v) => (v === p.file ? file : v));
        const rebound = options(args)!;
        assert.equal(rebound.recipe.id, cfg.recipe.id);
        assert.equal(rebound.recipe.timing, cfg.recipe.timing);
        assert.equal(rebound.recipe.deadlineMs, cfg.recipe.deadlineMs);
        assert.equal(rebound.recipe.timeoutMs, cfg.recipe.timeoutMs);
        assert.equal(rebound.recipe.inputLanguage, "ja");
        assert.deepEqual(rebound.recipe.goals, cfg.recipe.goals);
        assert.deepEqual(rebound.recipe, p.plan.recipe);
        assert.equal(p.plan.originRunId, r.runId);
        assert.equal(p.plan.restart, true);
      }
      assert.equal(JSON.stringify(r), before);
      assert.equal(repeatBudget({ ...r, recipe: reduced.plan.recipe }).reduced, false);
      await assert.rejects(prepareRetry({ ...r, recipe: reduced.plan.recipe }, "short"));
      await assert.rejects(prepareRetry({ ...r, stopped: "artifact-mismatch" }, "original"));
      await assert.rejects(prepareRetry({ ...r, stopped: null }, "short"));
      await assert.rejects(prepareRetry({ ...r, artifact: { status: "changed" } }, "short"));
    },
  );
