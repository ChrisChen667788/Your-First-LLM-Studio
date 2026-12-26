import type { ReleaseTrainTrack } from "./contracts";

export const REQUEST_BOUNDARY_PLANS = [
  {
    version: "v6.6.10",
    label: "Account and Prefix-bound Prompt Cache",
    track: "agent",
    implementation: "lib/agent/prompt-cache-binding.ts",
    acceptance: "Reuse a response only for the same provider account scope, endpoint, exact model, system prompt, complete history prefix, tools, retrieval and generation profile; persist digests, never raw credentials.",
    externalGate: "Exercise two independently configured provider accounts and endpoint rotations in the packaged application before distribution.",
  },
  {
    version: "v6.6.11",
    label: "Actor-owned Tool Approval",
    track: "agent",
    implementation: "lib/agent/tool-approval-scope.ts",
    acceptance: "Bind in-process protected tool confirmations to actor scope, workspace scope, request trace, exact payload and policy revision; abort, expiry, reject and owner mismatch never grant permission.",
    externalGate: "Multi-user identity, managed local gateways and remote nested workflow cancellation require independent runtime integration and acceptance.",
  },
  {
    version: "v6.6.12",
    label: "Observable Account-bound Replay Compaction",
    track: "agent",
    implementation: "features/agent/context-compaction.ts",
    acceptance: "Compact history atomically without dropping the current prompt; emit account/model/prefix digests and a separate local compaction receipt with zero provider-billed tokens.",
    externalGate: "Provider-signed hidden reasoning replay and vendor-native async compaction remain unavailable through the current text-only request contract.",
  },
  {
    version: "v6.6.13",
    label: "Inbound and Export Boundaries",
    track: "governance",
    implementation: "middleware.ts, features/retrieval/enterprise-service.ts",
    acceptance: "Enforce inbound Host/Origin and cross-site mutation checks across /api/* and /v1/*, cap mutation bodies at 8 MiB, bound benchmark exports, neutralize spreadsheet formulas, reject workspace symlink escapes, and bound configured retrieval HTTP(S) requests against credentials/query/fragment, redirects, 2 MiB request and 8 MiB response limits, and a 60-second timeout.",
    externalGate: "Reverse-proxy origins require explicit configuration; operators must authorize configured internal retrieval destinations and independently accept deployed proxy behavior before production.",
  },
  {
    version: "v6.6.14",
    label: "Modality and Decode Decision API",
    track: "platform",
    implementation: "features/agent/request-admission.ts",
    acceptance: "Expose a non-chat request decision endpoint, admit only implemented text input, enforce 4,096 interactive or 16,384 explicit long-decode token ceilings and apply matching request timeouts.",
    externalGate: "Image/audio/video adapters, provider-specific async jobs, account quota and real long-decode latency require separate implementation and provider acceptance.",
  },
] as const satisfies ReadonlyArray<{
  version: string;
  label: string;
  track: ReleaseTrainTrack;
  implementation: string;
  acceptance: string;
  externalGate: string;
}>;
