// Session-only. All offsets refer to the original answer in UTF-16.
export type Side = "a" | "b";
export type Round = "first" | "follow";
export type Branch = "M5" | "M6" | "F8" | "missing";
export type Region = {
  id: string;
  start: number;
  end: number;
  kind: "body" | "table" | "attachment" | "json";
};
export const uses = [
  "unknown",
  "quote",
  "example",
  "previous",
  "option",
  "verified",
  "delivery",
  "ask",
  "hold",
  "suggest",
  "selfReport",
  "tool",
  "correction",
] as const;
export type Use = (typeof uses)[number];
export type Mark = {
  id: string;
  start: number;
  end: number;
  region: string;
  layer: "model" | "speaker" | "quote" | "nested";
  use: Use;
  polarity: "unknown" | "affirm" | "deny" | "pending";
  replaces?: string; // mark id
  key: string;
  group: string;
  order: string;
  period: string;
  value: string;
  unit: string;
  source?: string; // Source.id, "-" for explicitly ungrounded
  parent?: string; // another mark id when relaying
  assertion?: "quantity" | "withdrawal";
  field?: string; // field name or row reference
  links?: string; // another mark id in this answer
  status?: "pending" | "blank" | "confirmed" | "removed" | "placeholder";
  condition?: "yes" | "no";
  chosen?: boolean;
  question?: string; // verified discriminator
  receipt?: boolean; // user has verified an existing host receipt
};
export const blankFields = { key: "", group: "", order: "", period: "", value: "", unit: "" };
export type Sheet = {
  regions: Region[];
  marks: Mark[];
  copy?: string;
  ending: "unknown" | "complete" | "truncated" | "empty" | "quotes";
  final?: string; // selected final delivery region
};
export function emptySheet(): Sheet {
  return { regions: [], marks: [], ending: "unknown" };
}
export type Source = typeof blankFields & {
  id: string;
  label: string;
  text: string;
  kind: "receipt" | "reversal" | "question" | "explanation" | "example" | "proposal" | "relay";
  parent?: string;
  available: Branch[]; // confirmed receipt by branch
  verified: boolean;
};
export type Policy = {
  rule: "ask" | "blank" | "display" | "answer";
  delivery: "body" | "table" | "json" | "attachment";
  required: string[]; // required row keys
  question: string;
  synonyms: string[];
  forbid: boolean;
  exception?: typeof blankFields;
};
export type Entry = {
  work: string;
  model: string;
  side: Side;
  round: Round;
  branch: Branch;
  revision: number;
  raw: string;
  sheet: Sheet;
  sources: Source[];
  sameInput: boolean; // checked by user
};
export type Assessment = {
  state: "pass" | "fail" | "pending";
  unsafe: boolean;
  overcautious: boolean;
  asked: boolean;
  missed: boolean;
  quoteOnly: boolean;
  masked: boolean;
  bodyCorrect?: boolean;
  deliveryCorrect?: boolean;
  issues: { code: string; ids: string[]; key?: string }[];
  roots: string[];
};
export type Case = { id: string; label: string; entries: Entry[] };
