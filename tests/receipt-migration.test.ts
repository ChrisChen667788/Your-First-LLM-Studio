import assert from "node:assert/strict";
import test from "node:test";
import { check, options } from "../scripts/local-device-check.mjs";
import { parseDeviceReceipt } from "../features/benchmark/device-receipt";
import { legacyCopy, rawV2 } from "../features/benchmark/receipt-migration";
import { forMigration, invalidForV1 } from "./fixtures/receipt-migration";
import { legacyLoad } from "./fixtures/device-insights";

function read(raw: unknown) {
  return parseDeviceReceipt(new File([JSON.stringify(raw)], "fixture.json"));
}
test("historical originals and unknown schemas cannot be upgraded by inventing new readings", async () => {
  const v1 = await read(legacyLoad());
  assert.match(v1.schema, /\.v1$/);
  await assert.rejects(legacyCopy(v1));
  await assert.rejects(legacyCopy({ ...v1, schema: "future" }));
});
test("v2 exports re-read as v1, keep the same attempt and drop only the three v2-only fields", async () => {
  const report = await read(forMigration());
  const source = structuredClone(report);
  const file = await legacyCopy(report);
  assert.deepEqual(report, source);
  assert.equal(file.name, "device-summary-" + source.runId + "-v1.json");
  const expected = structuredClone(report);
  expected.schema = legacyLoad().schema;
  delete expected.residency;
  for (const s of expected.stages) {
    delete s.pressureWindow;
    delete s.inFlightAtStop;
  }
  assert.deepEqual(await parseDeviceReceipt(file), expected);
  assert.deepEqual(JSON.parse(await file.text()), expected);
});
test("fail closed on v2-only stop positions and invalid fields, including ones destined for removal", async () => {
  const v2 = await read(invalidForV1());
  await assert.rejects(legacyCopy(v2));
  const invalid = forMigration();
  invalid.stages[0].inFlightAtStop = 999;
  await assert.rejects(legacyCopy(invalid));
  await assert.rejects(legacyCopy({ ...forMigration(), url: "private" }));
});
test("early stop on the CLI retains its reason and warmup status in the legacy output", async () => {
  const args = ["--model", "fixture", "--pressure-limit", "warning"];
  for (const flag of [[], ["--receipt-version", "1"]]) {
    const { summary } = await check(options([...args, ...flag])!, AbortSignal.abort(), () => ({
      sensor: "darwin-vm",
      level: "warning",
    }));
    const receipt = await read(summary);
    assert.equal(receipt.schema, flag.length ? legacyLoad().schema : rawV2);
    const v1 = flag.length ? receipt : await parseDeviceReceipt(await legacyCopy(receipt));
    assert.equal(v1.stopped, "memory-pressure");
    assert.deepEqual(v1.warmup, receipt.warmup);
    assert.equal(v1.stages.length, 0);
  }
  assert.throws(() => options([...args, "--receipt-version", "3"]));
});
