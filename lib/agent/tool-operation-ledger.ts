import { createHash, randomUUID } from "node:crypto";
import { getLocalAgentDataPath } from "./data-dir";
import { readDurableJsonStore, updateDurableJsonStore } from "@/features/persistence/durable-json-store";
import { currentToolApprovalScope, matchesToolApprovalOwner, type ToolApprovalScope } from "./tool-approval-scope";
import type { AgentToolDecisionRequest, AgentToolRun } from "./types";

type Destination = "workspace" | "gateway";
type Operation = {
  id: string;
  owner: ToolApprovalScope;
  argumentsHash: string;
  targetId: string;
  gatewayBaseUrl?: string;
  executionToken?: string;
  tokenHash: string;
  destination: Destination;
  toolName: string;
  expiresAt: number;
  retainUntil: number;
  state: "pending" | "executing" | "expired" | "cancelled" | "settled" | "unknown";
  decision?: "approve" | "reject";
  output?: string;
};

// Chat and approval routes can be separate Next.js bundles in the same process.
// Never persist approval tokens, arguments or replies to a file.
const processState = globalThis as typeof globalThis & { studioToolOperations?: Map<string, Operation> };
const operations = processState.studioToolOperations ??= new Map<string, Operation>();
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const argumentHash = (input: Record<string, unknown>) => hash(JSON.stringify(input, (_, value) =>
  value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
    : value
));

function sweep() {
  for (const [key, op] of operations) {
    if (op.retainUntil <= Date.now()) operations.delete(key);
    else if (op.state === "pending" && op.expiresAt <= Date.now()) {
      op.state = "expired";
      delete op.executionToken;
    }
  }
}

/** Only called with tool output from the workspace handler or the local gateway. */
export function registerToolOperation(
  run: AgentToolRun, targetId: string, destination: Destination, signal?: AbortSignal, gatewayBaseUrl?: string,
) {
  const payload = JSON.parse(run.output);
  if (payload?.status !== "confirmation_required") return run;
  const { confirmationToken, expiresAt } = payload;
  if (typeof confirmationToken !== "string" || !confirmationToken || !Number.isSafeInteger(expiresAt)
    || !["execute_command", "write_file", "apply_patch"].includes(run.name)) {
    throw new Error("Malformed tool approval request.");
  }
  sweep();
  // The UI receives an opaque reference valid only on the actor-scoped
  // decision route. It cannot be used as a gateway or workspace token.
  const reference = randomUUID();
  const tokenHash = hash(confirmationToken);
  if (Array.from(operations.values()).some(item => item.tokenHash === tokenHash)) {
    throw new Error("Duplicate operation identifier.");
  }
  if (operations.size >= 512) throw new Error("Too many recent tool operations. Try again later.");
  const op: Operation = {
    id: randomUUID(), owner: currentToolApprovalScope(), destination, targetId, gatewayBaseUrl, toolName: run.name,
    argumentsHash: argumentHash(run.input), state: "pending", executionToken: confirmationToken, tokenHash,
    expiresAt: Math.min(expiresAt, Date.now() + 10 * 60_000),
    retainUntil: Date.now() + 60 * 60_000,
  };
  const key = hash(reference);
  operations.set(key, op);
  setTimeout(() => operations.delete(key), 60 * 60_000).unref();
  const revoke = () => {
    if (op.state === "pending") {
      op.state = "cancelled";
      delete op.executionToken;
    }
  };
  if (signal?.aborted) revoke();
  else signal?.addEventListener("abort", revoke, { once: true });
  return {
    ...run,
    output: JSON.stringify({ ...payload, operationId: op.id, confirmationToken: reference, destination, expiresAt: op.expiresAt }),
  };
}

export function findToolOperation(request: AgentToolDecisionRequest) {
  sweep();
  const op = operations.get(hash(request.confirmationToken));
  if (!op || !matchesToolApprovalOwner(op.owner, currentToolApprovalScope())
    || op.targetId !== request.targetId || op.toolName !== request.toolName) return;
  if (op.argumentsHash !== argumentHash(request.input)) {
    // Changing a proposed action invalidates approval. A read-only lookup never revokes it.
    if (request.action === "approve" && op.state === "pending") {
      op.state = "cancelled";
      delete op.executionToken;
    }
    return;
  }
  return op;
}

// Restart recovery is read-only. Keep no command, path, argument, reply body,
// approval secret, workspace name or operator identity in the journal.
const statuses = new Set(["unknown", "written", "patched", "patched_after_repair", "ok",
  "error", "blocked", "patch_failed", "dry_run_failed", "rejected_by_user"]);
type Receipt = {
  key: string; tokenHash: string; operationId: string; destination: Destination;
  status: string; retainUntil: number;
};
type Journal = { version: 1; receipts: Receipt[] };
function journal() {
  return {
    filePath: getLocalAgentDataPath("tool-outcomes.json"),
    initial: (): Journal => ({ version: 1, receipts: [] }),
    validate: (value: unknown): value is Journal => {
      const data = value as Partial<Journal> | null;
      return data?.version === 1 && Array.isArray(data.receipts) && data.receipts.length <= 512 &&
        data.receipts.every(r => r && /^[a-f0-9]{64}$/.test(r.key) && /^[a-f0-9]{64}$/.test(r.tokenHash)
          && /^[a-f0-9-]{36}$/.test(r.operationId) && ["workspace", "gateway"].includes(r.destination)
          && statuses.has(r.status) && Number.isSafeInteger(r.retainUntil));
    },
  };
}

function receiptKey(body: AgentToolDecisionRequest) {
  const { actorDigest, workspaceDigest } = currentToolApprovalScope();
  return hash(JSON.stringify([actorDigest, workspaceDigest, body.targetId, body.toolName,
    body.confirmationToken, argumentHash(body.input)]));
}

/** Claim before dispatch. If the worker disappears, the persisted result is
 * unknown. A second reference to the same underlying token cannot claim it. */
export function claimToolReceipt(op: Operation, body: AgentToolDecisionRequest) {
  const key = receiptKey(body);
  const storage = journal();
  updateDurableJsonStore(storage, (data) => {
    const now = Date.now();
    const active = data.receipts.filter(row => row.retainUntil > now);
    if (active.length >= 512 || active.some(row => row.tokenHash === op.tokenHash || row.key === key)
        || op.expiresAt <= now) throw new Error("Approval cannot be claimed.");
    return { ...data, receipts: [...active, { key, tokenHash: op.tokenHash, operationId: op.id,
      retainUntil: op.retainUntil, destination: op.destination, status: "unknown" }] };
  });
  return (status: string) => {
    if (!statuses.has(status)) throw new Error("Unexpected tool status.");
    updateDurableJsonStore(storage, data => {
      const row = data.receipts.find(record => record.key === key);
      if (!row || row.operationId !== op.id || row.status !== "unknown") throw new Error("Claim unavailable.");
      row.status = status;
      return data;
    });
  };
}

export function recoverToolReceipt(body: AgentToolDecisionRequest) {
  if (body.action !== "status") return;
  try {
    const key = receiptKey(body);
    const row = readDurableJsonStore(journal()).receipts.find(record => record.key === key);
    if (!row || row.retainUntil <= Date.now()) return;
    return { operationId: row.operationId, destination: row.destination, status: row.status, recovered: true };
  } catch {
    // Unavailable receipts must never enable retries.
    return;
  }
}
