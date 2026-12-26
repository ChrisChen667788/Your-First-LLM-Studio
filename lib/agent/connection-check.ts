import crypto from "crypto";
import { appendConnectionCheckLog } from "@/lib/agent/log-store";
import { appendExperimentEvent } from "@/features/experiments/timeline-service";
import type { ExperimentArtifactReference } from "@/features/experiments/contracts";
import { getServerAgentTarget } from "@/lib/agent/server-targets";
import { resolveProviderCapabilityRoute } from "@/lib/agent/provider-capabilities";
import { assertProviderModelDispatch } from "@/lib/agent/provider-model-lifecycle";
import {
  buildOpenAICompatibleTokenLimit,
  clearProviderEnvCache,
  parseOpenAICompatibleStreamText,
  readOpenAICompatibleStreamSource,
  resolveTarget
} from "@/lib/agent/providers";
import type { AgentConnectionCheckResponse, AgentConnectionCheckStage } from "@/lib/agent/types";

export type RemoteConnectionCheckMode = "quick" | "full";
export type RemoteConnectionCheckEvidencePurpose =
  | "connection-check"
  | "release-probe";

function extractTextContent(content: unknown) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";

  return content
    .map((entry) => {
      if (!entry || typeof entry !== "object") return "";
      const value = (entry as { text?: unknown }).text;
      return typeof value === "string" ? value : "";
    })
    .filter(Boolean)
    .join("\n");
}

export function buildConnectionCheckDocsUrl(targetId: string) {
  if (targetId === "anthropic-claude") {
    return "https://docs.anthropic.com";
  }
  if (targetId === "deepseek-api") {
    return "https://api-docs.deepseek.com/zh-cn/";
  }
  if (targetId === "minimax-m3") {
    return "https://platform.minimaxi.com/docs/api-reference/text-chat-openai";
  }
  return undefined;
}

async function timedFetch(
  url: string,
  init?: RequestInit
): Promise<{ response: Response; latencyMs: number }> {
  const startedAt = Date.now();
  const response = await fetch(url, { ...init, cache: "no-store" });
  return {
    response,
    latencyMs: Date.now() - startedAt
  };
}

function buildErrorStage(
  id: AgentConnectionCheckStage["id"],
  summary: string,
  latencyMs = 0,
  httpStatus?: number
): AgentConnectionCheckStage {
  return { id, ok: false, summary, latencyMs, httpStatus };
}

async function readChatCompletionProbe(response: Response) {
  const contentType = response.headers.get("content-type") || "";
  const text = contentType.includes("text/event-stream")
    ? await readOpenAICompatibleStreamSource(response)
    : await response.text();
  if (text.includes("data:")) {
    const parsed = parseOpenAICompatibleStreamText(text);
    return {
      content: parsed.content.trim(),
      toolCalls: parsed.toolCalls.map((toolCall) => ({ function: { name: toolCall.name } }))
    };
  }

  try {
    const data = JSON.parse(text) as {
      choices?: Array<{
        message?: {
          content?: unknown;
          tool_calls?: Array<{
            function?: {
              name?: string;
            };
          }>;
        };
      }>;
    };
    const message = data.choices?.[0]?.message;
    return {
      content: extractTextContent(message?.content).trim(),
      toolCalls: Array.isArray(message?.tool_calls) ? message.tool_calls : []
    };
  } catch {
    return {
      content: "",
      toolCalls: [],
      rawText: text.slice(0, 240)
    };
  }
}

