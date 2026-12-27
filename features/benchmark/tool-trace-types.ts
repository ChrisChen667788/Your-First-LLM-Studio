export type TraceKind = "chat" | "ollama" | "sse" | "ndjson";
export type TraceProblem = "invalid" | "large" | "ambiguous" | "incomplete" | "mixed" | "upstream" | "duplicate" | "arguments" | "unsupported";
export type TraceCall = { name: string; args: Record<string,unknown> };
export type ToolTrace = { ok:true; kind:TraceKind; calls:TraceCall[]; text:boolean } | {ok:false; problem:TraceProblem};
