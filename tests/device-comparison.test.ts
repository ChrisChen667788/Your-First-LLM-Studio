import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { compareDevices } from "../features/benchmark/device-comparison";
import { evalDeviceGoals } from "../features/benchmark/device-goals";
import { parseDeviceReceipt, type Receipt } from "../features/benchmark/device-receipt";

const receipt = (key: "a" | "b") =>
  JSON.parse(readFileSync("docs/assets/verified-goals-2026-12-13/load-" + key + ".json", "utf8")) as Receipt;
const parse = (row: Receipt) => parseDeviceReceipt(new File([JSON.stringify(row)], "summary.json"));
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

test("conflicting hardware claims and missing pressure prevent suggesting a shared level", async () => {
  const a = await parse(receipt("a")), b = await parse(receipt("b"));
  b.controller.memoryGiB = 64;
  const same = compareDevices(a, b, "same");
  assert.equal(same.agreement, null);
  assert.match(same.gaps.join(), /芯片或内存/);
  assert.equal(same.rows.length, 3);
  assert.equal(compareDevices(a, b, "distinct").agreement, "differ");
  b.controller.chip = null;
  assert.equal(compareDevices(a, b, "distinct").agreement, null);
  b.pressure = { sensor: null, peak: null, missing: true, limit: "critical" };
  assert.equal(evalDeviceGoals(b).highestLevel, null);
  const incomplete = compareDevices(a, b);
  assert.equal(incomplete.agreement, null);
  assert.match(incomplete.gaps.join(), /压力/);
});

test("two failures at level one are not reported as agreement; invalid time ordering is rejected", async () => {
  const a = receipt("a"), b = receipt("b");
  for (const r of [a, b]) r.stages[0].firstVisibleP50Ms = r.stages[0].p50Ms!;
  for (const r of [a, b]) {
    r.recipe.goals!.firstP50Ms = 10;
    r.recipeSha256 = hash(r.recipe);
  }
  assert.equal(compareDevices(await parse(a), await parse(b)).agreement, "neither");
  a.stages[0].firstVisibleP50Ms = a.stages[0].p50Ms! + 1;
  await assert.rejects(parse(a));
});

test("same profile is not an identity, and shared levels survive reversal without hiding disagreements", async () => {
  const a = await parse(receipt("a")),
    b = await parse(receipt("b"));
  const view = compareDevices(a, b);
  assert.equal(view.hardware, "硬件配置相同，设备身份未知");
  assert.equal(view.agreement, "differ");
  assert.equal(view.differences.length, 1);
  const d = view.differences[0];
  assert.deepEqual([d.level, d.window, d.right.firstP50Ms], [4, 3, 265.521]);
  assert.equal(view.rows[2].second.first?.max, 265.521);
  assert.equal(view.rows[2].second.correctTimely, 24);
  assert.equal(compareDevices(b, a).differences[0].left.firstP50Ms, 265.521);
  assert.match(compareDevices(a, b, "same").hardware, /同机复测（自报）/);
  assert.match(compareDevices(a, b, "distinct").hardware, /两台设备（自报）/);
  const protocol = compareDevices(a, b, "protocol");
  assert.equal(protocol.agreement, null);
  assert.equal(protocol.rows.length, 0);
  assert.deepEqual(protocol.blocked, []);
});

test("protocol fixtures vary hardware and OS without claiming a second operator or attributing latency to hardware", async () => {
  const a = await parse(receipt("a"));
  const b = receipt("b");
  b.repeat = { originRunId: a.runId, restart: false };
  b.controller.platform = "linux";
  b.controller.release = "6.12.1";
  b.controller.arch = "x64";
  b.controller.chip = "AMD Ryzen 9";
  b.controller.memoryGiB = 64;
  b.modelHash = "f".repeat(64);
  b.stages.at(-1)!.firstVisibleP50Ms = 210;
  const view = compareDevices(a, await parse(b));
  assert.equal(view.hardware, "硬件配置不同");
  assert.equal(view.agreement, "agree");
  assert.equal(view.comparable, true);
  assert.match(view.warnings.join(), /操作系统.*架构.*别名/);
  assert.equal(view.originHint, "B 读取了 A 的配方。");
  assert.equal(compareDevices(b, a).originHint, "A 读取了 B 的配方。");
  b.controller.chip = null;
  b.controller.memoryGiB = 32;
  assert.match(compareDevices(a, await parse(b)).hardware, /硬件信息不全/);
});

