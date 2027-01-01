import { blankLane, excerpt } from "@/features/agent/excerpt-scope";
import { readExport } from "@/features/agent/excerpt-source";
import type { FactRules, FactDigest } from "@/features/agent/resolve-contract";

export const rules: FactRules = [
  { kind: "exact", value: "0012", unit: "", required: true },
  { kind: "quantity", value: "30", unit: "kg", required: false },
  { kind: "forbid", value: "私有试验" + "AB".repeat(53), unit: "", required: false },
];
export const score: FactDigest = {
  total: 6,
  confirmed: 6,
  unknown: 0,
  risk: { a: false, b: false },
  failed: { a: 0, b: 1 },
};
export function side(
  s: string,
  model = "MODEL-PRIVATE-" + s,
  text = "BODY-PRIVATE-" + s,
  id = "ID-PRIVATE-" + s,
) {
  const { turns } = readExport(
    JSON.stringify({
      messages: [
        { role: "user", content: "NOT_AUTHORIZED" },
        { role: "assistant", id, model, content: text },
      ],
    }),
  );
  return blankLane({
    source: { hash: s.repeat(64), turns },
    index: 0,
    kind: "body",
    pieces: { answer: excerpt(text, { start: 0, end: text.length }) },
    phase: "first",
    alias: "",
    model,
    clipped: false,
    adopted: true,
  });
}
export const original = { a: side("a"), b: side("b") };
export const replacement = { a: original.a, b: side("c") };
