import {
  approveLegacyLocal,
  freezeUpgrade,
  listUpgrades,
  upgradeHistoryPage,
  prepareUpgradeTargets,
  hasUpgrade,
  readUpgrade,
  readRetestHistory,
  readSwitchTrail,
  readUpgradeProgress,
  saveUpgradeRevision,
  saveUpgradeVote,
  upgradeId,
  UpgradeConflict,
} from "@/features/benchmark/upgrade-store";
import { UpgradeRecoveryConflict } from "@/features/benchmark/upgrade-recovery";
import { runUpgrade } from "@/features/benchmark/upgrade-execution";
import { readBenchmarkProgress } from "@/lib/agent/benchmark-progress-store";
import { requestBenchmarkProgressAction } from "@/features/benchmark/application";

import {
  assertTrustedOperatorRequest,
  OperatorAuthorizationError,
} from "@/features/security/operator-auth";
import { DurableJsonStoreError } from "@/features/persistence/durable-json-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
class BodyLimitError extends Error {}

async function readBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("缺少请求正文。");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2 * 1024 * 1024) {
        await reader.cancel();
        throw new BodyLimitError("比较请求超过 2 MiB。");
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally {
    reader.releaseLock();
  }
}

function errorResponse(error: unknown) {
  if (error instanceof DurableJsonStoreError) {
    const locked = error.code === "store_locked";
    return Response.json(
      { error: locked ? "另一项更新正在写入，请重试。" : "比较记录暂时无法读取。" },
      { status: locked ? 409 : 503 },
    );
  }
  if (error instanceof BodyLimitError || error instanceof OperatorAuthorizationError)
    return Response.json({ error: error.message }, { status: error instanceof BodyLimitError ? 413 : 401 });
  return Response.json(
    { error: error instanceof Error ? error.message : "无法处理比较记录。" },
    { status: error instanceof UpgradeConflict || error instanceof UpgradeRecoveryConflict ? 409 : 400 },
  );
}
export function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const id = params.get("id");
    if (params.get("view") === "trail") {
      const headers = { "Cache-Control": "private, no-store" };
      try {
        const depth = params.get("depth") ?? "4";
        if (!/^[2-8]$/.test(depth)) return Response.json({error:"depth"}, {headers,status:400});
        const result = readSwitchTrail(upgradeId(id), Number(depth));
        if (result) return Response.json(result, {headers});
      } catch { /* No propagation of operator paths or historic answers. */ }
      return Response.json({ error:"trail_unavailable" }, {headers,status:409});
    }
    if (params.get("view") === "retest") {
      const headers = { "Cache-Control": "private, no-store" };
      const result = readRetestHistory(upgradeId(id));
      return Response.json(result ?? { error: "retest_unavailable" }, { headers, status: result ? 200 : 409 });
    }
    if (params.get("view") === "history") return Response.json(upgradeHistoryPage(params), {
      headers: { "Cache-Control": "private, no-store" },
    });
    if (params.get("view") === "progress") return Response.json(readUpgradeProgress(upgradeId(id)));
    return Response.json(id === null ? { sessions: listUpgrades() } : readUpgrade(upgradeId(id)));
  } catch (error) {
    return errorResponse(error);
  }
}
export async function POST(request: Request) {
  try {
    assertTrustedOperatorRequest(request);
    if (request.headers.get("sec-fetch-site") === "cross-site")
      throw new OperatorAuthorizationError("请从本机工作台提交比较。");
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")
      return Response.json({ error: "比较请求需使用 application/json。" }, { status: 415 });
    const body = await readBody(request);
    const id = upgradeId(body.id);
    switch (body.action) {
      case "freeze":
        if (!hasUpgrade(id)) {
          const {parseUpgradePack}=await import("@/features/benchmark/upgrade-planner");
          const pack=parseUpgradePack(body.plan?.input?.pack);
          if(pack.cases.some(row=>row.choiceRule)){
            const {verifiedPublicSelection}=await import("@/features/benchmark/public-restore");
            try {await verifiedPublicSelection(pack.cases);}
            catch {throw new UpgradeConflict("请核对本地公开题库和题目版本。Check installed public tasks and answer keys.");}
          }
          await prepareUpgradeTargets([body.plan?.input?.baselineId,body.plan?.input?.candidateId],body.settings?.thinkingMode);
        }
        freezeUpgrade(id, body.plan, body.settings, body.policy, body.localConsent);
        break;
      case "approve-local":
        approveLegacyLocal(id,body.digest,body.localConsent);
        break;
      case "run":
        if (body.stage !== "pilot" && body.stage !== "evaluation") throw new Error("未知的评测阶段。");
        return Response.json(await runUpgrade(id, body.stage, undefined, false, body.reviewedBaseline));
      case "retry-failed":
        if (body.stage !== "evaluation" || typeof body.previousRunId !== "string" || !body.previousRunId ||
            Object.keys(body).some(key => !["action", "id", "stage", "previousRunId"].includes(key)))
          throw new Error("只补失败项需指定正式评测原运行，不能修改请求清单。");
        return Response.json(await runUpgrade(id, body.stage, body.previousRunId, true));
      case "resume":
        if ((body.stage !== "pilot" && body.stage !== "evaluation") || typeof body.previousRunId !== "string" || !body.previousRunId)
          throw new Error("请指定原运行。");
        return Response.json(await runUpgrade(id,body.stage,body.previousRunId));
      case "stop": {
        const { session } = readUpgrade(id);
        const job = Object.values(session.jobs).find((j) => j.status === "running");
        // Legacy clients can stop the initial attempt only. A delayed stop
        // must never cancel a new run or a different stage.
        if (job && (body.runId !== undefined ? job.runId !== body.runId
          : !!job.previousRuns?.length || !!(session.jobs.pilot && session.jobs.evaluation)))
          throw new UpgradeConflict("运行已变化，请重新读取。 Run changed. Reload before stopping.");
        if (job && !readBenchmarkProgress(job.runId)?.controlAction)
          requestBenchmarkProgressAction({ runId: job.runId, action: "stop" });
        break;
      }
      case "vote":
        saveUpgradeVote(id, body.vote);
        break;
      case "revision":
        saveUpgradeRevision(id, upgradeId(body.key), body.policy);
        break;
      default:
        throw new Error("未知操作。");
    }
    return Response.json(readUpgrade(id));
  } catch (error) {
    return errorResponse(error);
  }
}
