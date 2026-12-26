import type { ReleaseTrainTrack } from "./contracts";

export const POST_BOUNDARY_PLANS = [
  {
    version: "v6.6.15",
    label: "Responses API Runtime Conformance",
    track: "runtime",
    implementation: "features/runtime/openai-compatible-conformance.ts",
    acceptance: "Probe OpenAI-compatible Responses envelopes separately from Chat Completions, treat incomplete/failure and empty model catalogs as explicit non-passing states, and retain bounded no-redirect transport and redacted receipts.",
    externalGate: "Run against a pinned, supported local runtime/version matrix before claiming Responses truncation semantics or engine support; prerelease performance remains unqualified.",
  },
  {
    version: "v6.6.16",
    label: "Opt-in Hosted Search and Citation Usage",
    track: "agent",
    implementation: "lib/agent/deepseek-responses.ts",
    acceptance: "Add an explicit DeepSeek hosted-search path with distinct server-tool activity, citations, token usage and server-tool operation counts; preserve text-only input, provider-origin disclosure and opt-in cost/data policy.",
    externalGate: "Requires a separately authorized DeepSeek account and real citation, refusal, usage and billing acceptance; hosted search stays off by default.",
  },
  {
    version: "v6.6.17",
    label: "Embedding Space Revision and Migration Gate",
    track: "rag",
    implementation: "features/retrieval/embedding-space-contract.ts",
    acceptance: "Bind indexed vectors and queries to a canonical embedding-space revision; reject mixed/unknown spaces and make model, endpoint, dimension or task-revision changes require a complete explicit reindex before search resumes.",
    externalGate: "Requires provider-specific vector parity, full corpus re-embedding, deletion/read-back and quality comparison; alias changes never imply compatible vectors.",
  },
  {
    version: "v6.6.18",
    label: "Checkpoint Restore and Worker Trust Preflight",
    track: "finetune",
    implementation: "features/finetune/swift-worker-safety.ts",
    acceptance: "Validate explicit checkpoint plugin authority, contained media inputs, authenticated-control evidence, pinned dependency/topology identities and fail closed before worker launch; keep unsupported federated workers preview-only.",
    externalGate: "Requires an executable pinned SWIFT worker, real checkpoint restore, distributed topology and media/control-channel acceptance; source preflight does not certify upstream worker security.",
  },
  {
    version: "v6.6.19",
    label: "Workflow Package Lineage and Temporary Grants",
    track: "workflow",
    implementation: "features/workflows/package-lineage.ts",
    acceptance: "Bind transitive workflow dependencies and destination mappings to an immutable package digest, issue invocation-scoped temporary grants, and revoke/clean up only resources owned by that invocation without backfilling historical traces.",
    externalGate: "Requires cross-workspace identity, fork/revocation integration and external nested-execution/billing receipts; local package receipts do not claim third-party package interoperability.",
  },
] as const satisfies ReadonlyArray<{
  version: string;
  label: string;
  track: ReleaseTrainTrack;
  implementation: string;
  acceptance: string;
  externalGate: string;
}>;
