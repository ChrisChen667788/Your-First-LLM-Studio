import type { BatchRow, Manifest, BatchRules } from "./batch-types";

// Dates are epoch milliseconds. IDs are unique notice handles, never provider request IDs.
export const operations = [
  "set",
  "delta",
  "confirm",
  "replace",
  "rename",
  "transfer",
  "split",
  "reverse",
  "withdraw",
  "ship",
  "receive",
  "reject",
  "return",
  "returned",
  "delete",
  "revoke",
  "unknown",
] as const;
export type Operation = (typeof operations)[number];
export type Change = {
  id: string;
  source: string;
  op: Operation;
  key: string;
  prev: string; // exact prior version of this object, T0 for baseline, blank for new shipment
  target?: string; // withdrawn correction id
  group?: string;
  order?: string;
  unit?: string;
  qty?: string;
  newKey?: string;
  newGroup?: string;
  newOrder?: string;
  // for split, original is replaced by key newKey carrying qty and key otherKey carrying otherQty
  otherKey?: string;
  otherQty?: string;
  confirmed?: boolean; // transfer receipt / explicit object linkage
  at: number;
  published?: number;
  received?: number;
  atThrough?: number;
  publishedFrom?: number;
  receivedFrom?: number;
  proof?: string; // evidence from the source
  choiceReason?: string; // local adjudication only
  pending?: string; // blocked by input issues, never apply
};
export type Period = {
  start: number;
  end: number;
  zone: string;
  view: "closing" | "net" | "history";
  deduct: "return" | "returned"; // recognize return at dispatch or completion
};
export type ChangeSet = {
  period: Period;
  kind: "changes" | "full" | "partial";
  events: Change[]; // in validated replay order up through period.end, including any pre-period history
  alternatives?: [Change[], Change[]]; // hypothetical orders only, never adjudicated
  orderAmbiguous?: boolean;
  snapshot?: Manifest;
  complete: boolean; // explicit source completeness (never true for partial)
  warnings: string[];
};
export type Position = {
  rows: BatchRow[];
  received?: string;
  transit?: string;
  unit?: string;
  unresolved: string[];
};
export type EventStep = Position & {
  event: Change;
  status: "applied" | "pending" | "ignored";
  reason?: string;
  delta?: string;
  remaining?: string;
};
export type MovementLedger = {
  opening: Position;
  closing: Position;
  steps: EventStep[];
  net?: string;
};
export type ChangeLine = {
  id: string;
  key: string;
  group: string;
  before?: BatchRow;
  after?: BatchRow;
  kind:
    "added" | "removed" | "changed" | "restored" | "pending" | "same" | "display" | "converted" | "activity";
  events: string[];
  refs: string[]; // affected notice ids and original row locators
};
export type MovementReport = {
  base: Manifest;
  final: Manifest;
  rules: BatchRules;
  set: ChangeSet;
  ledger: MovementLedger;
  lines: ChangeLine[];
};
