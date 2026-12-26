import { NextResponse } from "next/server";
import {
  authorizeWorkflowInvocation,
  buildWorkflowInvocationCleanupPlan,
  compileWorkflowPackageLineage,
  issueWorkflowInvocationGrant,
  readWorkflowPackageLineageEvidence,
  recordWorkflowInvocationResources,
  revokeWorkflowInvocationGrant,
} from "@/features/workflows/package-lineage";
import { workflowPackageLineageRouteRequestSchema } from "@/features/workflows/contracts";
import {
  assertTrustedOperatorRequest,
  operatorAuthorizationStatus,
} from "@/features/security/operator-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_REQUEST_BYTES = 256 * 1024;

async function readJsonBounded(request: Request): Promise<unknown> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_REQUEST_BYTES) {
    throw Object.assign(new Error("Workflow package lineage request exceeds 256 KiB."), { status: 413 });
  }
  if (!request.body) return {};
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_REQUEST_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw Object.assign(new Error("Workflow package lineage request exceeds 256 KiB."), { status: 413 });
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), size).toString("utf8")) as unknown;
  } catch {
    throw Object.assign(new Error("Workflow package lineage request must be valid JSON."), { status: 400 });
  }
}

export async function GET(request: Request) {
  try {
    assertTrustedOperatorRequest(request);
    return NextResponse.json(readWorkflowPackageLineageEvidence());
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Workflow package evidence read failed." }, { status: operatorAuthorizationStatus(error) });
  }
}

export async function POST(request: Request) {
  try {
    assertTrustedOperatorRequest(request);
    const parsed = workflowPackageLineageRouteRequestSchema.safeParse(await readJsonBounded(request));
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Invalid workflow package lineage action contract." }, { status: 400 });
    }
    const body = parsed.data;
    if (body.action === "review-lineage") {
      return NextResponse.json(compileWorkflowPackageLineage(body.manifest));
    }
    if (body.action === "issue-grant") {
      const issued = issueWorkflowInvocationGrant({
        invocationId: body.invocationId,
        actorId: body.actorId,
        workspaceId: body.workspaceId,
        lineage: body.lineage,
        scopes: body.scopes,
        ttlMinutes: body.ttlMinutes,
      });
      return NextResponse.json({ ok: true, ...issued }, { status: 201 });
    }
    if (body.action === "authorize") {
      return NextResponse.json({ ok: true, allowed: authorizeWorkflowInvocation({
        token: body.token,
        invocationId: body.invocationId,
        actorId: body.actorId,
        workspaceId: body.workspaceId,
        closureDigest: body.closureDigest,
        destinationDigest: body.destinationDigest,
        scope: body.scope,
      }) });
    }
    if (body.action === "record-created-resources") {
      return NextResponse.json(recordWorkflowInvocationResources({
        grantId: body.grantId,
        invocationId: body.invocationId,
        resourceIds: body.resourceIds,
      }));
    }
    if (body.action === "cleanup-plan") {
      return NextResponse.json(buildWorkflowInvocationCleanupPlan({
        grantId: body.grantId,
        invocationId: body.invocationId,
        resourceIds: body.resourceIds,
      }));
    }
    if (body.action === "revoke-grant") {
      return NextResponse.json({ ok: true, grant: revokeWorkflowInvocationGrant(body.grantId) });
    }
    return NextResponse.json({ ok: false, error: "Unsupported workflow package lineage action." }, { status: 400 });
  } catch (error) {
    const candidate = error as { status?: unknown };
    const status = typeof candidate.status === "number" ? candidate.status : operatorAuthorizationStatus(error);
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Workflow package lineage action failed." }, { status });
  }
}
