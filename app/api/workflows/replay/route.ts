import { summarizeWorkflowExecution } from "@/features/workflows/execution-reducer";
import { NextResponse } from "next/server";
import { forkWorkflowExecutionForReplay, readWorkflowReplayEvidence } from "@/features/workflows/replay-service";
import { assertTrustedOperatorRequest, operatorAuthorizationStatus } from "@/features/security/operator-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET() { return NextResponse.json(readWorkflowReplayEvidence()); }
export async function POST(request: Request) {
  try {
    assertTrustedOperatorRequest(request);
    const body = await request.json() as { sourceExecutionId?: string; inputOverride?: string; expectedCheckpoint?: string };
    if (!body.sourceExecutionId) throw new Error("sourceExecutionId is required.");
    const { receipt, replay } = forkWorkflowExecutionForReplay({ ...body, sourceExecutionId: body.sourceExecutionId });
    return NextResponse.json({ ok: true, receipt, replay: summarizeWorkflowExecution(replay), evidence: readWorkflowReplayEvidence() });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Workflow replay failed." },
      { status: operatorAuthorizationStatus(error) });
  }
}
