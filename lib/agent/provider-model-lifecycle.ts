import type { AgentTransport, ResolvedTarget } from "@/lib/agent/types";
import { assertProviderRequestPolicy } from "@/lib/agent/provider-request-policy";

export type ModelCapabilities = {
  text: boolean;
  vision: boolean | "probe-required";
  tools: boolean | "probe-required";
  structuredOutput: boolean | "probe-required";
  thinking: boolean | "probe-required";
};

export type ProviderModelContract = {
  model: string;
  status: "active" | "redirect" | "retired" | "unreviewed";
  canonicalModel: string | null;
  modelVersion: string | null;
  transports: AgentTransport[];
  vendorCapabilities: ModelCapabilities;
  reviewedAt: string | null;
  sourceUrl: string | null;
};

const REVIEWED_AT = "2026-09-21";
const TEXT: ModelCapabilities = { text: true, vision: false, tools: true, structuredOutput: "probe-required", thinking: true };
const UNKNOWN: ModelCapabilities = { text: true, vision: "probe-required", tools: "probe-required", structuredOutput: "probe-required", thinking: "probe-required" };
const SOURCES = {
  "deepseek-api": "https://api-docs.deepseek.com/updates/",
  "kimi-api": "https://platform.kimi.com/docs/models",
  "minimax-m3": "https://platform.minimax.io/docs/api-reference/text-anthropic-api",
  "anthropic-claude": "https://platform.claude.com/docs/en/about-claude/model-deprecations",
};

function contract(model: string, sourceUrl: string, input: Partial<ProviderModelContract> = {}): ProviderModelContract {
  return { model, status: "active", canonicalModel: model, modelVersion: null, transports: ["openai-compatible"], vendorCapabilities: { ...TEXT }, reviewedAt: REVIEWED_AT, sourceUrl, ...input };
}

export function readProviderModelContract(targetId: string, model: string): ProviderModelContract {
  if (targetId === "deepseek-api") {
    const source = SOURCES[targetId];
    if (["deepseek-chat", "deepseek-reasoner"].includes(model)) return contract(model, source, { status: "retired" });
    if (["deepseek-flash", "deepseek-v4-flash", "deepseek-v4-flash-vision-exp"].includes(model)) {
      return contract(model, source, { status: model === "deepseek-flash" ? "active" : "redirect", canonicalModel: "deepseek-flash", modelVersion: "DeepSeek-V4.1-Flash", transports: ["openai-compatible", "anthropic"], vendorCapabilities: { ...TEXT, vision: true, structuredOutput: true } });
    }
    if (model === "deepseek-v4-pro") return contract(model, source, { modelVersion: "DeepSeek-V4-Pro-0813", transports: ["openai-compatible", "anthropic"], vendorCapabilities: { ...TEXT, structuredOutput: true } });
  }
  if (targetId === "kimi-api") {
    const source = SOURCES[targetId];
    if (["kimi-k2.5", "kimi-k2", "kimi-latest", "kimi-thinking-preview"].includes(model) || model.startsWith("moonshot-v1") || /^kimi-k2-(?:0711|0905|turbo|thinking)/u.test(model)) return contract(model, source, { status: "retired" });
    if (["kimi-k3", "kimi-k2.6", "kimi-k2.7-code", "kimi-k2.7-code-highspeed"].includes(model)) return contract(model, source, { vendorCapabilities: { ...TEXT, vision: true } });
  }
  if (targetId === "minimax-m3" && ["MiniMax-M3", "MiniMax-M2.7", "MiniMax-M2.7-highspeed"].includes(model)) {
    return contract(model, SOURCES[targetId], { reviewedAt: "2026-11-02", transports: model === "MiniMax-M3" ? ["anthropic", "openai-compatible"] : ["openai-compatible"], vendorCapabilities: { ...TEXT, vision: model === "MiniMax-M3" } });
  }
  if (targetId === "anthropic-claude") {
    const source = SOURCES[targetId];
    if (["claude-fable-5-1", "claude-fable-5", "claude-opus-5", "claude-opus-4-8", "claude-opus-4-7", "claude-opus-4-6", "claude-sonnet-5", "claude-sonnet-4-6"].includes(model)) return contract(model, source, { transports: ["anthropic"], vendorCapabilities: { ...TEXT, vision: true } });
    if (["claude-opus-4-1-20250805", "claude-opus-4-20250514", "claude-sonnet-4-20250514", "claude-3-7-sonnet-20250219", "claude-3-5-haiku-20241022", "claude-3-haiku-20240307"].includes(model)) return contract(model, source, { status: "retired", transports: ["anthropic"] });
  }
  return { model, status: "unreviewed", canonicalModel: null, modelVersion: null, transports: [], vendorCapabilities: { ...UNKNOWN }, reviewedAt: null, sourceUrl: null };
}

// Catalog facts do not establish a successful native modality run for an account.
export function effectiveModelCapabilities(record: ProviderModelContract): ModelCapabilities {
  return { ...record.vendorCapabilities, text: record.status !== "retired", vision: record.vendorCapabilities.vision === false ? false : "probe-required" };
}

export function assertProviderModelDispatch(target: ResolvedTarget, required: { tools?: boolean; thinking?: boolean; vision?: boolean } = {}) {
  if (target.execution === "local") return;
  assertProviderRequestPolicy({
    targetId: target.id,
    model: target.resolvedModel,
    transport: target.transport,
    thinking: required.thinking,
    tools: required.tools,
  });
  const record = readProviderModelContract(target.id, target.resolvedModel);
  if (record.status === "retired") throw new Error(`Model ${record.model} is retired; configure a supported model explicitly before inference.`);
  // The built-in Claude target is an explicitly configured compatibility gateway,
  // not Anthropic's native endpoint. Preserve that adapter without claiming native support.
  let compatibleGateway = false;
  if (target.id === "anthropic-claude" && target.transport === "openai-compatible") {
    try {
      const url = new URL(target.resolvedBaseUrl);
      compatibleGateway = ["http:", "https:"].includes(url.protocol) && url.hostname !== "anthropic.com"
        && !url.hostname.endsWith(".anthropic.com") && !url.hostname.endsWith(".example");
    } catch { /* Invalid endpoints do not establish a compatible transport. */ }
  }
  if (record.transports.length && !record.transports.includes(target.transport) && !compatibleGateway) throw new Error(`Model ${record.model} does not have a reviewed ${target.transport} transport.`);
  const capabilities = effectiveModelCapabilities(record);
  for (const key of ["tools", "thinking", "vision"] as const) {
    if (required[key] && (capabilities[key] === false || (key === "vision" && capabilities[key] !== true))) throw new Error(`Model ${record.model} does not have verified ${key} support for this request.`);
  }
}
