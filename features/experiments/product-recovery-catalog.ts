import type { ReleaseTrainTrack } from "./contracts";

type ProductRecoveryPlan = { version: string; label: string; track: ReleaseTrainTrack; acceptance: string; test: string; externalGate: string };
const providerGate = "Run account-owned protocol and modality acceptance; directory facts never authorize paid-model migration.";
const agentGate = "Replay fixtures and parsed native usage do not establish paid-provider recovery or billing savings.";
const retrievalGate = "Managed connectors, PDF/Notion parser fidelity and deployed-index organization isolation need independent workload evidence.";
const trainingGate = "Independent worker resume/eval/export parity remains pending; preview backends cannot execute.";

export const PRODUCT_RECOVERY_PLANS: ProductRecoveryPlan[] = [
  { version: "v6.2.0", label: "Exact Model Lifecycle", track: "models", acceptance: "Distinguish active, retired, redirected and unreviewed exact models with source dates and protocol scope.", test: "tests/provider-model-lifecycle.test.ts", externalGate: providerGate },
  { version: "v6.2.1", label: "Account-Isolated Discovery", track: "models", acceptance: "Bound catalog size/cache and isolate credentials without silent configured-model migration.", test: "tests/provider-model-lifecycle.test.ts", externalGate: providerGate },
  { version: "v6.2.2", label: "Compatible Provider Dispatch", track: "agent", acceptance: "Reject retired/protocol-incompatible targets before inference and admit only explicit advertised fallbacks.", test: "tests/provider-model-lifecycle.test.ts", externalGate: providerGate },
  { version: "v6.2.3", label: "Model Capability Projection", track: "models", acceptance: "Project exact-model lifecycle and distinguish vendor modalities from executable account evidence.", test: "tests/provider-model-lifecycle.test.ts", externalGate: providerGate },
  { version: "v6.2.4", label: "Native Cache Usage", track: "agent", acceptance: "Normalize native cached-input and cache-creation counts across stream and non-stream responses.", test: "tests/agent-protocol-lifecycle.test.ts", externalGate: agentGate },
  { version: "v6.2.5", label: "Durable Cache Attribution", track: "agent", acceptance: "Keep native billing fields, local hits and monetary savings separate across persistence.", test: "tests/agent-protocol-lifecycle.test.ts", externalGate: agentGate },
  { version: "v6.2.6", label: "Atomic Transcript Replay", track: "agent", acceptance: "Validate complete tool/result pairs and preserve reasoning blocks across bounded replay.", test: "tests/agent-protocol-lifecycle.test.ts", externalGate: agentGate },
  { version: "v6.2.7", label: "Interrupted Turn Recovery", track: "agent", acceptance: "Reject incomplete, orphaned or duplicated tool results after cancellation or reload before dispatch.", test: "tests/agent-protocol-lifecycle.test.ts", externalGate: agentGate },
  { version: "v6.2.8", label: "CSV Source Fidelity", track: "rag", acceptance: "Parse actual CSV input without losing leading zeros, empty cells, quoted newlines or escaped quotes.", test: "tests/retrieval-index-recovery.test.ts", externalGate: retrievalGate },
  { version: "v6.2.9", label: "Dataset-Scoped Indexes", track: "rag", acceptance: "Bind corpus reads and mutations to an explicit dataset scope.", test: "tests/retrieval-index-recovery.test.ts", externalGate: retrievalGate },
  { version: "v6.3.0", label: "Fenced Re-index Preview", track: "rag", acceptance: "Preview index changes and reject apply after the source or index revision changes.", test: "tests/retrieval-index-recovery.test.ts", externalGate: retrievalGate },
  { version: "v6.3.1", label: "Non-destructive Index Recovery", track: "rag", acceptance: "Retain the active corpus after failure and support bounded revision-fenced rollback.", test: "tests/retrieval-index-recovery.test.ts", externalGate: retrievalGate },
  { version: "v6.3.2", label: "Pinned Training Recovery", track: "finetune", acceptance: "Bind recovery manifests to backend environment, model, dataset and canonical recipe.", test: "tests/finetune-backend-recovery.test.ts", externalGate: trainingGate },
  { version: "v6.3.3", label: "Checkpoint Resume Preflight", track: "finetune", acceptance: "Reject mismatched or missing recovery prerequisites at the actual resume boundary.", test: "tests/finetune-backend-recovery.test.ts", externalGate: trainingGate },
  { version: "v6.3.4", label: "Recovery Artifact Read-back", track: "finetune", acceptance: "Verify checkpoint and exported artifact bytes while retaining preview-backend execution restrictions.", test: "tests/finetune-backend-recovery.test.ts", externalGate: trainingGate },
];
