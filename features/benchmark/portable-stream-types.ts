export type StreamFrame = { line: number; event?: string; data: Record<string, unknown> | "[DONE]" };
export type StreamCheck = {
  text: string;
  status: "complete" | "interrupted" | "truncated" | "empty" | "tool" | "reasoning" | "refused" | "conflict" | "error";
  reasoning: number;
  chunks: number;
  model?: string;
  input?: number;
  output?: number;
  issueLine?: number;
};
