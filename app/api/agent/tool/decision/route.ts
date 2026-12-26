import { NextResponse } from "next/server";
import {
  AgentToolDecisionApplicationError,
  runAgentToolDecision,
} from "@/features/agent/tool-decision-application";
import type { AgentToolDecisionRequest } from "@/lib/agent/types";
import { createToolApprovalScope, withToolApprovalScope } from "@/lib/agent/tool-approval-scope";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Partial<AgentToolDecisionRequest>;
    const scope = createToolApprovalScope(request);
    return NextResponse.json(await withToolApprovalScope(scope, () => runAgentToolDecision(body, request.signal)));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown error" },
      {
        status: error instanceof AgentToolDecisionApplicationError
          ? error.status
          : 500,
      },
    );
  }
}
