import type { ReleaseTrainTrack } from "./contracts";

export const COMPAT_SAFETY_PLANS = [
  { version: "v6.6.5", label: "Versioned Messages Requests", track: "platform", implementation: "lib/agent/anthropic-wire.ts",
    acceptance: "Pin native Messages catalog/inference version together; validate sampling and replay blocks before sending. Compatible gateways keep their own protocol." },
  { version: "v6.6.6", label: "Account-Scoped Model Admission", track: "platform", implementation: "lib/agent/provider-capabilities.ts",
    acceptance: "Deny catalog-only IDs and incompatible model transports; Kimi K2 requires positive account discovery without changing configured defaults." },
  { version: "v6.6.7", label: "Cancellable Workspace Tools", track: "agent", implementation: "lib/agent/workspace-process.ts",
    acceptance: "Operator Stop cancels a delegated turn and its owned POSIX process group. Pending protected actions pause the loop for human approval and can be revoked." },
  { version: "v6.6.8", label: "Pinned Artifact Connections", track: "governance", implementation: "features/models/artifact-http.ts",
    acceptance: "Validate public addresses and every redirect, connect to the checked address with the original TLS identity, and reject cross-origin entry into a configured loopback fixture." },
  { version: "v6.6.9", label: "Bounded Hub Transfers", track: "models", implementation: "features/models/model-acquisition.ts",
    acceptance: "Scope hub credentials to approved HTTPS origins, strip them across origins, bound body bytes and validate range identity before appending. No curl fallback bypass." },
] as const satisfies ReadonlyArray<{ version: string; label: string; track: ReleaseTrainTrack; implementation: string; acceptance: string }>;
