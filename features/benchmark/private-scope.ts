import type { AgentTarget, BenchmarkPersonalCase } from "@/lib/agent/types";
import type { UpgradePlan, UpgradePack } from "./upgrade-planner";

// Chat exports from 5.14 predate the explicit flag. Keep the restriction even
// on restored tasks whose turn ID is the only remaining provenance.
export function privateTurn(row: Pick<BenchmarkPersonalCase,"caseId">) {
  return /^chat-\d+-\d+$/.test(row.caseId);
}
export function restrictedTask(row: Pick<BenchmarkPersonalCase,"caseId"|"localOnly">) {
  return row.localOnly === true || privateTurn(row);
}
export function localBatch(plan: UpgradePlan) {
  return plan.input.pack.cases.some(restrictedTask) || plan.population.some(restrictedTask) || plan.selected.some(restrictedTask);
}

const remoteName = /(?:^|[-:/.])(?:cloud|remote)(?:$|[-:/.])/i;
export function privateRoute(t: AgentTarget | undefined, url: string, model: string) {
  if (!t || t.execution !== "local" || !model || remoteName.test(model)) return "unknown";
  if (t.runtimeOwnership === "user-managed") {
    if (url.replace(/\/$/,"") === "http://127.0.0.1:11434/v1" &&
        (t as AgentTarget & {catalogService?: string}).catalogService === "ollama" &&
        /^[a-f0-9]{64}$/.test(t.artifactRevision ?? "") && t.modelDefault === model)
      return "ollama";
  } else if (url.replace(/\/$/,"") === "http://127.0.0.1:4000/v1" &&
             t.sourcePath && t.artifactRevision && t.runtimeFingerprint &&
             (!t.adapterId || t.adapterDigest)) return "mlx";
  try {
    return ["localhost","127.0.0.1","[::1]"].includes(new URL(url).hostname) ? "unknown" : "network";
  } catch { return "unknown"; }
}
export function permittedRoute(route: ReturnType<typeof privateRoute>) {
  return route === "ollama" || route === "mlx";
}

export function publicSelection(pack: UpgradePack) {
  const cases = pack.cases.filter(row=>row.choiceRule && !restrictedTask(row));
  return cases.length ? { ...pack, cases } : null;
}
