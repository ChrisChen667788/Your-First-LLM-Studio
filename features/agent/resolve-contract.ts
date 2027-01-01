import type { FairSides } from "./fair-workflow";
export type FactRule = {
  kind: "exact" | "forbid" | "quantity";
  value: string;
  unit: string;
  required: boolean;
};
export type FactRules = FactRule[];
export type FactDigest = {
  total: number;
  confirmed: number;
  unknown: number;
  risk: FairSides<boolean>;
  failed: FairSides<number>;
};
