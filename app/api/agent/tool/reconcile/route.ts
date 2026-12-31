import { isToolOperationId } from "@/features/agent/reconcile-tool-receipt";
import { createToolApprovalScope, withToolApprovalScope } from "@/lib/agent/tool-approval-scope";
import { readToolReceiptOverview } from "@/lib/agent/tool-operation-ledger";

// POST keeps the operation reference out of the URL and uses the same origin
// protections as the approval route. There is no action or list parameter.
export async function POST(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    if (request.headers.get("content-type")?.split(";")[0].trim() === "application/json") {
      const body = await request.json();
      if (isToolOperationId(body?.operationId) && Object.keys(body).length === 1) {
        const overview = withToolApprovalScope(createToolApprovalScope(request),
          () => readToolReceiptOverview(body.operationId));
        if (overview) return Response.json(overview, { headers });
      }
    }
  } catch {
    // Invalid requests and inaccessible records must not reveal any details.
  }
  return new Response(null, { status: 404, headers });
}
