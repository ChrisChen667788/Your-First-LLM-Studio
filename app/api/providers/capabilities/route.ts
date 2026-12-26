import { NextResponse } from "next/server";
import { assertTrustedOperatorRequest, operatorAuthorizationStatus } from "@/features/security/operator-auth";

import {
  probeProviderCapabilityTarget,
  readProviderCapabilityCatalog,
} from "@/features/providers/capability-application";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json(readProviderCapabilityCatalog());
}

export async function POST(request: Request) {
  try {
    assertTrustedOperatorRequest(request);
    const body = await request.json() as { targetId?: unknown; thinkingMode?: unknown };
    if (!body || Array.isArray(body) || Object.keys(body).some((key) => !["targetId", "thinkingMode"].includes(key)) || typeof body.targetId !== "string" || !body.targetId.trim() || body.targetId.length > 128 || (body.thinkingMode !== undefined && !["standard", "thinking"].includes(String(body.thinkingMode)))) {
      return NextResponse.json({ ok: false, error: "targetId is required." }, { status: 400 });
    }
    const thinkingMode = body.thinkingMode === "thinking" ? "thinking" : "standard";
    return NextResponse.json(await probeProviderCapabilityTarget({ targetId: body.targetId, thinkingMode }));
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : String(error) },
      { status: operatorAuthorizationStatus(error) },
    );
  }
}
