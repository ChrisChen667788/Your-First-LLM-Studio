import { normalizeAgentUsage } from "@/lib/agent/usage";
import type { AgentMessage, AgentUsage, ResolvedTarget } from "@/lib/agent/types";
import {
  parseProviderJson,
  providerHttpError,
  ProviderResponseError,
  requestProviderText,
} from "./provider-response";

type DeepSeekResponsesPayload = Record<string, unknown>;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function responsesEndpoint(target: ResolvedTarget) {
  let base: URL;
  try {
    base = new URL(target.resolvedBaseUrl);
  } catch {
    throw new ProviderResponseError("DeepSeek Responses requires an absolute configured endpoint.", "policy");
  }
  if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
    throw new ProviderResponseError("DeepSeek Responses endpoint is not an allowed HTTP(S) URL.", "policy");
  }
  const path = base.pathname.replace(/\/+$/u, "").replace(/\/v1$/u, "");
  return `${base.origin}${path}/responses`;
}

function safeCitations(output: unknown) {
  if (!Array.isArray(output)) return [];
  const citations = new Map<string, string>();
  for (const itemValue of output) {
    const item = record(itemValue);
    if (item?.type !== "message" || !Array.isArray(item.content)) continue;
    for (const partValue of item.content) {
      const part = record(partValue);
      const annotations = Array.isArray(part?.annotations) ? part.annotations :
        Array.isArray(part?.citations) ? part.citations : [];
      for (const annotationValue of annotations) {
        const annotation = record(annotationValue);
        const citation = record(annotation?.url_citation) || annotation;
        if (!citation || typeof citation.url !== "string") continue;
        try {
          const url = new URL(citation.url);
          if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) continue;
          if ([...url.searchParams.keys()].some((name) => /(?:api.?key|access.?token|auth|credential|password|secret|signature|^sig$|token)/iu.test(name))) continue;
          const title = typeof citation.title === "string"
            ? citation.title.replace(/[\u0000-\u001f\u007f\[\]]/gu, " ").trim().slice(0, 240)
            : url.hostname;
          citations.set(url.href, title || url.hostname);
        } catch {
          // Invalid provider links are omitted from the user-visible citations.
        }
      }
    }
  }
  return [...citations.entries()].slice(0, 50);
}

function outputText(payload: DeepSeekResponsesPayload) {
  if (typeof payload.output_text === "string") return payload.output_text.trim();
  if (!Array.isArray(payload.output)) return "";
  return payload.output.flatMap((itemValue) => {
    const item = record(itemValue);
    if (item?.type !== "message" || !Array.isArray(item.content)) return [];
    return item.content.flatMap((partValue) => {
      const part = record(partValue);
      return part && (part.type === "output_text" || part.type === "text") && typeof part.text === "string"
        ? [part.text]
        : [];
    });
  }).join("\n").trim();
}

function parseServerToolUse(value: unknown) {
  const usage = record(value);
  if (!usage) return undefined;
  const safeCount = (field: unknown) => typeof field === "number" && Number.isSafeInteger(field) && field >= 0 ? field : 0;
  if (![usage.tool_search, usage.tool_fetch, usage.tool_image_search].some(
    (field) => typeof field === "number" && Number.isSafeInteger(field) && field >= 0,
  )) return undefined;
  return {
    search: safeCount(usage?.tool_search),
    fetch: safeCount(usage?.tool_fetch),
    imageSearch: safeCount(usage?.tool_image_search),
  };
}

function attachCitations(content: string, citations: Array<[string, string]>) {
  if (!citations.length) return content;
  const links = citations.map(([url, title], index) => `[${index + 1}] [${title.replace(/\\/gu, "\\\\").replace(/\)/gu, "\\)")}](<${url}>)`);
  return `${content.trim()}\n\nSources / 来源:\n${links.join("\n")}`;
}

export async function requestDeepSeekHostedSearch(input: {
  target: ResolvedTarget;
  systemPrompt: string;
  messages: AgentMessage[];
  currentInput: string;
  maxOutputTokens: number;
  timeoutMs: number;
  thinking: boolean;
  signal?: AbortSignal;
}) {
  if (input.target.id !== "deepseek-api" || input.target.execution !== "remote") {
    throw new ProviderResponseError("Hosted search is only available for the configured DeepSeek remote target.", "policy");
  }
  if (!input.target.resolvedApiKey) {
    throw new ProviderResponseError("A configured DeepSeek API key is required for hosted search.", "policy");
  }
  const response = await requestProviderText(responsesEndpoint(input.target), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${input.target.resolvedApiKey}`,
    },
    body: JSON.stringify({
      model: input.target.resolvedModel,
      instructions: input.systemPrompt,
      input: [...input.messages, { role: "user", content: input.currentInput }],
      max_output_tokens: input.maxOutputTokens,
      ...(input.thinking ? { reasoning: { effort: "high" } } : {}),
      tools: [
        { type: "deepseek_web_search" },
        { type: "deepseek_read_url" },
      ],
      stream: false,
    }),
    signal: input.signal,
  }, { timeoutMs: input.timeoutMs, recoveryAllowed: false });
  if (!response.response.ok) throw providerHttpError(response.response.status, false);
  const payload = parseProviderJson(response.text);
  if (payload.status !== "completed") {
    throw new ProviderResponseError("DeepSeek Responses did not complete; incomplete output was not accepted.", "incomplete");
  }
  const content = outputText(payload);
  if (!content) throw new ProviderResponseError("DeepSeek Responses returned no assistant text.", "shape");
  const nativeUsage = record(payload.usage);
  if (!nativeUsage || typeof nativeUsage.input_tokens !== "number" || typeof nativeUsage.output_tokens !== "number") {
    throw new ProviderResponseError("DeepSeek Responses omitted required token usage.", "usage");
  }
  const baseUsage = normalizeAgentUsage(nativeUsage, "openai-responses");
  if (!baseUsage) throw new ProviderResponseError("DeepSeek Responses usage was invalid.", "usage");
  const serverToolUse = parseServerToolUse(nativeUsage.server_tool_use);
  const citations = safeCitations(payload.output);
  const annotatedContent = attachCitations(content, citations);
  const usage: AgentUsage = serverToolUse ? { ...baseUsage, serverToolUse } : baseUsage;
  return {
    content: annotatedContent,
    usage,
    citations: citations.map(([url, title]) => ({ url, title })),
    serverToolUse,
  };
}