export async function runRemoteConnectionCheck(
  targetId: string,
  options?: {
    mode?: RemoteConnectionCheckMode;
    log?: boolean;
    evidencePurpose?: RemoteConnectionCheckEvidencePurpose;
  }
): Promise<AgentConnectionCheckResponse> {
  const mode = options?.mode || "full";
  const shouldLog = options?.log ?? true;
  const evidencePurpose = options?.evidencePurpose || "connection-check";
  clearProviderEnvCache();

  const target = getServerAgentTarget(targetId);
  if (!target) {
    throw new Error(`Unknown target: ${targetId}`);
  }
  if (target.execution !== "remote") {
    throw new Error("Connection checks only apply to remote API targets.");
  }
  const resolvedTarget = resolveTarget(targetId);
  if (resolvedTarget.transport !== "openai-compatible") {
    throw new Error(
      `Connection checks currently support only openai-compatible targets. ${target.label} uses ${resolvedTarget.transport}.`
    );
  }

  const headers: HeadersInit = {
    "Content-Type": "application/json",
    ...(resolvedTarget.resolvedApiKey ? { Authorization: `Bearer ${resolvedTarget.resolvedApiKey}` } : {})
  };
  const stages: AgentConnectionCheckStage[] = [];
  let dispatchBlockedReason: string | undefined;
  const discoveryStartedAt = Date.now();

  try {
    assertProviderModelDispatch(resolvedTarget);
    const route = await resolveProviderCapabilityRoute({
      target: resolvedTarget,
      thinkingMode: "standard",
      freshProbe: true,
    });
    if (route.dispatchAllowed === false) {
      dispatchBlockedReason = route.warning || "The configured model is not eligible for dispatch.";
    }
    stages.push({
      id: "models",
      ok: route.probed && !dispatchBlockedReason,
      latencyMs: Date.now() - discoveryStartedAt,
      summary: dispatchBlockedReason || (route.probed
        ? `Model list reachable. Found ${resolvedTarget.resolvedModel} in ${route.advertisedModels.length} advertised models.${route.warning ? ` ${route.warning}` : ""}`
        : `${route.warning || "Model discovery is unavailable."} Probing only configured model ${resolvedTarget.resolvedModel}; no fallback.`),
    });
  } catch (error) {
    dispatchBlockedReason = error instanceof Error ? error.message : "Model dispatch preflight failed.";
    stages.push(buildErrorStage("models", dispatchBlockedReason, Date.now() - discoveryStartedAt));
  }

  try {
    if (dispatchBlockedReason) throw new Error(`Chat probe skipped: ${dispatchBlockedReason}`);
    assertProviderModelDispatch(resolvedTarget);
    const { response, latencyMs } = await timedFetch(`${resolvedTarget.resolvedBaseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: resolvedTarget.resolvedModel,
        messages: [{ role: "user", content: "Reply with exactly CHAT_OK." }],
        ...buildOpenAICompatibleTokenLimit(resolvedTarget, 32),
        stream: true,
        stream_options: { include_usage: true }
      })
    });
    const httpStatus = response.status;

    if (!response.ok) {
      const errorText = await response.text();
      stages.push(buildErrorStage("chat", `HTTP ${httpStatus}: ${errorText.slice(0, 180)}`, latencyMs, httpStatus));
    } else {
      const { content } = await readChatCompletionProbe(response);
      stages.push({
        id: "chat",
        ok: content.includes("CHAT_OK"),
        latencyMs,
        httpStatus,
        summary: content
          ? `Chat round-trip succeeded. Sample response: ${content.slice(0, 120)}`
          : "Chat request returned no visible assistant text."
      });
    }
  } catch (error) {
    stages.push(buildErrorStage("chat", error instanceof Error ? error.message : "Chat request failed."));
  }

  if (mode === "full") {
    try {
      if (dispatchBlockedReason) throw new Error(`Tool probe skipped: ${dispatchBlockedReason}`);
      assertProviderModelDispatch(resolvedTarget, { tools: true });
      const { response, latencyMs } = await timedFetch(`${resolvedTarget.resolvedBaseUrl}/chat/completions`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: resolvedTarget.resolvedModel,
          messages: [
            {
              role: "user",
              content: 'Call the "list_files" tool once with path "." and limit 5. Do not answer normally.'
            }
          ],
          tools: [
            {
              type: "function",
              function: {
                name: "list_files",
                description: "List files inside the current workspace.",
                parameters: {
                  type: "object",
                  properties: {
                    path: {
                      type: "string"
                    },
                    limit: {
                      type: "integer"
                    }
                  },
                  required: ["path", "limit"]
                }
              }
            }
          ],
          tool_choice: "auto",
          ...buildOpenAICompatibleTokenLimit(resolvedTarget, 128),
          stream: true,
          stream_options: { include_usage: true }
        })
      });
      const httpStatus = response.status;

      if (!response.ok) {
        const errorText = await response.text();
        stages.push(
          buildErrorStage("tool_calls", `HTTP ${httpStatus}: ${errorText.slice(0, 180)}`, latencyMs, httpStatus)
        );
      } else {
        const { content, toolCalls } = await readChatCompletionProbe(response);

        stages.push({
          id: "tool_calls",
          ok: toolCalls.length > 0,
          latencyMs,
          httpStatus,
          summary:
            toolCalls.length > 0
              ? `Tool calling is healthy. Provider returned ${toolCalls.length} tool call(s); first tool: ${
                  toolCalls[0]?.function?.name || "unknown"
                }.`
              : content
                ? `Provider replied with text instead of tool_calls: ${content.slice(0, 120)}`
                : "Provider returned neither tool_calls nor assistant text."
        });
      }
    } catch (error) {
      stages.push(
        buildErrorStage("tool_calls", error instanceof Error ? error.message : "Tool-calls request failed.")
      );
    }
  }

  const payload: AgentConnectionCheckResponse = {
    ok: stages.every((stage) => stage.ok),
    evidencePurpose,
    targetId,
    targetLabel: target.label,
    providerLabel: target.providerLabel,
    resolvedBaseUrl: resolvedTarget.resolvedBaseUrl,
    resolvedModel: resolvedTarget.resolvedModel,
    checkedAt: new Date().toISOString(),
    docsUrl: buildConnectionCheckDocsUrl(targetId),
    stages
  };

  if (shouldLog) {
    const checkId = crypto.randomUUID();
    appendConnectionCheckLog({
      kind: "connection-check",
      id: checkId,
      ...payload
    });
    const artifacts: ExperimentArtifactReference[] = [
      {
        kind: "api",
        role: "report",
        label: "Connection check history",
        uri: `/api/agent/check-history/export?targetId=${encodeURIComponent(targetId)}&format=json`,
        mimeType: "application/json",
      },
    ];
    if (payload.docsUrl) {
      artifacts.push({
        kind: "url",
        role: "input",
        label: `${target.providerLabel} documentation`,
        uri: payload.docsUrl,
      });
    }
    appendExperimentEvent({
      kind: "provider",
      status: payload.ok ? "completed" : "failed",
      title:
        evidencePurpose === "release-probe"
          ? payload.ok
            ? "Provider release probe passed"
            : "Provider release probe failed"
          : payload.ok
            ? "Provider health check passed"
            : "Provider health check failed",
      summary: `${target.label} · ${stages.filter((stage) => stage.ok).length}/${stages.length} checks healthy · ${evidencePurpose}`,
      relatedId: checkId,
      targetIds: [targetId],
      artifacts,
      links: [
        { relation: "evaluates", entityType: "target", id: targetId, label: target.label },
      ],
      metadata: {
        mode,
        provider: target.providerLabel,
        model: resolvedTarget.resolvedModel,
        evidencePurpose,
        stageCount: stages.length,
        okStages: stages.filter((stage) => stage.ok).length,
      },
    });
  }

  return payload;
}
