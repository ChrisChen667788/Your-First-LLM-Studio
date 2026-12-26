import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomUUID } from "node:crypto";

export type ToolApprovalScope = {
  actorDigest: string;
  workspaceDigest: string;
  traceId: string;
};

const approvalScopeStorage = new AsyncLocalStorage<ToolApprovalScope>();
const digest = (value: string) => createHash("sha256").update(value).digest("hex");

export function createToolApprovalScope(request: Request): ToolApprovalScope {
  const url = new URL(request.url);
  const operatorToken = request.headers.get("authorization") || request.headers.get("x-first-llm-operator-key") || "";
  const cookie = request.headers.get("cookie") || "";
  const origin = request.headers.get("origin") || request.headers.get("referer") || url.origin;
  const actorIdentity = operatorToken
    ? `operator:${digest(operatorToken)}`
    : cookie
      ? `cookie:${digest(cookie)}`
      : `origin:${new URL(origin).origin}`;
  return {
    actorDigest: digest(actorIdentity),
    workspaceDigest: digest(process.cwd()),
    traceId: randomUUID(),
  };
}

export function currentToolApprovalScope(): ToolApprovalScope {
  return approvalScopeStorage.getStore() || {
    actorDigest: digest("local-process"),
    workspaceDigest: digest(process.cwd()),
    traceId: "local-process",
  };
}

export function withToolApprovalScope<T>(scope: ToolApprovalScope, operation: () => T): T {
  return approvalScopeStorage.run(scope, operation);
}

export function matchesToolApprovalOwner(expected: ToolApprovalScope, received: ToolApprovalScope) {
  return expected.actorDigest === received.actorDigest && expected.workspaceDigest === received.workspaceDigest;
}
