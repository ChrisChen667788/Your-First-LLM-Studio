import { recordCompareOriginal } from "./regression-receipt";
import { NextResponse } from "next/server";
import crypto from "crypto";
import { DEFAULT_AGENT_SYSTEM_PROMPT } from "@/lib/agent/prompts";
import {
  clampContextWindowForTarget,
  normalizeContextWindow
} from "@/lib/agent/metrics";
import {
  normalizeProviderProfile,
  normalizeThinkingMode,
  resolveEffectiveProviderProfile,
  runAgentRequest
} from "@/lib/agent/providers";
import { listEvaluationTargets, resolveEvaluationTarget } from "@/features/benchmark/evaluation-targets";
import { runUserManagedLane } from "./user-managed-lane";
import {
  completeCompareProgress,
  createCompareProgress,
  touchCompareLaneProgress
} from "@/lib/agent/compare-progress-store";
import { ensureCompareLocalLaneReady } from "./local-lane-readiness";
import { appendExperimentEvent } from "@/features/experiments/timeline-service";
import {
  buildExperimentSourceLinks,
  inheritExperimentSourceArtifacts,
} from "@/features/experiments/source-context";
import {
  applyGroundedResponsePolicy,
  applyRetrievalBypassStrategy,
  buildGroundedSystemPrompt,
  searchKnowledgeBase
} from "@/lib/agent/retrieval-store";
import { buildSessionMemory, buildTaskPlan, composeOperationalSystemPrompt } from "@/lib/agent/session-intelligence";
import { buildWorkspaceScoutEvidence } from "@/lib/agent/workspace-scout";
import { beginTrackedRequest, finishTrackedRequest } from "@/lib/agent/runtime-state";
import type {
  AgentChatRequest,
  AgentCompareIntent,
  AgentCompareOutputShape,
  AgentCompareRequest,
  AgentCompareResponse,
  AgentCompareSourceSurface,
  AgentCompareLaneResult,
  AgentMessage
} from "@/lib/agent/types";
import type { ExperimentSourceContext } from "@/features/experiments/contracts";
import { COMPARE_PROGRESS_API_PATH } from "./contracts";

export const runtime = "nodejs";
function isValidMessageArray(value: unknown): value is AgentMessage[] {
  return (
    Array.isArray(value) &&
    value.every(
      (message) =>
        message &&
        typeof message === "object" &&
        typeof (message as { role?: unknown }).role === "string" &&
        typeof (message as { content?: unknown }).content === "string" &&
        (((message as { role?: unknown }).role === "user") ||
          ((message as { role?: unknown }).role === "assistant"))
    )
  );
}

function normalizeCompareIntent(value: unknown): AgentCompareIntent {
  return value === "preset-vs-preset" ||
    value === "template-vs-template" ||
    value === "before-vs-after"
    ? value
    : "model-vs-model";
}

function normalizeCompareOutputShape(value: unknown): AgentCompareOutputShape {
  return value === "bullet-list" || value === "strict-json" ? value : "freeform";
}

function buildCompareOutputInstructions(shape: AgentCompareOutputShape) {
  if (shape === "bullet-list") {
    return {
      systemPrompt: [
        "Compare lab output contract:",
        "- Answer using 4 to 6 concise bullet points.",
        "- Avoid long preambles.",
        "- Keep each bullet grounded in the user's task."
      ].join("\n"),
      inputSuffix: ""
    };
  }

  if (shape === "strict-json") {
    return {
      systemPrompt: [
        "Compare lab output contract:",
        "- Return valid JSON only.",
        "- Do not wrap the JSON in markdown fences.",
        '- Use the schema: {"answer": string, "key_points": string[], "warnings": string[]}.',
        "- Ensure all keys are always present."
      ].join("\n"),
      inputSuffix:
        '\n\nStrict output requirement: return valid JSON only using {"answer": string, "key_points": string[], "warnings": string[]}.'
    };
  }

  return {
    systemPrompt: "",
    inputSuffix: ""
  };
}

function buildFairnessFingerprint(params: {
  compareOutputShape: AgentCompareOutputShape;
  contextWindow: number;
  providerProfile: AgentChatRequest["providerProfile"];
  thinkingMode: AgentChatRequest["thinkingMode"];
  enableTools: boolean;
  enableRetrieval: boolean;
  targetIds: string[];
}) {
  return [
    `targets:${params.targetIds.join(",")}`,
    `context:${params.contextWindow}`,
    `profile:${params.providerProfile || "balanced"}`,
    `thinking:${params.thinkingMode || "standard"}`,
    `tools:${params.enableTools ? "on" : "off"}`,
    `retrieval:${params.enableRetrieval ? "on" : "off"}`,
    `shape:${params.compareOutputShape}`
  ].join(" | ");
}

