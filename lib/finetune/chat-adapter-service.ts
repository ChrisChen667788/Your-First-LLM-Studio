import type { FineTuneAdapterChatInput } from "@/features/finetune/contracts";
import crypto from "crypto";
import { mkdirSync } from "fs";
import { getOperationPaths } from "./repository";
import { resolveFineTuneAdapter } from "./operation-shared";
import {
  requireAttachedAdapterTarget,
  runMountedAdapterInference,
} from "./inference-service";
import { writeFineTuneChatArtifacts } from "./chat-adapter-artifacts";
import { completeFineTuneOperation } from "./operation-lifecycle";

export async function runFineTuneAdapterChat(input: FineTuneAdapterChatInput) {
  const { adapter } = resolveFineTuneAdapter(input.adapterId);
  const prompt = input.prompt.trim();
  if (!prompt) {
    throw new Error("Chat prompt is required.");
  }
  const id = `ft-op-chat-${crypto.randomUUID()}`;
  const paths = getOperationPaths("chat-adapter", id);
  mkdirSync(paths.outputDir, { recursive: true });
  const generatedAt = new Date().toISOString();
  const inference = await runMountedAdapterInference({
    targetId: requireAttachedAdapterTarget(adapter),
    prompt,
    options: {
      systemPrompt: input.systemPrompt,
      maxNewTokens: input.maxNewTokens,
      temperature: input.temperature,
      topP: input.topP,
    },
  });
  const response = inference.content.trim();
  if (!response)
    throw new Error("Attached adapter returned an empty response.");
  const artifacts = writeFineTuneChatArtifacts({
    paths,
    adapter,
    generatedAt,
    role: input.role,
    systemPrompt: input.systemPrompt,
    prompt,
    response,
    maxNewTokens: input.maxNewTokens,
    temperature: input.temperature,
    topP: input.topP,
    skipSpecialTokens: input.skipSpecialTokens,
    renderHtmlTags: input.renderHtmlTags,
    inference,
  });
  const operation = completeFineTuneOperation({
    operation: {
      id,
      kind: "chat-adapter",
      status: "completed",
      title: `Adapter chat · ${adapter.adapterName}`,
      adapterId: adapter.id,
      jobId: adapter.jobId,
      outputDir: paths.outputDir,
      summary: `Generated a real adapter response with ${inference.resolvedModel}.`,
      metrics: {
        promptChars: prompt.length,
        responseChars: response.length,
        totalTokens: inference.usage?.totalTokens || 0,
      },
      artifacts,
      metadata: {
        role: input.role?.trim() || "user",
      },
    },
    event: {
      title: "Adapter chat inference completed",
      metadata: {
        adapterId: adapter.id,
        outputDir: paths.outputDir,
      },
    },
  });
  return operation;
}
