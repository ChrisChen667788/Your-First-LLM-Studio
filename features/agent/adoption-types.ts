// Raw material and matches are held only while the review is open.
export type Source = {
  id: string;
  text: string;
  turn: number;
  origin: "lm" | "ollama" | "manual" | "vllm" | "promptfoo";
  complete: boolean;
  grade?: "pass" | "fail";
  event?: string;
  label?: string;
};
export type Credit = {
  part: number;
  owner: "planned" | "other" | "human" | "joint";
  sources: string[];
  reason?: "correction" | "new" | "edit" | "unknown";
  conflict?: boolean;
};
export type Check = {
  task: string;
  condition: "handoff" | "format" | "value" | "scope" | "rewrite";
  stage: "draft" | "check" | "final" | "any";
};
export type Proof = {
  kind: "statement" | "draft" | "final";
  parts: number;
  conflicts: number;
  corrected: boolean;
  changed: boolean;
  attempts: number;
  order?: ("planned" | "other")[];
  passed: number;
  failed: number;
  session: string;
  fill?: number;
  fixes?: number;
  active?: number;
  missing?: number;
  relation: "delivery" | "revision" | "copy";
  event: string;
  pathConflict: boolean;
  contributors?: Credit["owner"][];
};