function normalizeCompareSourceSurface(
  value: unknown,
  fallback: AgentCompareSourceSurface
): AgentCompareSourceSurface {
  if (
    value === "agent-embedded" ||
    value === "compare-studio" ||
    value === "benchmark-handoff" ||
    value === "fine-tune-handoff" ||
    value === "admin-audit"
  ) {
    return value;
  }
  return fallback;
}

export async function runCompare(request: Request, defaultSurface: AgentCompareSourceSurface) {
  let requestId = "";
  let experimentContext: ExperimentSourceContext | undefined;
  try {
    const body = (await request.json()) as Partial<
      AgentCompareRequest & { experimentContext?: ExperimentSourceContext }
    >;
    experimentContext = body.experimentContext;

    if (!Array.isArray(body.targetIds) || body.targetIds.length < 1) {
      return NextResponse.json({ error: "targetIds must contain at least one target." }, { status: 400 });
    }
    if (!body.input || typeof body.input !== "string") {
      return NextResponse.json({ error: "input is required." }, { status: 400 });
    }
    if (!isValidMessageArray(body.messages)) {
      return NextResponse.json({ error: "messages must be a valid history array." }, { status: 400 });
    }

    const targetIds = Array.from(new Set(body.targetIds.filter((value): value is string => typeof value === "string"))).slice(0, 4);
    if (!targetIds.length) {
      return NextResponse.json({ error: "Need at least one valid targetId." }, { status: 400 });
    }

    requestId =
      typeof body.requestId === "string" && body.requestId.trim()
        ? body.requestId.trim()
        : crypto.randomUUID();
    const sourceSurface = normalizeCompareSourceSurface(body.sourceSurface, defaultSurface);

    const catalog = new Map(listEvaluationTargets().map((target) => [target.id, target]));
    for (const targetId of targetIds) {
      if (!catalog.has(targetId)) {
        return NextResponse.json({ error: `Unknown target: ${targetId}` }, { status: 404 });
      }
    }

    createCompareProgress({
      requestId,
      lanes: targetIds.map((targetId) => {
        const target = catalog.get(targetId)!;
        return {
          targetId,
          targetLabel: target.label,
          execution: target.execution,
          detail: `Queued ${target.label} for compare execution.`
        };
      })
    });
    appendExperimentEvent({
      kind: "compare",
      status: "started",
      title: "Compare run started",
      summary: `${targetIds.length} lane${targetIds.length === 1 ? "" : "s"} queued`,
      relatedId: requestId,
      targetIds,
      artifacts: [
        ...inheritExperimentSourceArtifacts(experimentContext),
        {
          kind: "api",
          role: "progress",
          label: "Compare progress",
          uri: `${COMPARE_PROGRESS_API_PATH}?requestId=${encodeURIComponent(requestId)}`,
        },
      ],
      links: buildExperimentSourceLinks(experimentContext),
      metadata: {
        sourceSurface
      }
    });

    const compareIntent = normalizeCompareIntent(body.compareIntent);
    const compareOutputShape = normalizeCompareOutputShape(body.compareOutputShape);
    const thinkingMode = normalizeThinkingMode(body.thinkingMode);
    const requestedProviderProfile = normalizeProviderProfile(body.providerProfile);
    const providerProfile = resolveEffectiveProviderProfile(
      requestedProviderProfile,
      thinkingMode,
      body.input,
      body.messages
    );
    const requestedContextWindow = normalizeContextWindow(body.contextWindow, 32768);
    const textOnly = targetIds.some((id) => catalog.get(id)?.runtimeOwnership === "user-managed");
    const enableTools = Boolean(body.enableTools) && !textOnly;
    const enableRetrieval = Boolean(body.enableRetrieval);
    const retrieval = enableRetrieval
      ? applyRetrievalBypassStrategy(body.input, searchKnowledgeBase(body.input, 4))
      : null;
    const memorySummary =
      typeof body.memorySummary === "string" && body.memorySummary.trim()
        ? body.memorySummary.trim()
        : buildSessionMemory(body.messages);
    const plannerSteps = body.plannerEnabled === false
      ? []
      : buildTaskPlan(body.input, { enableTools, enableRetrieval });
    const workspaceScoutEvidence = await buildWorkspaceScoutEvidence(body.input);
    const baseSystemPrompt =
      typeof body.systemPrompt === "string" && body.systemPrompt.trim()
        ? body.systemPrompt
        : DEFAULT_AGENT_SYSTEM_PROMPT;
    const shapeInstructions = buildCompareOutputInstructions(compareOutputShape);
    const systemPrompt = composeOperationalSystemPrompt(
      buildGroundedSystemPrompt(
        [baseSystemPrompt, shapeInstructions.systemPrompt].filter(Boolean).join("\n\n"),
        retrieval
      ),
      memorySummary,
      plannerSteps,
      {
        input: body.input,
        enableTools,
        enableRetrieval,
        workspaceScoutEvidence
      }
    );
    const effectiveInput = `${body.input}${shapeInstructions.inputSuffix}`;

    const localLaneContexts = targetIds
      .filter((targetId) => catalog.get(targetId)?.execution === "local")
      .map((targetId) =>
        clampContextWindowForTarget(targetId, requestedContextWindow, {
          enableTools,
          enableRetrieval
        })
      );
    const alignedRemoteContextWindow = localLaneContexts.length
      ? Math.min(...localLaneContexts)
      : requestedContextWindow;

    const results: AgentCompareLaneResult[] = [];
    for (const targetId of targetIds) {
      if (request.signal.aborted) {
        for (const queued of targetIds.slice(results.length)) {
          touchCompareLaneProgress(requestId, queued, { phase: "failed", detail: "Caller cancelled the comparison.", recordTimeline: true });
        }
        throw new Error("Caller cancelled the comparison.");
      }
      const target = catalog.get(targetId)!;
      const resolvedTarget = resolveEvaluationTarget(target, thinkingMode);
      const laneContextWindow = clampContextWindowForTarget(
        targetId,
        target.execution === "remote" ? alignedRemoteContextWindow : requestedContextWindow,
        {
          enableTools,
          enableRetrieval
        }
      );

      const laneStartedAt = Date.now();
      let laneWarning: string | undefined;
      if (target.execution === "local" && target.runtimeOwnership !== "user-managed") {
        const localReady = await ensureCompareLocalLaneReady({
          requestId,
          baseUrl: resolvedTarget.resolvedBaseUrl,
          model: resolvedTarget.resolvedModel,
          targetId,
          targetLabel: target.label
        });
        if (!localReady.ok) {
          results.push({
            targetId,
            targetLabel: target.label,
            providerLabel: target.providerLabel,
            execution: target.execution,
            resolvedModel: resolvedTarget.resolvedModel,
            resolvedBaseUrl: resolvedTarget.resolvedBaseUrl,
            providerProfile,
            thinkingMode,
            contextWindow: laneContextWindow,
            content: "",
            warning: localReady.message,
            toolRuns: [],
            latencyMs: Date.now() - laneStartedAt,
            ok: false
          });
          touchCompareLaneProgress(requestId, targetId, {
            phase: "failed",
            detail: localReady.message,
            warning: localReady.message,
            recordTimeline: true
          });
          continue;
        }
        laneWarning = localReady.warning;
      } else {
        touchCompareLaneProgress(requestId, targetId, {
          phase: "running",
          detail: `Starting compare inference on ${target.label}.`,
          recordTimeline: true
        });
      }
      beginTrackedRequest(targetId);
      try {
        const laneRequest: AgentChatRequest = {
            targetId,
            input: effectiveInput,
            messages: body.messages,
            systemPrompt,
            enableTools,
            enableRetrieval,
            contextWindow: laneContextWindow,
            providerProfile,
            thinkingMode,
            plannerEnabled: body.plannerEnabled,
            memorySummary,
            disableLocalFallback: true
        };
        request.signal.throwIfAborted();
        const response = target.runtimeOwnership === "user-managed"
          ? await runUserManagedLane(resolvedTarget, laneRequest, systemPrompt, request.signal)
          : await runAgentRequest(laneRequest, systemPrompt);
        const grounded = enableRetrieval
          ? applyGroundedResponsePolicy(response.content || response.warning || "", retrieval)
          : null;
        results.push({
          targetId,
          sourceInput: recordCompareOriginal({
            requestId, targetId, prompt: body.input, output: grounded?.content || response.content || "",
          }),
          targetLabel: response.targetLabel,
          providerLabel: response.providerLabel,
          execution: response.execution || target.execution,
          resolvedModel: response.resolvedModel,
          resolvedBaseUrl: response.resolvedBaseUrl,
          providerProfile: response.providerProfile || providerProfile,
          thinkingMode: response.thinkingMode || thinkingMode,
          contextWindow: laneContextWindow,
          content: grounded?.content || response.content,
          warning: [laneWarning, response.warning].filter(Boolean).join(" ").trim() || undefined,
          retrieval: retrieval || undefined,
          verification: grounded?.verification,
          toolRuns: response.toolRuns,
          usage: response.usage,
          latencyMs: Date.now() - laneStartedAt,
          ok: true
        });
        touchCompareLaneProgress(requestId, targetId, {
          phase: "completed",
          detail: `${response.targetLabel} completed compare inference in ${Math.max(
            1,
            Math.round((Date.now() - laneStartedAt) / 1000)
          )}s.`,
          warning: [laneWarning, response.warning].filter(Boolean).join(" ").trim() || undefined,
          recordTimeline: true
        });
        finishTrackedRequest(targetId, true);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unknown compare lane failure.";
        results.push({
          targetId,
          targetLabel: target.label,
          providerLabel: target.providerLabel,
          execution: target.execution,
          resolvedModel: target.modelDefault,
          resolvedBaseUrl: target.baseUrlDefault,
          providerProfile,
          thinkingMode,
          contextWindow: laneContextWindow,
          content: "",
          warning: message,
          toolRuns: [],
          latencyMs: Date.now() - laneStartedAt,
          ok: false
        });
        touchCompareLaneProgress(requestId, targetId, {
          phase: "failed",
          detail: message,
          warning: message,
          recordTimeline: true
        });
        finishTrackedRequest(targetId, false);
      }
    }

    if (request.signal.aborted) throw new Error("Caller cancelled the comparison.");
    const response: AgentCompareResponse = {
      ok: results.some((lane) => lane.ok),
      requestId,
      runId: crypto.randomUUID(),
      sourceSurface,
      generatedAt: new Date().toISOString(),
      compareIntent,
      compareOutputShape,
      fairnessFingerprint: buildFairnessFingerprint({
        compareOutputShape,
        contextWindow: requestedContextWindow,
        providerProfile,
        thinkingMode,
        enableTools,
        enableRetrieval,
        targetIds
      }),
      warning:
        textOnly && body.enableTools ? "User-managed endpoints support text evaluation. All lanes ran with tools disabled." : compareIntent === "model-vs-model"
          ? undefined
          : "Compare v1 currently executes shared locked controls across lanes. Preset and template lane overrides land in the next slice.",
      results
    };

    completeCompareProgress(requestId, response.ok ? "completed" : "failed");
    appendExperimentEvent({
      kind: "compare",
      status: response.ok ? "completed" : "failed",
      title: response.ok ? "Compare run completed" : "Compare run failed",
      summary: `${results.filter((lane) => lane.ok).length}/${results.length} lanes returned output`,
      relatedId: requestId,
      targetIds,
      artifacts: [
        {
          kind: "api",
          role: "progress",
          label: "Compare progress",
          uri: `${COMPARE_PROGRESS_API_PATH}?requestId=${encodeURIComponent(requestId)}`,
        },
      ],
      links: [
        ...buildExperimentSourceLinks(experimentContext),
        {
          relation: "produced",
          entityType: "compare",
          id: response.runId,
          label: "Compare run",
        },
      ],
      metadata: {
        runId: response.runId,
        compareIntent,
        compareOutputShape,
        providerProfile,
        thinkingMode,
        contextWindow: requestedContextWindow,
        enableTools,
        enableRetrieval,
        sourceSurface,
        okLanes: results.filter((lane) => lane.ok).length,
        laneCount: results.length,
        warning: response.warning,
      },
    });

    return NextResponse.json(response);
  } catch (error) {
    if (requestId) {
      completeCompareProgress(requestId, "failed");
      appendExperimentEvent({
        kind: "compare",
        status: "failed",
        title: "Compare run failed",
        summary: error instanceof Error ? error.message : "Unknown compare error.",
        relatedId: requestId,
        links: buildExperimentSourceLinks(experimentContext),
      });
    }
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Unknown compare error."
      },
      { status: request.signal.aborted ? 499 : 500 }
    );
  }
}
