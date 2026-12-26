import assert from "node:assert/strict";
import test from "node:test";
import { workflowCondition, workflowLabel, workflowTerm } from "@/features/workflows/workflow-copy";
import { adjacentNode, connectNodes, NODE_HEIGHT, NODE_WIDTH } from "@/features/workflows/canvas-geometry";

test("graph connections use the facing ports when the flow changes direction", () => {
  const origin = { x: 30, y: 40 };
  const left = connectNodes({ x: 300, y: 40 }, origin);
  const down = connectNodes(origin, { x: 30, y: 250 });
  const up = connectNodes({ x: 30, y: 250 }, origin);
  assert.equal(left.rotation, 180);
  assert.ok(left.x1 > left.x2 && left.x2 > origin.x + NODE_WIDTH);
  assert.equal(down.rotation, 90);
  assert.ok(down.y1 > origin.y + NODE_HEIGHT && down.y2 > down.y1);
  assert.equal(up.rotation, -90);
  assert.ok(up.y1 > up.y2 && up.y2 > origin.y + NODE_HEIGHT);
});

test("workflow keyboard navigation tracks position instead of array order", () => {
  const points = [
    { x: 0, y: 0 },
    { x: 240, y: 0 },
    { x: 240, y: 150 },
    { x: 0, y: 150 },
  ];
  assert.equal(adjacentNode(points, 1, "ArrowDown"), 2);
  assert.equal(adjacentNode(points, 2, "ArrowLeft"), 3);
  assert.equal(adjacentNode(points, 3, "ArrowUp"), 0);
  assert.equal(adjacentNode(points, 2, "ArrowRight"), -1);
});

test("workflow display terms stay separate from user-defined labels and conditions", () => {
  assert.equal(workflowTerm("manual-review", true), "Manual review");
  assert.equal(workflowTerm("manual-review", false), "人工复核");
  assert.equal(workflowTerm("evidence-needed", true), "Unverified");
  assert.equal(workflowCondition("protected_tool_requested", true), "Approval required");
  assert.equal(workflowCondition("approved", false), "已批准");
  assert.equal(workflowCondition("read", false), "read");
  assert.equal(workflowLabel("manual-review", true), "manual-review");
  assert.equal(workflowLabel("failed", false), "failed");
  assert.equal(workflowLabel("Review protected action", false), "审批操作");
  assert.equal(workflowTerm("__proto__", true), "__proto__");
});
