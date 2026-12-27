import { at, object } from "./contract-json";

export type Change = {
  kind: "added" | "removed" | "numericText" | "nullable" | "changed" | "resized";
  path: string;
  before: string;
  after: string;
};

function type(v: unknown): string {
  return Array.isArray(v) ? "array" : v === null ? "null" : typeof v;
}

// Input is already bounded, parsed and checked for repeated keys. Compare
// decoded shape only. Array slots are positional, never fuzzy record matches.
export function drift(left: unknown, right: unknown) {
  const first: Change[] = [];
  let total = 0;
  const add = (kind: Change["kind"], path: string, before: string, after: string) => {
    total++;
    if (first.length < 5) first.push({ kind, path, before, after });
  };
  function visit(a: unknown, b: unknown, path: string) {
    const before = type(a), after = type(b);
    if (before !== after) {
      const kind = a === null || b === null ? "nullable"
        : (before === "number" && after === "string") || (before === "string" && after === "number")
          ? "numericText" : "changed";
      add(kind, path, before, after);
    } else if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) add("resized", path, String(a.length), String(b.length));
      for (let i = 0; i < Math.min(a.length, b.length); i++) visit(a[i], b[i], at(path, i));
    } else if (object(a) && object(b)) {
      for (const key of Object.keys(a)) {
        if (!Object.hasOwn(b, key)) add("removed", at(path, key), type(a[key]), "—");
        else visit(a[key], b[key], at(path, key));
      }
      for (const key of Object.keys(b)) {
        if (!Object.hasOwn(a, key)) add("added", at(path, key), "—", type(b[key]));
      }
    }
  }
  visit(left, right, "");
  return { first, total };
}
