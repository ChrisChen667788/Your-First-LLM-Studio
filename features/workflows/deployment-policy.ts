import type { WorkflowGraph } from "./graph-contract";

function scopes(graph: WorkflowGraph) {
  const permissions = new Map<string, string>();
  for (const node of graph.nodes) {
    if (node.kind === "tool" || node.kind === "retrieval" || node.sideEffect !== "none") {
      // Compare the complete configuration, but do not display private connector parameters.
      const name = `${node.id} · ${node.kind} · ${node.sideEffect}`;
      const config = Object.entries(node.config).sort(([a], [b]) => a.localeCompare(b));
      permissions.set(name, JSON.stringify([node.resumePolicy, config]));
    }
  }
  for (const artifact of graph.artifactInputs || []) {
    if (artifact.kind === "tool-policy" || artifact.kind === "knowledge-base") {
      permissions.set(`${artifact.id} · ${artifact.kind}`, artifact.digest);
    }
  }
  if (graph.runtimeProfile) {
    const { toolMode, target } = graph.runtimeProfile;
    permissions.set(`runtime · ${toolMode}`, target);
  }
  return permissions;
}

/** A switch must never silently increase connector scope or bypass the existing approval path. */
export function deploymentScopeDiff(from: WorkflowGraph, to: WorkflowGraph) {
  const before = scopes(from);
  const after = scopes(to);
  const changed = [...after.keys()].filter((key) => before.get(key) !== after.get(key));
  const removed = [...before.keys()].filter((key) => !after.has(key));
  const controls = (graph: WorkflowGraph) => JSON.stringify([
    graph.nodes.filter((node) => node.kind === "guard" || node.kind === "approval")
      .map((node) => [node.id, node.kind, node.config, node.resumePolicy]),
    graph.edges,
  ]);
  const pathChanged = (before.size > 0 || after.size > 0) && controls(from) !== controls(to);
  return { changed, removed, pathChanged, blocked: changed.length > 0 || pathChanged };
}
