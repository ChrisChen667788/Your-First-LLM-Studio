export type LineageScope = { requestDigest: string; instance: string; callId: string };
export type LineageArgs = Record<string, unknown>;
export type LineageRow = { commitId: string; args: LineageArgs; status: "committed" | "partial" | "reversed" };
export type LineageEvent = {
  kind:
    | "proposal"
    | "approve"
    | "deny"
    | "revoke"
    | "dispatch"
    | "commit"
    | "reuse"
    | "reverse"
    | "timeout"
    | "query"
    | "blocked"
    | "reply"
    | "finish";
  eventId: string;
  line: number;
  index?: number;
  attempt?: string;
  retryOf?: string;
  origin?: "proxy" | "model" | "host";
  proposalId?: string;
  approvalId?: string;
  dispatchId?: string;
  commitId?: string;
  args?: LineageArgs;
  workspace?: string;
  instance?: string;
  tool?: string;
  clock?: string;
  atMs?: number;
  endMs?: number;
  expiresMs?: number;
  ttlMs?: number;
  partial?: boolean;
  readOnly?: boolean;
  complete?: boolean;
  fresh?: boolean;
  settled?: boolean;
  rows?: LineageRow[];
};
export type LineageIntent = {
  tool: string;
  workspace: string;
  instance: string;
  args: LineageArgs;
  pointer: string;
};
