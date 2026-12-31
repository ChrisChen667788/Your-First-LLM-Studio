// Internal, short-lived identities. Never render, log or persist raw values.
export type MaterialKind = "chat" | "ollama" | "lmstudio" | "otlp" | "vllm" | "promptfoo" | "host" | "query";
export type EvidenceStage =
  | "proposal"
  | "reply"
  | "request"
  | "interrupted"
  | "trace"
  | "approval"
  | "dispatch"
  | "returned"
  | "query"
  | "unknown";
export type EvidenceRow = {
  line: number;
  stage: EvidenceStage;
  // Zero or one source position inside a line. Use only safe numeric offsets.
  index?: number;
  service?: string;
  requestId?: string;
  callId?: string;
  dispatchId?: string;
  operationId?: string;
  recordId?: string;
  traceId?: string;
  tool?: string;
  runId?: string;
  gatewayId?: string;
  origin?: "mock" | "cached" | "live";
  passed?: boolean;
  testIndex?: number;
  providerIndex?: number;
  repeatIndex?: number;
  partial?: boolean;
  manual?: boolean;
  active?: boolean;
  atNs?: string;
  fileProof?: string;
  amount?: string;
  currency?: string;
  target?: string;
  coverage?: boolean;
  columns?: Partial<Record<"amount" | "currency" | "target", number>>;
  representations?: Array<"object" | "array" | "jsonl">;
  source?: "model" | "server" | "stream" | "object" | "array" | "jsonl";
  resourceIndex?: number;
  scopeIndex?: number;
  ambiguous?: boolean;
  instance?: string;
  toolPassed?: boolean;
};
export type Material = { kind: MaterialKind; rows: EvidenceRow[]; partial?: boolean };
