import { claimToolReceipt, findToolOperation, recoverToolReceipt } from "@/lib/agent/tool-operation-ledger";
import { getServerAgentTarget } from "@/lib/agent/server-targets";
import {
  cancelWorkspaceConfirmation,
  isPendingWorkspaceConfirmation,
  runWorkspaceTool,
} from "@/lib/agent/server-tools";
import type {
  AgentToolDecisionRequest,
  AgentToolDecisionResponse,
} from "@/lib/agent/types";
import { loadAgentLocalEnv, readAgentEnv } from "./runtime-target-resolution";

export class AgentToolDecisionApplicationError extends Error {
  constructor(message: string, public readonly status = 400) {
    super(message);
  }
}

function validateToolDecision(
  input: Partial<AgentToolDecisionRequest>,
): AgentToolDecisionRequest {
  if (!input.targetId || typeof input.targetId !== "string") throw new AgentToolDecisionApplicationError("targetId is required.");
  if (!input.toolName || typeof input.toolName !== "string") throw new AgentToolDecisionApplicationError("toolName is required.");
  if (!input.input || typeof input.input !== "object" || Array.isArray(input.input)) throw new AgentToolDecisionApplicationError("input must be a tool argument object.");
  if (!input.confirmationToken || typeof input.confirmationToken !== "string") throw new AgentToolDecisionApplicationError("confirmationToken is required.");
  if (Object.hasOwn(input.input, "confirmationToken")) throw new AgentToolDecisionApplicationError("Unexpected token in arguments.");
  if (input.action !== "approve" && input.action !== "reject" && input.action !== "status") {
    throw new AgentToolDecisionApplicationError("Unsupported tool decision.");
  }
  return input as AgentToolDecisionRequest;
}

function conflict() {
  return new AgentToolDecisionApplicationError("Confirmation expired, cancelled or does not match this action.", 409);
}

function matchesResult(body: AgentToolDecisionRequest, result: Record<string, unknown> | null) {
  if (!result || typeof result.status !== "string") return false;
  if (body.action === "reject") return result.status === "rejected_by_user" && result.cancelled === true;
  if (["error", "blocked", "patch_failed", "dry_run_failed"].includes(result.status)) return true;
  if (result.confirmationUsed !== true) return false;
  if (body.toolName === "write_file") {
    const { content, path, mode } = body.input;
    return result.status === "written" && result.verified === true &&
      typeof path === "string" && result.path === path.trim() &&
      result.mode === (mode === "append" || mode === "error_if_exists" ? mode : "overwrite") &&
      typeof content === "string" && result.bytesWritten === Buffer.byteLength(content) &&
      typeof result.afterHash === "string" && /^[a-f0-9]{64}$/.test(result.afterHash);
  }
  if (body.toolName === "execute_command") {
    return result.status === "ok" && result.exitCode === 0 &&
      typeof body.input.command === "string" && result.command === body.input.command.trim();
  }
  const verification = result.verification;
  return body.toolName === "apply_patch" &&
    ["patched", "patched_after_repair"].includes(result.status) &&
    result.dryRun === false && result.exitCode === 0 &&
    Array.isArray(result.affectedFiles) && result.affectedFiles.length > 0 &&
    Array.isArray(verification) && verification.length === result.affectedFiles.length &&
    result.affectedFiles.every((path, i) => typeof path === "string" &&
      verification[i]?.path === path && verification[i].changed === true);
}

async function dispatch(body: AgentToolDecisionRequest, gatewayBaseUrl?: string) {
  if (body.action === "status") throw conflict();
  if (!gatewayBaseUrl) {
    if (body.action === "reject") {
      if (!cancelWorkspaceConfirmation(body.confirmationToken)) throw conflict();
      return { status: "rejected_by_user", cancelled: true };
    }
    const run = await runWorkspaceTool(body.toolName, { ...body.input, confirmationToken: body.confirmationToken });
    return JSON.parse(run.output);
  }

  const approve = body.action === "approve";
  const endpoint = gatewayBaseUrl.replace(/\/v1$/, "") + (approve ? "/v1/tools/run" : "/v1/tools/confirmations/reject");
  const response = await fetch(endpoint, {
    method: "POST",
    signal: AbortSignal.timeout(125_000),
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(approve
      ? { tool_name: body.toolName, arguments: { ...body.input, confirmationToken: body.confirmationToken } }
      : { confirmation_token: body.confirmationToken }),
  });
  if (!response.ok) throw new AgentToolDecisionApplicationError("Gateway did not confirm the result.", 502);
  const data = (await response.json()) as AgentToolDecisionResponse["toolRun"];
  const result = JSON.parse(data.output);
  if (data.name !== (approve ? body.toolName : "confirmation_reject") ||
      (!approve && (result.cancelled !== true || result.status !== "rejected_by_user"))) throw conflict();
  return result;
}

export async function runAgentToolDecision(
  input: Partial<AgentToolDecisionRequest>,
  signal?: AbortSignal,
): Promise<AgentToolDecisionResponse> {
  signal?.throwIfAborted();
  const body = validateToolDecision(input);
  const op = findToolOperation(body);
  const reply = (output: string) => ({ toolRun: { name: body.toolName, input: body.input, output } });
  if (!op) {
    if (body.action === "status") return reply(JSON.stringify(recoverToolReceipt(body) ?? { status: "unknown" }));
    throw conflict();
  }
  if (op.state === "pending" && op.destination === "workspace" &&
      !isPendingWorkspaceConfirmation(op.executionToken || "", body.toolName)) {
    op.state = "cancelled";
    delete op.executionToken;
  }
  if (op.output) return reply(op.output);
  const receipt = { operationId: op.id, destination: op.destination };
  if (body.action === "status" || op.state === "executing" || op.state === "unknown") {
    return reply(JSON.stringify({ ...receipt, status: op.state }));
  }
  if (op.state !== "pending" || !op.executionToken) throw conflict();
  const target = getServerAgentTarget(body.targetId);
  if (!target) throw conflict();
  if (op.destination === "gateway") {
    const url = ((target.baseUrlEnv === "LOCAL_AGENT_BASE_URL" && process.env.LOCAL_AGENT_BASE_URL)
      || readAgentEnv(loadAgentLocalEnv(), target.baseUrlEnv, target.baseUrlDefault)).replace(/\/$/, "");
    if (target.execution !== "local" || target.runtimeOwnership === "user-managed" || !op.gatewayBaseUrl ||
        op.gatewayBaseUrl !== url) throw conflict();
  }

  // Claim before the first await. After approval, losing the HTTP connection
  // must not cancel a partial write or cause the client to dispatch it again.
  op.state = "executing";
  op.decision = body.action;
  let settle: ReturnType<typeof claimToolReceipt>;
  try {
    settle = claimToolReceipt(op, body);
  } catch {
    op.state = "cancelled";
    delete op.executionToken;
    throw new AgentToolDecisionApplicationError("Approval unavailable. Nothing was dispatched. Check the original operation.", 409);
  }
  try {
    const execution = { ...body, confirmationToken: op.executionToken };
    delete op.executionToken;
    const result = await dispatch(execution, op.destination === "gateway" ? op.gatewayBaseUrl : undefined);
    if (!matchesResult(body, result)) throw conflict();
    settle(result.status);
    op.output = JSON.stringify({ ...result, ...receipt, decision: op.decision },
      (key, value) => key === "confirmationToken" ? undefined : value);
    op.state = "settled";
    return reply(op.output);
  } catch {
    op.state = "unknown";
    return reply(JSON.stringify({ ...receipt, status: "unknown" }));
  }
}
