import test from "node:test";
import assert from "node:assert/strict";
import { APP_LOCALES } from "../lib/i18n";
import { workflowLabel, workflowText, workflowTerm, workflowCondition } from "../features/workflows/workflow-copy";
import { getCompareWorkbenchCopy } from "../features/compare/workbench-copy";

test("workflow errors retain opaque node IDs, and user labels never get translated as statuses", () => {
  const labels = new Set<string>();
  for (const language of APP_LOCALES) {
    const label = workflowText("Node my-node.42 requires a label.", language);
    assert.ok(label.includes("my-node.42"));
    labels.add(label);
    assert.equal(workflowLabel("running", language), "running");
    assert.equal(workflowCondition("my_custom_condition", language), "my_custom_condition");
    assert.equal(workflowText("Raw trace / 例外", language), "Raw trace / 例外");
    assert.equal(workflowTerm("constructor", language), "constructor");
    assert.equal(typeof workflowTerm("external", language), "string");
    assert.equal(typeof workflowLabel("User prompt", language), "string");
  }
  assert.equal(labels.size, APP_LOCALES.length);
});

test("the comparison picker and failure actions have native copy in every locale", () => {
  const copies = APP_LOCALES.map(getCompareWorkbenchCopy);
  assert.equal(new Set(copies.map(copy => copy.runCompare)).size, APP_LOCALES.length);
  for (const copy of copies) {
    assert.ok(copy.compareManualRecoveryConfirmHint.includes("5"));
    assert.ok(copy.benchmarkPromptPreviewHint.includes("/api/benchmarks"));
  }
  assert.deepEqual(getCompareWorkbenchCopy("en-GB"), getCompareWorkbenchCopy("en"));
});
