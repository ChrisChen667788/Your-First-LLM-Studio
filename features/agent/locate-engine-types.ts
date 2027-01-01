import type { Region } from "./finding-types";

export const locateFields = ["key", "group", "order", "period", "unit", "status", "value", "ignore"] as const;
export type LocateField = (typeof locateFields)[number];
export const locateReasons = [
  "key",
  "group",
  "order",
  "period",
  "unit",
  "field",
  "phrase",
  "qualifier",
  "status",
  "role",
  "mapping",
  "missing",
  "duplicate",
  "partial",
  "truncated",
  "new",
  "format",
] as const;
export type LocateReason = (typeof locateReasons)[number];
export type LocateRole = "final" | "example" | "draft" | "unknown";
export type LocatePage = {
  id: string;
  kind: Region["kind"];
  text: string;
  truncated?: boolean;
  role?: LocateRole;
  mapping?: Record<string, LocateField>;
};
export type LocateClues = Partial<
  Record<"key" | "group" | "order" | "period" | "unit" | "field" | "qualifier" | "phrase", string>
>;
export type LocateColumn = {
  id: string;
  page: string;
  label: string;
  suggested?: LocateField;
  duplicate: boolean;
};
export type LocateCell = {
  column: string;
  start: number;
  end: number;
  text: string;
  path: string;
};
export type LocateItem = {
  id: string;
  page: string;
  start: number;
  end: number;
  text: string;
  heading: string;
  path: string;
  role: LocateRole;
  matched: LocateReason[];
  conflicts: LocateReason[];
  risk: number;
  formatOnly: boolean;
  extra: boolean;
  batch: boolean;
  fields: Partial<Record<LocateField, string>>;
  cells: LocateCell[];
};
export type LocateResult = {
  columns: LocateColumn[];
  items: LocateItem[];
  truncated: boolean;
  ambiguous: boolean;
};
