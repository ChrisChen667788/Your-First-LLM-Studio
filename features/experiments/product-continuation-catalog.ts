import type { ReleaseTrainTrack } from "./contracts";

type ProductContinuationPlan = {
  version: string;
  label: string;
  track: ReleaseTrainTrack;
  acceptance: string;
  implementation: string;
  test: string;
  externalGate: string;
};

const providerGate = "Exact model, protocol and account entitlement still require a live owner-authorized provider probe; no automatic paid-model migration.";
const agentGate = "In-memory native replay and local usage diagnostics are not cross-account signed replay, provider billing reconciliation or external acceptance.";
const runtimeGate = "An opt-in local probe observes only the selected endpoint; preview and stable vendor support require independent runtime and owner acceptance.";
const skillGate = "Manifest metadata and local grants do not verify package signatures, sandbox execution or organization trust roots.";
const retrievalGate = "Revision checks use a reference corpus; managed web/PDF/Notion sync, deployed-index deletion and ACL receipts remain pending.";
const trainingGate = "Pinned local MLX launch is not exact resume or an independent worker; preview backends remain non-executable and external parity is pending.";

export const PRODUCT_CONTINUATION_PLANS: ProductContinuationPlan[] = [
  { version: "v6.4.0", label: "Catalog-Only Dispatch Fence", track: "models", acceptance: "Reject unreviewed Claude, MiniMax preview, Kimi Code and GLM identities before inference.", implementation: "lib/agent/provider-request-policy.ts", test: "tests/provider-model-lifecycle.test.ts", externalGate: providerGate },
  { version: "v6.4.1", label: "Request-Aware Fallback", track: "models", acceptance: "Filter explicit advertised fallback candidates by this request's required tools, thinking and vision.", implementation: "lib/agent/provider-capabilities.ts", test: "tests/provider-model-lifecycle.test.ts", externalGate: providerGate },
  { version: "v6.4.2", label: "Tool-Choice Request Preflight", track: "agent", acceptance: "Evaluate exact-model tool-choice restrictions after the request body is shaped and before remote HTTP.", implementation: "lib/agent/providers.ts", test: "tests/provider-model-lifecycle.test.ts", externalGate: providerGate },
  { version: "v6.4.3", label: "Signed Thinking Replay Shape", track: "agent", acceptance: "Reject incomplete signed or redacted thinking blocks without rewriting complete provider blocks.", implementation: "features/agent/replay-validation.ts", test: "tests/agent-protocol-lifecycle.test.ts", externalGate: agentGate },
  { version: "v6.4.4", label: "System-Safe Atomic Compaction", track: "agent", acceptance: "Keep the original system prefix and whole adjacent tool/result groups under soft context limits.", implementation: "features/agent/replay-validation.ts", test: "tests/agent-protocol-lifecycle.test.ts", externalGate: agentGate },
  { version: "v6.4.5", label: "Native Cache Field Diagnostics", track: "agent", acceptance: "Distinguish missing, reported zero and nonzero provider cache fields from local response-cache hits.", implementation: "features/agent/interaction-cache.ts", test: "tests/agent-protocol-lifecycle.test.ts", externalGate: agentGate },
  { version: "v6.4.6", label: "Delegated Tool Cancellation", track: "agent", acceptance: "Propagate request cancellation into tool loops, prevent later side effects and deny retry after abort.", implementation: "lib/agent/providers.ts", test: "tests/agent-protocol-lifecycle.test.ts", externalGate: agentGate },
  { version: "v6.4.7", label: "Baseline Runtime Conformance", track: "runtime", acceptance: "Probe the baseline endpoint without an unrequested reasoning field and validate finite usage counts.", implementation: "features/runtime/openai-compatible-conformance.ts", test: "tests/product-continuation-boundaries.test.ts", externalGate: runtimeGate },
  { version: "v6.4.8", label: "Opt-In Capability Probes", track: "runtime", acceptance: "Run separately selected structured-JSON or thinking-request probes without claiming actual reasoning proof.", implementation: "features/runtime/openai-compatible-conformance.ts", test: "tests/product-continuation-boundaries.test.ts", externalGate: runtimeGate },
  { version: "v6.4.9", label: "Workspace Skill Grant Pin", track: "ecosystem", acceptance: "Bind a declared skill permission to a manifest digest and exact workspace scope.", implementation: "features/extensions/permission-grants.ts", test: "tests/product-continuation-boundaries.test.ts", externalGate: skillGate },
  { version: "v6.5.0", label: "Skill Grant Expiry and Revoke", track: "ecosystem", acceptance: "Require short-lived skill grants, preserve revocation and protect control actions with operator authorization.", implementation: "app/api/extensions/permission-grants/route.ts", test: "tests/product-continuation-boundaries.test.ts", externalGate: skillGate },
  { version: "v6.5.1", label: "Connector Revision DAG Integrity", track: "rag", acceptance: "Reject duplicate, cyclic, cross-connector or multiply active reference-corpus revisions.", implementation: "features/retrieval/connector-index-lifecycle.ts", test: "tests/competitive-product-train.test.ts", externalGate: retrievalGate },
  { version: "v6.5.2", label: "Reference Index Deletion Parity", track: "rag", acceptance: "Reject stale or duplicate index IDs and documents simultaneously active and deleted.", implementation: "features/retrieval/connector-index-lifecycle.ts", test: "tests/competitive-product-train.test.ts", externalGate: retrievalGate },
  { version: "v6.5.3", label: "Pinned Training Launch Stop", track: "finetune", acceptance: "Stop local training before spawn when model, dataset, backend or environment cannot be pinned.", implementation: "lib/finetune/recovery-service.ts", test: "tests/finetune-backend-recovery.test.ts", externalGate: trainingGate },
  { version: "v6.5.4", label: "Worker Launch Byte Readback", track: "finetune", acceptance: "The local worker rechecks pinned script, Python, backend, recipe, model, dataset and config before trainer launch.", implementation: "scripts/finetune_worker.py", test: "tests/product-continuation-boundaries.test.ts", externalGate: trainingGate },
];
