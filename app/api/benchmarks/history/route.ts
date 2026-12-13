import { readBenchmarkAnswerPage, readBenchmarkStudioHistory, readEarlierBenchmarkRuns } from "@/features/benchmark/history-application";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request?: Request) {
  const params = request && new URL(request.url).searchParams;
  if (params?.has("runId")) {
    const runId = params.get("runId")?.trim();
    const offset = Number(params.get("offset") ?? "0");
    if (!runId || !Number.isSafeInteger(offset) || offset < 0) {
      return Response.json({ error: "Provide a run ID and a nonnegative integer offset." }, { status: 400 });
    }
    const page = readBenchmarkAnswerPage(runId, offset, params.get("ruleSetId") || undefined, params.get("filter") === "original-failures");
    return page ? Response.json(page) : Response.json({ error: "Recorded answers unavailable." }, { status: 404 });
  }
  if (params?.has("beforeId")) {
    const beforeId = params.get("beforeId")?.trim();
    if (!beforeId) return Response.json({ error: "Provide a history cursor." }, { status: 400 });
    const page = readEarlierBenchmarkRuns(beforeId);
    return page ? Response.json(page) : Response.json({ error: "History cursor unavailable." }, { status: 404 });
  }
  return Response.json(readBenchmarkStudioHistory());
}
