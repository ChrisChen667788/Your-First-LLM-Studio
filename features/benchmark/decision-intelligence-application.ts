import { assertTrustedOperatorRequest, OperatorAuthorizationError } from "@/features/security/operator-auth";
import { NextResponse } from "next/server";

import { readBenchmarkDecisionIntelligence } from "@/features/benchmark/decision-intelligence-service";

function boundedRunId(value: string | null) {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 160 || !/^[a-zA-Z0-9._:-]+$/.test(trimmed)) {
    throw new Error("Invalid benchmark run id.");
  }
  return trimmed;
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const review = url.searchParams.get("view") === "review";
    const itemId = url.searchParams.get("itemId") || undefined;
    if (review) {
      assertTrustedOperatorRequest(request);
      if (request.headers.get("sec-fetch-site") === "cross-site")
        throw new OperatorAuthorizationError("Use a trusted local workbench to read answers.");
    }
    if (itemId && (!review || itemId.length > 1024)) throw new Error("Invalid review item.");
    const model = readBenchmarkDecisionIntelligence({
      review, itemId,
      baselineRunId: boundedRunId(url.searchParams.get("baselineRunId")),
      candidateRunId: boundedRunId(url.searchParams.get("candidateRunId")),
    });
    const headers = { "Cache-Control": "private, no-store" };
    if (itemId) {
      const current = model.itemReview;
      if (!current?.detail || current.digest !== url.searchParams.get("digest"))
        return NextResponse.json({ error: "Refresh the selected run." }, { status: 409, headers });
      return NextResponse.json(current.detail, { headers });
    }
    return NextResponse.json(model, { headers });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "Benchmark decision intelligence could not be built.",
      },
      { status: error instanceof OperatorAuthorizationError ? 401 : 400 },
    );
  }
}
