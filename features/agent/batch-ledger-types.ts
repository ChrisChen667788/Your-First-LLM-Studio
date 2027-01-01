export type Result = "pass" | "fail" | "unknown";
export type Amount = {
  line: string; // sum rounded rows
  total: string; // round the aggregate
  value?: string; // absent when the convention is required but unspecified
  unit: string;
};
export type Balance = {
  group: string | null; // null for grand total
  source: string[]; // manifest detail IDs
  answer: string[]; // delivery detail IDs
  original: string[]; // manifest subtotal/total IDs
  claims: string[]; // delivery subtotal/total IDs
  expected?: Amount; // independent source calculation
  actual?: Amount; // independent answer calculation
  sourceConflict: boolean;
  claimConflict: boolean;
  status: Result; // arithmetic only, independent of member coverage and citations
};
export type Audit = {
  status: Result; // composition + arithmetic (caller checks citations & transmission)
  covered: string[]; // original IDs with correct detail or accepted group relation
  missing: string[]; // original IDs
  pending: string[]; // unresolved original IDs
  wrong: string[]; // original IDs with incorrect value, group, order or unit
  repeated: string[]; // excess answer IDs
  added: string[]; // new answer IDs
  outside: string[]; // answer IDs in excluded scope
  ambiguous: string[]; // unresolved answer IDs
  collisions: string[][]; // unresolved original ID groups
  invalid: number[]; // rejected allocation indexes (zero based)
  matches: { source: string[]; answer: string[] }[]; // accepted correspondences, including wrong values
  groups: Balance[];
  total: Balance;
  sourceConflict: boolean; // any contradictory source subtotal/total
};
