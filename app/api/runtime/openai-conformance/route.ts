import { NextResponse } from "next/server";
import { readOpenAiCompatibleConformance, runOpenAiCompatibleConformance } from "@/features/runtime/openai-compatible-conformance";
import type { RuntimeOpenAiConformanceProbeRequest } from "@/features/runtime/contracts";
import { assertTrustedOperatorRequest, operatorAuthorizationStatus } from "@/features/security/operator-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() { return NextResponse.json(readOpenAiCompatibleConformance()); }
export async function POST(request: Request) {
  try {
    assertTrustedOperatorRequest(request);
    const body = await request.json().catch(() => ({})) as RuntimeOpenAiConformanceProbeRequest;
    const report = await runOpenAiCompatibleConformance(body);
    return NextResponse.json({ ok: report.ok, report, evidence: readOpenAiCompatibleConformance() }, { status: report.ok ? 200 : 422 });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Conformance request failed." },
      { status: operatorAuthorizationStatus(error) });
  }
}
