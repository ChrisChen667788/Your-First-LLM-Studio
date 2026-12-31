import test from "node:test";
import assert from "node:assert/strict";
import { proposeSelection } from "@/features/benchmark/portable-selection";
import { createPortablePlan } from "@/features/benchmark/portable-sheet";
const plan = createPortablePlan(
  {
    scenario: "Trial",
    draft: null,
    at: null,
    tasks: [1, 2, 3].map((n) => ({
      prompt: "question " + n,
      source: "here",
      critical: n === 1,
      exact: true,
      fields: [{ key: "n", type: "number", value: "20" }],
    })),
  },
  [1, 3],
  "en",
  "case9972",
);
test("suggestions retain original positions, do not auto-increase the cap and reject foreign lines", () => {
  assert.equal(proposeSelection(plan, [1], [2], true, "both", 2), undefined);
  assert.equal(proposeSelection(plan, [1], [], true, "A", 1), undefined);
  const selected = [1];
  const p = proposeSelection(plan, selected, [3, 3], true, "both", 2)!;
  assert.deepEqual(p.lines, [1, 3]);
  assert.deepEqual(p.added, [3]);
  assert.equal(p.previous.total, 2);
  assert.equal(p.budget.total, 4);
  assert.equal(p.excess, 2);
  assert.deepEqual(selected, [1]);
  const b = proposeSelection(plan, [1], [3], false, "B", 1)!;
  assert.deepEqual(b.budget, { A: [], B: [3], total: 1 });
  assert.deepEqual(b.removed, [1]);
  assert.equal(b.excess, 0);
});
