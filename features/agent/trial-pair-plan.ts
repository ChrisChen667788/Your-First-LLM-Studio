// One independently verified delivery, many dependent comparisons. Aliases stay in memory.
import type { LocateSeed } from "./locate-bridge";

export const sides = ["A", "B"] as const;
export type Side = (typeof sides)[number];
export type Place = "first" | "middle" | "last" | "original";
export type Form = {
  rows: string;
  target: string;
  A: string;
  B: string;
  evidence: string;
  settings: string;
  rounds: string;
  reorderable: boolean;
};
export const blankForm = (): Form => ({
  rows: "",
  target: "",
  A: "",
  B: "",
  evidence: "",
  settings: "",
  rounds: "2",
  reorderable: false,
});
export const exercise = (): Form => ({
  rows: "0011 0012 0013",
  target: "0012",
  A: "A-1",
  B: "B-1",
  evidence: "M5",
  settings: "S1",
  rounds: "2",
  reorderable: true,
});

export type Arrangement = { place: Place; rows: string[]; position: number; original: boolean };
export type Slot = {
  id: string;
  round: number;
  place: Place;
  side: Side;
  order: string;
  model: string;
  evidence: string;
  settings: string;
};
export type Plan = { layouts: Arrangement[]; rounds: number; slots: Slot[] };
export type Problem =
  "size" | "alias" | "repeat" | "target" | "models" | "conditions" | "rounds" | "permission";
export const alias = (s: string) => /^[\p{L}\p{N}][\p{L}\p{M}\p{N}_.-]{0,31}$/u.test(s);
export function seedBlock(seed: LocateSeed) {
  if (seed.changedSource) return "materials";
  if (
    !Number.isSafeInteger(seed.accepted) ||
    seed.accepted < 1 ||
    seed.unmatched !== 0 ||
    seed.pending !== 0 ||
    seed.missingAnswers !== 0
  )
    return "unresolved";
}
export function makePlan(form: Form): Problem | Plan {
  const rows = form.rows.trim().split(/\s+/u);
  if (rows.length < 3 || rows.length > 60) return "size";
  if (rows.some((x) => !alias(x))) return "alias";
  const normalized = rows.map((x) => x.normalize("NFC"));
  if (new Set(normalized).size !== rows.length) return "repeat";
  const index = rows.indexOf(form.target.trim());
  if (index < 0) return "target";
  if (!alias(form.A) || !alias(form.B) || form.A.normalize("NFC") === form.B.normalize("NFC"))
    return "models";
  if (!alias(form.evidence) || !alias(form.settings)) return "conditions";
  if (!/^[1-5]$/.test(form.rounds)) return "rounds";
  if (!form.reorderable) return "permission";
  const rounds = Number(form.rounds);
  const positions: Array<[Place, number]> = [
    ["first", 0],
    ["middle", Math.floor((rows.length - 1) / 2)],
    ["last", rows.length - 1],
  ];
  if (!positions.some(([, i]) => i === index)) positions.push(["original", index]);
  const layouts = positions.map(([place, i]) => {
    const reordered = rows.slice();
    const [target] = reordered.splice(index, 1);
    reordered.splice(i, 0, target);
    return { place, position: i + 1, rows: reordered, original: index === i };
  });
  const slots: Slot[] = [];
  for (let round = 1; round <= rounds; round++) {
    layouts.forEach(({ place, rows }, i) => {
      for (const side of (i + round) % 2 ? sides : [...sides].reverse()) {
        slots.push({
          id: place + "-" + round + "-" + side,
          round,
          place,
          side,
          model: form[side],
          order: rows.join(","),
          evidence: form.evidence,
          settings: form.settings,
        });
      }
    });
  }
  return { layouts, rounds, slots };
}

export const header = ["slot", "model", "evidence", "settings", "order", "request", "source", "grade"].join(
  "\t",
);
export const sources = ["fresh", "prefix", "cached", "clipped", "unknown"] as const;
export const grades = ["ok", "wrong", "spill", "forbidden", "unknown"] as const;
export type Source = (typeof sources)[number];
export type Grade = (typeof grades)[number];
export const line = (slot: Slot, request = "", source: Source | "" = "", grade: Grade | "" = "") =>
  [slot.id, slot.model, slot.evidence, slot.settings, slot.order, request, source, grade].join("\t");
