import type { Bag } from "./recheck-trace-core";

export type RequestRole = "request" | "response" | "host";
export type RequestProtocol = "chat" | "ollama" | "responses" | "lmstudio";
export type RequestProblem = "invalid" | "limit" | "choose" | "response" | "host" | "unsupported";
export class RequestError extends Error {
  constructor(readonly reason: RequestProblem) {
    super(reason);
  }
}
export type RequestPoint = {
  line: number;
  message: number;
  session?: string;
  role: "system" | "developer" | "assistant" | "tool" | "user";
  raw?: unknown;
  call?: { id?: string; item?: string; name: string; args: Bag };
  result?: { id?: string; name?: string; raw: unknown; failed: boolean; summary?: boolean; redacted?: string[] };
};
export type HandoverRequest = {
  role: RequestRole;
  protocol: RequestProtocol;
  service?: string;
  instance?: string;
  session?: string;
  requestId?: string;
  responseId?: string;
  previousId?: string;
  atMs?: number;
  messages: number;
  points: RequestPoint[];
  body: Bag;
  stringified: boolean;
};
export type RequestChainState =
  "direct" | "linked" | "missing" | "scope" | "instance" | "conflict" | "cycle" | "limit";
export type RequestChain = {
  state: RequestChainState;
  parents: HandoverRequest[];
  branches: HandoverRequest[];
  duplicate: boolean;
};
export type RequestStatus =
  | "both"
  | "call"
  | "result"
  | "neither"
  | "reference"
  | "ambiguous"
  | "conflict"
  | "session"
  | "question"
  | "item"
  | "order"
  | "text";
export type RequestMatch = {
  status: RequestStatus;
  link: "id" | "content" | "manual" | "none";
  call?: RequestPoint;
  result?: RequestPoint;
  locations: RequestPoint[];
  repeated: number;
  original?: unknown;
};
