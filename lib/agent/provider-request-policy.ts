import type { AgentTransport } from "./types";

export type ProviderRequestPolicyInput = {
  targetId: string;
  model: string;
  transport: AgentTransport;
  thinking?: boolean;
  tools?: boolean;
  toolChoice?: "auto" | "required" | "none";
};

const catalogOnlyModels: Record<string, readonly string[]> = {
  "anthropic-claude": ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"],
  "minimax-m3": ["MiniMax-M3.1-Flash-Preview", "MiniMax-M3.1-Flash"],
  "kimi-api": ["kimi-for-coding", "kimi-k3.1-pro", "kimi-k3.1-pro-highspeed"],
  "glm-api": ["glm-5.3"],
};

export function requiresAccountCatalog(targetId: string, model: string) {
  return targetId === "kimi-api" && ["kimi-k2.6", "kimi-k2.7-code", "kimi-k2.7-code-highspeed"].includes(model);
}

export function evaluateProviderRequestPolicy(input: ProviderRequestPolicyInput) {
  const blockers: string[] = [];
  if (catalogOnlyModels[input.targetId]?.includes(input.model)) {
    blockers.push("Catalog-only model has no reviewed runtime request and account contract.");
  }
  if (input.targetId === "kimi-api" && input.model === "kimi-for-coding") {
    blockers.push("Kimi Code identity cannot be dispatched through the public Kimi API target.");
  }
  if (input.targetId === "minimax-m3" && input.model === "MiniMax-M3.1-Flash-Preview") {
    blockers.push("MiniMax preview requires a verified Token Plan or Code entitlement and thinking request contract.");
  }
  if (input.targetId === "glm-api" && input.model === "glm-5.3") {
    blockers.push("GLM-5.3 protocol and subscription eligibility have not been verified for this account.");
  }
  if (input.targetId === "anthropic-claude" && input.model.endsWith("-5-5")) {
    if (input.transport !== "anthropic") blockers.push("Claude 5.5 requires a reviewed native transport or separately verified gateway.");
    if (input.model !== "claude-haiku-5-5" && input.thinking && input.toolChoice === "required") blockers.push("This Claude 5.5 thinking profile cannot force a tool choice.");
  }
  return { allowed: blockers.length === 0, blockers };
}

export function assertProviderRequestPolicy(input: ProviderRequestPolicyInput) {
  const result = evaluateProviderRequestPolicy(input);
  if (!result.allowed) throw new Error(result.blockers.join(" "));
}
