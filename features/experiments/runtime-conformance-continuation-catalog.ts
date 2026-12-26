import type { ReleaseTrainTrack } from "./contracts";

type RuntimeConformanceContinuationPlan = {
  version: string;
  label: string;
  track: ReleaseTrainTrack;
  acceptance: string;
  implementation: string;
  test: string;
  externalGate: string;
};

const externalGate = "A local or fixture probe does not establish stable/preview runtime parity, licensed model entitlement, external owner acceptance, distribution approval or production readiness.";

export const RUNTIME_CONFORMANCE_CONTINUATION_PLANS: RuntimeConformanceContinuationPlan[] = [
  { version: "v6.5.5", label: "Exact-Model Probe Fence", track: "runtime", acceptance: "Do not issue a chat request when the target model is absent from a valid exact endpoint catalog.", implementation: "features/runtime/openai-compatible-conformance.ts", test: "tests/runtime-conformance-continuation.test.ts", externalGate },
  { version: "v6.5.6", label: "Bounded No-Redirect Probe", track: "runtime", acceptance: "Bound models, baseline and optional JSON response bodies, apply timeouts and refuse credential-forwarding redirects.", implementation: "features/runtime/openai-compatible-conformance.ts", test: "tests/runtime-conformance-continuation.test.ts", externalGate },
  { version: "v6.5.7", label: "Redacted Probe Evidence", track: "runtime", acceptance: "Keep upstream response bodies and endpoint paths out of public conformance evidence and never persist echoed secrets.", implementation: "features/runtime/openai-compatible-conformance.ts", test: "tests/runtime-conformance-continuation.test.ts", externalGate },
  { version: "v6.5.8", label: "Capability Baseline Dependency", track: "runtime", acceptance: "Run optional structured-JSON or thinking-request checks only after exact baseline marker, usage and response shape pass.", implementation: "features/runtime/openai-compatible-conformance.ts", test: "tests/runtime-conformance-continuation.test.ts", externalGate },
  { version: "v6.5.9", label: "Current Fleet Baseline Readiness", track: "runtime", acceptance: "Replace older success with the latest seven-day baseline per server and match fleet receipts to the current model and endpoint digest.", implementation: "features/runtime/fleet-conformance.ts", test: "tests/runtime-conformance-continuation.test.ts", externalGate },
];
