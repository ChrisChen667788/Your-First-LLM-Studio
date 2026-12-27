import { localBatch } from "@/features/benchmark/private-scope";
import { listEvaluationTargets, resolveEvaluationTarget } from "@/features/benchmark/evaluation-targets";
import { missingStrataInput } from "@/features/benchmark/upgrade-supplement";
import {
  readUpgrade,
  freezeUpgrade,
  upgradeId,
  listUpgrades,
  supplementRuns,
  previouslyTestedGroups,
  previewVariants,
} from "@/features/benchmark/upgrade-store";
import { rebuildUpgradePlan } from "@/features/benchmark/upgrade-planner";
import {
  changeRegression,
  assignRegression,
  regressionCatalog,
  readRegressions,
} from "@/features/benchmark/upgrade-regression-store";
import {
  collectBenchmarkFailure,
  collectCompareFailure,
  collectHistoricalFailure,
} from "@/features/benchmark/upgrade-regression-intake";
import { assertTrustedOperatorRequest, OperatorAuthorizationError } from "@/features/security/operator-auth";
import { DurableJsonStoreError } from "@/features/persistence/durable-json-store";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
function failure(e: unknown) {
  if (e instanceof DurableJsonStoreError)
    return Response.json(
      { error: "错例库暂时无法读写，请重试。" },
      { status: e.code === "store_locked" ? 409 : 503 },
    );
  return Response.json(
    { error: e instanceof Error ? e.message : "错例操作失败。" },
    { status: e instanceof OperatorAuthorizationError ? 401 : 400 },
  );
}
export function GET(request?: Request) {
  try {
    const params = request && new URL(request.url).searchParams;
    const entry = params?.get("id");
    if (entry) {
      const record = readRegressions().find((r) => r.id === entry);
      if (!record) return Response.json({ error: "找不到该错例。" }, { status: 404 });
      return Response.json({ observations: record.observations });
    }
    const base = params?.get("supplementOf");
    if (base) {
      const children = supplementRuns(upgradeId(base));
      const input = missingStrataInput(readUpgrade(base), regressionCatalog(), children, previouslyTestedGroups());
      const draft = input && rebuildUpgradePlan({ input });
      return Response.json({
        children: children.map((r) => ({ id: r.id, label: r.plan.input.pack.label })),
        ...(draft && localBatch(draft) && {localOnly:true}),
        available: draft?.selected.length ?? 0,
        calls: draft?.totalCalls ?? 0,
        strata: [...new Set(draft?.selected.map((r) => r.scenario + " / " + r.stratum))],
      });
    }
    const destinations: Record<string,string> = {};
    for (const target of listEvaluationTargets().filter(t=>t.execution==="local")) {
      for (const mode of ["standard","thinking"] as const) {
        try {
          const resolved = resolveEvaluationTarget(target,mode);
          const origin = new URL(resolved.resolvedBaseUrl).origin;
          if (/^https?:/.test(origin))
            destinations[JSON.stringify([target.id,mode])] = origin + " · " + resolved.resolvedModel;
        } catch { /* An unavailable target cannot be confirmed. */ }
      }
    }
    return Response.json({ regressions: regressionCatalog(), seen: previouslyTestedGroups(), variants: previewVariants(), destinations });
  } catch (e) {
    return failure(e);
  }
}
export async function POST(req: Request) {
  try {
    assertTrustedOperatorRequest(req);
    if (req.headers.get("sec-fetch-site") === "cross-site")
      throw new OperatorAuthorizationError("请从本地工作台收录。");
    if (req.headers.get("content-type")?.split(";")[0].trim() !== "application/json")
      return Response.json({ error: "需要 JSON 请求。" }, { status: 415 });
    const reader = req.body?.getReader();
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
          return Response.json({ error: "请求超过 2 MiB。" }, { status: 413 });
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (body?.action === "supplement") {
      const detail = readUpgrade(upgradeId(body.parent));
      const id = upgradeId(body.id);
      if (listUpgrades().some((s) => s.id === id)) {
        const existing = readUpgrade(id);
        if (existing.session.plan.input.supplementOf !== detail.session.id)
          throw new Error("补测编号已用于其他比较。");
        return Response.json({ id });
      }
      const input = missingStrataInput(detail, regressionCatalog(), supplementRuns(detail.session.id), previouslyTestedGroups());
      if (!input) throw new Error("库内已无符合条件的新来源，可导入新的同场景材料。");
      const row = freezeUpgrade(
        upgradeId(body.id),
        { input },
        {...detail.session.settings, lengthChecks:undefined},
        detail.session.policy,
        body.localConsent,
      );
      return Response.json({ id: row.id });
    }
    if (body?.action === "history") return Response.json(collectHistoricalFailure(body));
    if (body?.action === "benchmark") return Response.json(collectBenchmarkFailure(body));
    if (body?.action === "compare") return Response.json(collectCompareFailure(body));
    if (body?.action === "assign" && typeof body.id === "string") {
      assignRegression(body.id, body.scope);
      return Response.json({ regressions: regressionCatalog() });
    }
    if (body?.action === "active" && typeof body.active === "boolean" && typeof body.id === "string") {
      changeRegression(body.id, body.active);
      return Response.json({ regressions: regressionCatalog() });
    }
    throw new Error("未知的错例操作。");
  } catch (e) {
    return failure(e);
  }
}