export const template = (plan: Plan) => [header, ...plan.slots.map((s) => line(s))].join("\n");

export type Scenario = "fixed" | "middle" | "spill" | "flaky" | "gap" | "forbidden";
export function rehearsal(seed: LocateSeed, plan: Plan, scenario: Scenario) {
  if (!seed.sample) throw new Error("demo");
  return [
    header,
    ...plan.slots.map((s, i) => {
      const original = s.place === "middle" && s.side === "A";
      const candidate = s.place === "middle" && s.side === "B";
      let grade: Grade = original ? "wrong" : "ok";
      if (scenario === "middle" && candidate) grade = "wrong";
      if (scenario === "spill" && s.place === "last" && s.side === "B") grade = "spill";
      if (scenario === "flaky" && candidate && s.round === 1) grade = "wrong";
      if (scenario === "forbidden" && candidate && s.round === 2) grade = "forbidden";
      if (scenario === "gap" && candidate && s.round === 2) return line(s);
      return line(s, "r" + (i + 1), "fresh", grade);
    }),
  ].join("\n");
}
export type Rejection =
  | "tooLong"
  | "columns"
  | "slot"
  | "receipt"
  | "source"
  | "grade"
  | "model"
  | "evidence"
  | "settings"
  | "order"
  | "conflict"
  | "reused";
export type Receipt = { slot: Slot; source: Source; grade: Grade; row: number; request: string };
export type ProblemRow = { row: number; reason: Rejection };
export type Ledger = { accepted: Map<string, Receipt>; errors: ProblemRow[]; duplicates: number };
export const maxLength = 180000;

// Input is strictly TSV. Row numbers are kept only for local corrections. Never silently
// choose a preferred run for one slot or prefer the first instance of a request id.
export function readReceipts(plan: Plan, raw: string): Ledger {
  const errors: ProblemRow[] = [];
  const accepted = new Map<string, Receipt>();
  const lines = raw.replace(/^\ufeff/u, "").split(/\r\n?|\n/);
  if (raw.length > maxLength || lines.length > 256)
    return { accepted, errors: [{ row: 1, reason: "tooLong" }], duplicates: 0 };
  const bySlot = new Map<string, Set<string>>();
  const byRequest = new Map<string, Set<string>>();
  const slots = new Map(plan.slots.map((s) => [s.id, s]));
  const unique = new Set<string>();
  const records: Receipt[] = [];
  let duplicates = 0;
  function add(index: Map<string, Set<string>>, key: string, value: string) {
    if (!index.has(key)) index.set(key, new Set());
    index.get(key)!.add(value);
  }
  lines.forEach((l, i) => {
    const row = i + 1;
    if ((i === 0 && l === header) || !l.trim()) return;
    const reject = (reason: Rejection) => {
      errors.push({ row, reason });
    };
    const cells = l.split("\t");
    const [id, model, evidence, settings, order, request, source, grade] = cells;
    const slot = slots.get(id);
    if (!slot) return reject("slot");
    // A spreadsheet may omit trailing empty cells from planned rows.
    if (cells.length < 5 || cells.length > 8) return reject("columns");
    if (request && alias(request)) {
      add(bySlot, id, l);
      add(byRequest, request.normalize("NFC"), id);
    }
    if (model !== slot.model) return reject("model");
    if (evidence !== slot.evidence) return reject("evidence");
    if (settings !== slot.settings) return reject("settings");
    if (order !== slot.order) return reject("order");
    if (!request && !source && !grade) return;
    if (!request || !alias(request)) return reject("receipt");
    if (!(sources as readonly string[]).includes(source)) return reject("source");
    if (!(grades as readonly string[]).includes(grade)) return reject("grade");
    if (unique.has(l)) {
      duplicates++;
      return;
    }
    unique.add(l);
    records.push({ slot, source: source as Source, grade: grade as Grade, row, request });
  });
  for (const item of records) {
    const { slot, row, request } = item;
    if (byRequest.get(request.normalize("NFC"))!.size > 1) errors.push({ row, reason: "reused" });
    else if (bySlot.get(slot.id)!.size > 1) errors.push({ row, reason: "conflict" });
    else accepted.set(slot.id, item);
  }
  errors.sort((a, b) => a.row - b.row);
  return { accepted, errors, duplicates };
}
