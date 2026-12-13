import { createHash } from "node:crypto";
import type { AgentBenchmarkSample } from "@/lib/agent/types";
import { MATH_VERIFY_SOURCE_REVISION } from "./math-evaluator-port";
import { MATH500_QUALIFIED_DATASET_ID } from "./qualification-contracts";
import type { PlannedSampleTask } from "./run-plan";

export function math500Prompt(problem: string) {
  return `${problem}\n\nSolve concisely. End with exactly one final line in the form \\boxed{...}.`;
}

// Store what was submitted, not a reconstruction from whichever snapshot is installed later.
export function math500Binding(itemId: string, prompt: string, gold: string) {
  const revision = MATH_VERIFY_SOURCE_REVISION;
  const sha256 = createHash("sha256").update(JSON.stringify([itemId, prompt, gold, revision])).digest("hex");
  return { prompt, gold, revision, sha256 };
}

export function captureMath500Binding(task: PlannedSampleTask): Pick<AgentBenchmarkSample, "math500Binding"> {
  if (task.workloadId !== MATH500_QUALIFIED_DATASET_ID || task.evaluator?.kind !== "math-equivalence") return {};
  return { math500Binding: math500Binding(task.itemId, task.prompt, task.evaluator.gold) };
}
