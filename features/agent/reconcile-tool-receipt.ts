export type ToolReceiptOverview = {
  decision: "approve" | "reject";
  host: "executing" | "unknown" | "rejected" | "success" | "failure";
  source: "live" | "recovered";
};

export function isToolOperationId(value: unknown): value is string {
  return typeof value === "string" &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
}

// Never display a response body, an error string or a status from the chat
// transcript. Only the scoped, read-only endpoint may supply these categories.
export function isToolReceiptOverview(value: unknown): value is ToolReceiptOverview {
  if (!value || typeof value !== "object" || Object.keys(value).length !== 3) return false;
  const { decision, host, source } = value as Partial<ToolReceiptOverview>;
  if ((source !== "live" && source !== "recovered") || (decision !== "approve" && decision !== "reject")) return false;
  if (host === "unknown" || (host === "executing" && source === "live")) return true;
  return decision === "reject" ? host === "rejected" : host === "success" || host === "failure";
}