test("duplicate, interrupted, remote, unknown, version and catalog conflicts cannot produce a common level", async () => {
  const a = await parse(receipt("a"));
  const cases: Array<[(r: Receipt) => void, RegExp]> = [
    [
      (r) => {
        r.runId = a.runId;
      },
      /重复/,
    ],
    [
      (r) => {
        r.stopped = "cancelled";
        r.stages.pop();
      },
      /中断.*窗口/,
    ],
    [
      (r) => {
        r.execution.source = "user-declared-remote";
      },
      /执行设备/,
    ],
    [
      (r) => {
        r.execution.source = "unknown";
      },
      /执行设备/,
    ],
    [
      (r) => {
        r.artifact = { status: "unknown" };
      },
      /缺少制品/,
    ],
    [
      (r) => {
        r.artifact = { status: "changed" };
      },
      /发生变化/,
    ],
    [
      (r) => {
        if (r.artifact?.status === "catalog-match") r.artifact.version = "0.32.0";
      },
      /版本不同/,
    ],
    [
      (r) => {
        if (r.artifact?.status === "catalog-match") r.artifact.quantization = "Q8_0";
      },
      /量化不同/,
    ],
    [
      (r) => {
        if (r.artifact?.status === "catalog-match") r.artifact.digest = "b".repeat(64);
      },
      /摘要或量化/,
    ],
    [
      (r) => {
        r.recipe.timeoutMs--;
        r.recipeSha256 = hash(r.recipe);
      },
      /请求超时/,
    ],
  ];
  for (const [change, reason] of cases) {
    const b = receipt("b");
    change(b);
    const view = compareDevices(a, await parse(b), "distinct");
    assert.match(view.blocked.join(), reason);
    assert.equal(view.comparable, false);
    assert.equal(view.rows.length, 0);
    assert.equal(view.agreement, null);
  }
});

test("missing timing and unattained concurrency stay unknown; totals preserve timely and correct denominators", async () => {
  const a = await parse(receipt("a")),
    b = receipt("b");
  const s = b.stages[0];
  s.firstVisibleCount--;
  s.correct = 6;
  s.timely = 7;
  s.correctTimely = 5;
  s.serviceGoodputRps = +(7000 / s.durationMs).toFixed(3);
  s.businessGoodputPerMin = +(300000 / s.durationMs).toFixed(3);
  const view = compareDevices(a, await parse(b));
  const row = view.rows[0].second;
  assert.deepEqual([row.planned, row.correct, row.timely, row.correctTimely], [24, 22, 23, 21]);
  assert.equal(row.first, null);
  assert.ok(row.elapsed);
  assert.equal(view.agreement, null);
  assert.match(view.gaps.join(), /首字/);
  s.firstVisibleCount++;
  b.stages[5].maxInFlight = 1;
  assert.match(compareDevices(a, await parse(b)).gaps.join(), /未达到计划在途数/);
  for (const r of [a, b]) {
    delete r.recipe.goals;
    r.recipeSha256 = hash(r.recipe);
  }
  const noTargets = compareDevices(await parse(a), await parse(b));
  assert.equal(noTargets.agreement, null);
  assert.match(noTargets.gaps.join(), /未设置目标/);
});

test("task checksum, scheduled windows, duplicates inside an object and missing windows are rechecked", async () => {
  const a = receipt("a");
  const duplicate = JSON.stringify(a).replace('"correct":', '"correct":0,"corr\\u0065ct":');
  await assert.rejects(parseDeviceReceipt(new File([duplicate], "duplicate.json")));
  const missing = structuredClone(a);
  missing.stages.pop();
  await assert.rejects(parse(missing));
  const wrong = structuredClone(a);
  wrong.stages[3].window = 2;
  await assert.rejects(parse(wrong));
  const timed = structuredClone(a);
  timed.recipe.rate = 2;
  timed.recipeSha256 = hash(timed.recipe);
  await assert.rejects(parse(timed));
  a.recipe.tasksSha256 = "f".repeat(64);
  a.recipeSha256 = hash(a.recipe);
  await assert.rejects(parse(a));
});
