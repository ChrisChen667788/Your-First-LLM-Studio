import { NextResponse } from "next/server";
import {
  indexEnterpriseDocument,
  migrateEnterpriseRetrieval,
  readEnterpriseRetrievalMigrationStatus,
  readEnterpriseRetrievalReadModel,
  searchEnterpriseRetrieval,
} from "@/features/retrieval/enterprise-service";
import {
  enterpriseRetrievalPrincipalSchema,
  enterpriseRetrievalRouteRequestSchema,
} from "@/features/retrieval/contracts";
import {
  assertTrustedOperatorRequest,
  operatorAuthorizationStatus,
} from "@/features/security/operator-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_REQUEST_BYTES = 2 * 1024 * 1024;

export async function GET(request: Request) {
  try {
    assertTrustedOperatorRequest(request);
    return NextResponse.json(readEnterpriseRetrievalReadModel());
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Enterprise Retrieval read failed." },
      { status: operatorAuthorizationStatus(error) },
    );
  }
}

function requestPrincipal(request: Request) {
  return enterpriseRetrievalPrincipalSchema.parse({
    workspaceId: request.headers.get("x-first-llm-workspace-id") || "",
    subjectId: request.headers.get("x-first-llm-subject-id") || "",
    groupIds: (request.headers.get("x-first-llm-group-ids") || "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
  });
}

async function readJsonBounded(request: Request): Promise<unknown> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_REQUEST_BYTES) {
    throw Object.assign(new Error("Enterprise Retrieval request exceeds 2 MiB."), { status: 413 });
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
        throw Object.assign(new Error("Enterprise Retrieval request exceeds 2 MiB."), { status: 413 });
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (!size) return {};
  try {
    return JSON.parse(Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), size).toString("utf8")) as unknown;
  } catch {
    throw Object.assign(new Error("Enterprise Retrieval request must be valid JSON."), { status: 400 });
  }
}

export async function POST(request: Request) {
  try {
    assertTrustedOperatorRequest(request);
    const parsed = enterpriseRetrievalRouteRequestSchema.safeParse(await readJsonBounded(request));
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Invalid enterprise retrieval action contract." }, { status: 400 });
    }
    const body = parsed.data;
    if (body.action === "migrate") {
      return NextResponse.json(await migrateEnterpriseRetrieval());
    }
    if (body.action === "migration-status") {
      return NextResponse.json(await readEnterpriseRetrievalMigrationStatus(requestPrincipal(request)));
    }
    if (body.action === "index") {
      return NextResponse.json(
        await indexEnterpriseDocument({
          principal: requestPrincipal(request),
          document: body.document,
        }),
      );
    }
    if (body.action === "query") {
      return NextResponse.json(
        await searchEnterpriseRetrieval({
          principal: requestPrincipal(request),
          query: body.query,
          topK: body.topK,
        }),
      );
    }
    return NextResponse.json({ error: "Unsupported enterprise retrieval action." }, { status: 400 });
  } catch (error) {
    const candidate = error as { status?: unknown };
    const status =
      typeof candidate.status === "number"
        ? candidate.status
        : operatorAuthorizationStatus(error);
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Enterprise retrieval failed.",
        ...(typeof (error as { code?: unknown })?.code === "string" ? { code: (error as { code: string }).code } : {}),
        ...((error as { migration?: unknown })?.migration ? { migration: (error as { migration: unknown }).migration } : {}),
      },
      { status },
    );
  }
}
