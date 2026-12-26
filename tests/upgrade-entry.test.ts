import assert from "node:assert/strict";
import test from "node:test";
import { agentTargets } from "@/lib/agent/catalog";
import { candidateHint, readUpgradeEntry, resolveCandidate, upgradeHref } from "@/features/benchmark/upgrade-entry";
import { dispatchManifest, rebuildUpgradePlan } from "@/features/benchmark/upgrade-planner";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

const target = {
  ...agentTargets.find(t => t.execution === "local")!,
  id: "catalog-private", label: "Same name", artifactRevision: "rev1",
  sourcePath: "/Users/private-name/model", baseUrlDefault: "http://private-host:1234/v1",
  notes: ["private task"],
};

test("comparison entry links carry a bounded source and a local catalog hint, never raw model metadata", async () => {
  const pick = await candidateHint(target);
  assert.match(pick!, /^[0-9a-f]{64}$/);
  for (const from of ["models", "compare"]) {
    const entry = readUpgradeEntry(from, pick);
    const href = upgradeHref(entry, "abc", true);
    assert.match(href, /^\/benchmarks\/upgrade\?id=abc&reuse=1&from=(models|compare)&pick=[0-9a-f]{64}$/);
    assert.doesNotMatch(href, /private|Same name|task|rev1/);
    assert.equal(new URL(href, "http://localhost").searchParams.get("pick"), pick);
  }
  assert.equal(readUpgradeEntry(["models"], pick), undefined);
  assert.equal(readUpgradeEntry("https://example.com", pick), undefined);
  for (const value of [undefined, "", [pick], "x".repeat(64), "../catalog-private", pick + "\n"])
    assert.deepEqual(readUpgradeEntry("models", value), { from: "models" });
  assert.equal(upgradeHref(undefined, "abc", true), "/benchmarks/upgrade?id=abc&reuse=1");
});

test("resolve only one observed local target, rejecting renamed IDs, changed revisions, duplicate IDs and remote lanes", async () => {
  const pick = await candidateHint(target);
  const another = { ...target, id: "other" };
  assert.equal(await resolveCandidate([another, target], pick), target);
  assert.equal(await resolveCandidate([target], undefined), undefined);
  assert.equal(await resolveCandidate([target, { ...target, label:"copy" }], pick), undefined);
  assert.equal(await candidateHint({ ...target, execution:"remote" }), undefined);
  for (const changed of [another, { ...target, artifactRevision:"rev2" }, { ...target, execution:"remote" as const },
    { ...target, baseUrlDefault:"http://127.0.0.1:2345/v1" }, { ...target, adapterDigest:"adapter" },
    { ...target, quantizationLabel:"Q8" }, { ...target, runtimeFingerprint:"changed" }])
    assert.equal(await resolveCandidate([changed], pick), undefined);
});

test("freeze retains only the entry source, bound to the manifest and independent of historical baseline selection", () => {
  const { log } = upgradeReportFixture(1);
  const input = {
    pack: { label:"Meeting", cases:log.personalCaseSnapshot }, baselineId:"B", candidateId:"C",
    mode:"quick", subset:"all", holdoutPercent:0, seed:"test", rounds:1, budget:{ kind:"calls", calls:2 },
  };
  const original = rebuildUpgradePlan({ input });
  const bytes = (plan: typeof original) => dispatchManifest(plan, {}, {}, ["b","c"]);
  assert.equal(Object.hasOwn(original.input, "entrySource"), false);
  for (const entrySource of ["models","compare","history"]) {
    const plan = rebuildUpgradePlan({input: { ...input, entrySource, pick:"should-not-persist" }});
    assert.deepEqual(plan.input, { ...original.input, entrySource });
    assert.deepEqual(rebuildUpgradePlan(plan), plan);
    assert.notEqual(bytes(plan), bytes(original));
  }
  assert.throws(() => rebuildUpgradePlan({input:{ ...input, entrySource:"invalid" }}), /入口/);
});
