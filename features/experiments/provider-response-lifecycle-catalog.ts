import type { ReleaseTrainTrack } from "./contracts";

type ProviderResponseLifecyclePlan = {
  version: string;
  label: string;
  track: ReleaseTrainTrack;
  acceptance: string;
  implementation: string;
  test: string;
  externalGate: string;
};

const implementation = "lib/agent/provider-response.ts";
const test = "tests/v6.6-provider-response-lifecycle.test.ts";
const externalGate = "Validate exact model/account and pinned runtime workloads independently; local transport fixtures do not establish signed persistent replay, billing savings, distribution approval or production readiness.";

export const PROVIDER_RESPONSE_LIFECYCLE_PLANS: ProviderResponseLifecyclePlan[] = [
  { version: "v6.6.0", label: "No-Redirect Inference", track: "runtime", acceptance: "Refuse credential-forwarding redirects in delegated inference and direct chat streams.", implementation, test, externalGate },
  { version: "v6.6.1", label: "Whole-Response Deadline", track: "runtime", acceptance: "Bound both header wait and entire body reads, propagate caller cancellation and discard late responses.", implementation, test, externalGate },
  { version: "v6.6.2", label: "Bounded Provider Bodies", track: "runtime", acceptance: "Enforce actual-byte JSON/SSE/NDJSON budgets and per-event limits independently of content-length.", implementation, test, externalGate },
  { version: "v6.6.3", label: "Fail-Closed Stream Assembly", track: "runtime", acceptance: "Reject malformed streams and incomplete or conflicting SSE tool identities/arguments before tool execution or cache admission.", implementation, test, externalGate },
  { version: "v6.6.4", label: "Secret-Free Failure Recovery", track: "runtime", acceptance: "Keep transport and upstream error details out of public errors/logs and refuse whole-loop recovery after tools were attempted.", implementation, test, externalGate },
];
