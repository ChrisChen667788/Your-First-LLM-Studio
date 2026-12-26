import { artifactFor } from "./repository";
import { writeFileSync } from "node:fs";
import type {
  AgentFineTuneAdapterArtifact,
  AgentUsage,
} from "@/lib/agent/types";

type ChatArtifactPaths = Pick<
  ReturnType<typeof import("./repository").getOperationPaths>,
  "transcriptFile" | "reportFile" | "manifestFile"
>;

export function writeFineTuneChatArtifacts(input: {
  paths: ChatArtifactPaths;
  adapter: AgentFineTuneAdapterArtifact;
  generatedAt: string;
  role?: string;
  systemPrompt?: string;
  prompt: string;
  response: string;
  maxNewTokens?: number;
  temperature?: number;
  topP?: number;
  skipSpecialTokens?: boolean;
  renderHtmlTags?: boolean;
  inference: {
    resolvedModel: string;
    usage?: AgentUsage | null;
    warning?: string | null;
  };
}) {
  const transcript = {
    generatedAt: input.generatedAt,
    adapter: input.adapter,
    generation: {
      maxNewTokens: Math.max(16, Math.min(input.maxNewTokens || 512, 4096)),
      temperature: Math.max(0, Math.min(input.temperature ?? 0.7, 2)),
      topP: Math.max(0.01, Math.min(input.topP ?? 0.9, 1)),
      skipSpecialTokens: Boolean(input.skipSpecialTokens),
      renderHtmlTags: Boolean(input.renderHtmlTags),
    },
    messages: [
      input.systemPrompt?.trim()
        ? { role: "system", content: input.systemPrompt.trim() }
        : null,
      { role: input.role?.trim() || "user", content: input.prompt },
      { role: "assistant", content: input.response },
    ].filter(Boolean),
    provider: {
      targetId: input.adapter.attachedTargetId,
      resolvedModel: input.inference.resolvedModel,
      usage: input.inference.usage || null,
      warning: input.inference.warning || null,
    },
  };
  writeFileSync(
    input.paths.transcriptFile,
    JSON.stringify(transcript, null, 2),
    "utf8",
  );
  writeFileSync(
    input.paths.reportFile,
    [
      `# Adapter Chat: ${input.adapter.adapterName}`,
      "",
      `Generated: ${input.generatedAt}`,
      "",
      "## Prompt",
      "",
      input.prompt,
      "",
      "## Response",
      "",
      input.response,
      "",
    ].join("\n"),
    "utf8",
  );
  writeFileSync(
    input.paths.manifestFile,
    JSON.stringify(
      {
        kind: "first-llm-studio-finetune-operation",
        operationKind: "chat-adapter",
        generatedAt: input.generatedAt,
        adapter: input.adapter,
        transcriptFile: input.paths.transcriptFile,
      },
      null,
      2,
    ),
    "utf8",
  );
  return [
    artifactFor(input.paths.reportFile, "Chat report", "text/markdown"),
    artifactFor(
      input.paths.transcriptFile,
      "Transcript JSON",
      "application/json",
    ),
    artifactFor(
      input.paths.manifestFile,
      "Operation manifest",
      "application/json",
    ),
  ];
}
