import type {
  OpenAiCompatibleConformanceProbeProfile,
  OpenAiCompatibleConformanceReport,
} from "./openai-compatible-conformance";

export const RUNTIME_OPENAI_CONFORMANCE_ROUTE = {
  route: "/api/runtime/openai-conformance",
  owner: "features/runtime/openai-compatible-conformance",
  methods: ["GET", "POST"] as const,
  mutationAuthority: "trusted-operator" as const,
  evidence: "local-runtime-probe" as const,
} as const;

export type RuntimeOpenAiConformanceProbeRequest = {
  serverId?: string;
  baseUrl?: string;
  model?: string;
  apiKey?: string;
  probeProfile?: OpenAiCompatibleConformanceProbeProfile;
  contextWindow?: number;
};

export type RuntimeOpenAiConformanceReport = OpenAiCompatibleConformanceReport;
