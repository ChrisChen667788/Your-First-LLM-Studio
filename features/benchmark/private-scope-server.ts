import { privateLoopback } from "@/features/runtime/private-loopback";
import { verifyPrivateFiles } from "./private-artifact";
import { reportsRemote } from "@/features/runtime/remote-flags";
import { createHash } from "node:crypto";
import { modelReferenceDigest } from "@/lib/agent/model-reference";
import type { ResolvedTarget } from "@/lib/agent/types";
import { getEvaluationTarget, resolveEvaluationTarget } from "./evaluation-targets";
import { benchmarkModelIdentity } from "./model-identity";
import { localBatch, permittedRoute, privateRoute } from "./private-scope";
import { checkTrialTarget, localTrialCatalog, type TrialRead } from "./trial-catalog";
import type { UpgradeSession } from "./upgrade-session";

type Frozen = Pick<UpgradeSession,"plan"|"identities"|"settings">;
function block(): never {
  throw new Error("LOCAL_SCOPE_BLOCKED");
}
function resolve(id: string, row: Frozen) {
  const t = getEvaluationTarget(id);
  if (!t) return block();
  return resolveEvaluationTarget(t,row.settings.thinkingMode);
}
function key(t: ResolvedTarget, row: Frozen, index: number) {
  const route = privateRoute(t,t.resolvedBaseUrl,t.resolvedModel);
  const variant = benchmarkModelIdentity(t,row.settings.contextWindow,row.settings.thinkingMode).variantKey;
  if (!permittedRoute(route) || row.identities[index]?.variantKey !== variant) block();
  return [route,variant,t.runtimeFingerprint ?? null];
}

// The consent binds both targets. A changed service invalidates the whole batch.
export function localBinding(row: Frozen, confirmed: unknown) {
  if (!localBatch(row.plan)) return undefined;
  if (confirmed !== true || row.settings.lengthChecks !== undefined) block();
  const keys = [row.plan.baselineId,row.plan.candidateId].map((id,i)=>key(resolve(id,row),row,i));
  return createHash("sha256").update(JSON.stringify([keys,row.plan.manifestDigest])).digest("hex");
}

export async function verifyPrivateRuntime(t: ResolvedTarget, read?: TrialRead, transport = privateLoopback) {
  const route = privateRoute(t,t.resolvedBaseUrl,t.resolvedModel);
  const signal = AbortSignal.timeout(6000);
  try {
    if (route === "ollama") {
      const {targets} = await localTrialCatalog(signal,read);
      const m = targets.find(v=>v.name === t.resolvedModel && v.digest === t.artifactRevision);
      if (m && await checkTrialTarget(m,signal,read) === "ready") return;
    }
    if (route === "mlx") {
      const res = await transport("http://127.0.0.1:4000/v1/models",{signal,redirect:"error",cache:"no-store"});
      const payload = res.ok ? await res.json() : null;
      if (reportsRemote(payload)) block();
      const data = payload?.data;
      const models = Array.isArray(data) ? data.filter(m=>m?.id === t.resolvedModel) : [];
      if (models.length !== 1) block();
      const m = models[0];
      // The gateway loads repo. Its file inventory and our local hash must describe the same path,
      // even when the server also supplies an explicit revision.
      if ((m.source_path ?? m.repo) !== t.sourcePath || (m.repo != null && m.repo !== t.sourcePath)) block();
      const revision = m.artifact_revision || (typeof m.repo === "string" && m.repo.trim()
        ? modelReferenceDigest(m.repo) : undefined);
      if (typeof revision === "string" && revision.trim() && revision === t.artifactRevision &&
          m.runtime_fingerprint === t.runtimeFingerprint &&
          (m.adapter_digest ?? undefined) === t.adapterDigest &&
          !reportsRemote(m) && !reportsRemote(m.details))
        return;
    }
  } catch { /* Neither service errors nor raw URLs are fit for display. */ }
  block();
}

export async function guardPrivateRoute(row: UpgradeSession, sending?: ResolvedTarget) {
  if (!localBatch(row.plan) && !row.localBinding) return;
  if (!row.localBinding || localBinding(row,true) !== row.localBinding) block();
  const ids = [row.plan.baselineId,row.plan.candidateId];
  if (!sending) {
    for (const id of ids) {
      const target = resolve(id,row);
      await verifyPrivateRuntime(target);
      await verifyPrivateFiles(target,row.recovery?.targets.find(t=>t.targetId===id));
    }
    return;
  }
  const index = ids.indexOf(sending.id);
  if (index < 0 || JSON.stringify(key(sending,row,index)) !== JSON.stringify(key(resolve(sending.id,row),row,index))) block();
  await verifyPrivateFiles(sending,row.recovery?.targets.find(t=>t.targetId===sending.id));
  await verifyPrivateRuntime(sending);
}
