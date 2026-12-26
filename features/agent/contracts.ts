export const AGENT_HOSTED_SEARCH_CONTRACT = {
  requestField: "enableHostedSearch",
  defaultEnabled: false,
  targetId: "deepseek-api",
  routes: ["/api/agent/chat", "/api/agent/chat/stream"] as const,
  providerOwner: "lib/agent/deepseek-responses",
  workspaceToolsCompatible: false,
  localRetrievalCompatible: false,
  cacheable: false,
  automaticFallbackAllowed: false,
  usageField: "usage.serverToolUse",
  citationOutput: "assistant-response-sources",
} as const;

export type AgentHostedSearchOperationUsage = {
  search: number;
  fetch: number;
  imageSearch: number;
};
