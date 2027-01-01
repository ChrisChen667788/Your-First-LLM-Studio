/** Input material is transient. Never serialize rows to the work journal. */
export type BatchRow = {
  id: string; // unique within this table set (e.g. p1r1), not a business identifier
  page: string; // source page reference (p1, p2... unique even if document page labels repeat)
  line: number; // 1-based
  kind: "detail" | "subtotal" | "total" | "carry" | "header" | "separator";
  key: string;
  group: string;
  order: string;
  value: string;
  unit: string;
  refs: string[]; // optional locators from an answer, e.g. p1r1 or p2
  pages?: string[]; // all contributing page IDs on a join
};
export type Manifest = {
  pageIndex?: { page: string; table: string; number: number }[]; // session-only page labels participate in the scope stamp
  rows: BatchRow[]; // all included details and summaries
  excluded: BatchRow[]; // true records which are out of scope
  complete: boolean; // missing page/filter uncertainty blocks whole table claims
};
export type BatchRules = {
  mode: "details" | "summary" | "both";
  key: "key" | "group" | "order" | "both"; // key alone, +group, +order, +group and order
  precision: number;
  rounding: "line" | "total" | "unknown";
  duplicates: string[]; // confirmed legitimate repeated source detail row IDs
  splits: boolean; // enable explicit allocations
  citations: boolean;
};
export type Allocation = { source: string[]; answer: string[] };
export type Delivery = {
  rows: BatchRow[];
  complete: boolean;
  allocations: Allocation[];
};
export type Trace = {
  received: string[]; // verified source row IDs
  unknown: string[]; // unresolved source row IDs
  missing: string[]; // proven not received
};
export const defaultRules = (): BatchRules => ({
  mode: "both",
  key: "group",
  precision: 2,
  rounding: "unknown",
  duplicates: [],
  splits: false,
  citations: false,
});
