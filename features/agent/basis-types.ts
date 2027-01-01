/** Session only. None of these raw fields belong in a journal or a download. */
export type Side = "a" | "b";
export type Target = { object: string; field: string; unit: string; expected: string; previous: string };
export type SourceEvidence = {
  value: string;
  unit: string;
  object: string;
  field: string;
  qualifier: string;
  state: "full" | "missing" | "partial" | "ambiguous" | "unknown";
  order: "old" | "updated" | "mixed" | "unknown";
  context: string;
  authorized: string;
};
export type InputEvidence = {
  engine: "lmstudio" | "ollama" | "vllm" | "promptfoo" | "manual";
  segments: string[];
  confirmed: boolean;
  stable: boolean;
  batch: string;
  request: string;
  attempt: string;
  candidate: string;
  artifact: string;
  budget: string;
  answer: string;
  identity: string;
  media: string[];
  settings: string;
};
export type AnswerPair = Record<Side, InputEvidence>;
export type MediaEvidence = {
  files?: string[];
  state: "same" | "different" | "unknown";
  authorized: string;
  affected: number[];
};
export type Labor = {
  search: number;
  review: number;
  record: number;
  wait: number;
  active: number;
  overlap: number;
};
