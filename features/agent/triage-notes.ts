import { z } from "zod";
import type { Binding } from "./triage-anchor";
import type { IntentReview, Requirement, TriageLine } from "./triage-types";

export const checks = [
  "request",
  "compression",
  "render",
  "engine",
  "host",
  "query",
  "budget",
  "response",
] as const;
export type Check = (typeof checks)[number];
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const pos = z.number().int().min(0).max(10000000);
const mark = z.strictObject({
  role: z.enum(["goal", "quantity", "hold"]),
  turn: pos.positive(),
  begin: pos,
  end: pos.positive(),
});
const noteSchema = z.strictObject({
  workspace: hash,
  session: hash,
  anchor: hash,
  version: hash,
  id: z.uuid(),
  edit: z.uuid(),
  turn: pos.positive(),
  step: pos,
  demo: z.boolean(),
  symptom: z.enum(["revision", "missing", "execution"]),
  next: z.array(z.enum(checks)).min(1).max(checks.length),
  marks: z.array(mark).max(32),
  uncertain: z.boolean(),
  study: z
    .strictObject({
      decision: z.enum(["reply", "proposal"]),
      criteria: z
        .array(z.enum(["quantity", "hold", "claim"]))
        .min(1)
        .max(3),
      pick: z.strictObject({
        turn: pos.positive(),
        position: pos,
        mode: z.enum(["restore", "remove", "quantity", "position", "paraphrase", "noise"]),
      }),
      design: hash,
    })
    .optional(),
  closed: z.enum(["query", "response", "kept", "lost"]).optional(),
});
export type Note = z.infer<typeof noteSchema>;
const data = z.strictObject({ schema: z.literal(1), cases: z.array(noteSchema).max(64) });
export const storageName = "first-llm-studio:triage:1";
export function readNotes(raw: string | null): Note[] {
  if (raw == null) return [];
  if (raw.length > 262144) throw Error("size");
  const records = data.parse(JSON.parse(raw)).cases;
  if (
    new Set(records.map((n) => n.id)).size !== records.length ||
    records.some(
      (r) => !r.next.length || new Set(r.next).size !== r.next.length || r.marks.some((m) => m.begin >= m.end),
    )
  )
    throw Error("invalid");
  return records;
}
export function checkpoint(lines: TriageLine[], intent: IntentReview) {
  const marks: Note["marks"] = [];
  for (const r of intent.accepted) {
    const sentence = lines.find((l) => l.turn === r.turn)?.text;
    if (!sentence || !r.text) continue;
    const begin = sentence.indexOf(r.text);
    if (begin < 0 || begin !== sentence.lastIndexOf(r.text)) continue;
    marks.push({ role: r.role, turn: r.turn, begin, end: begin + r.text.length });
  }
  return { marks, uncertain: intent.uncertain || marks.length !== intent.accepted.length };
}
export function materialize(n: Note, b: Binding, lines: TriageLine[]) {
  if (n.version !== b.version || n.anchor !== b.anchor || n.workspace !== b.workspace || n.session !== b.session)
    return;
  const result: Requirement[] = [];
  for (const m of n.marks) {
    const line = lines.find((l) => l.turn === m.turn)?.text;
    if (!line || m.end > line.length || m.begin >= m.end) return;
    result.push({ turn: m.turn, role: m.role, text: line.slice(m.begin, m.end) });
  }
  return result;
}
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export function propose(base: Note, local: Note, remote: Note) {
  if (
    [local, remote].some(
      (r) =>
        r.id !== base.id ||
        r.version !== base.version ||
        r.anchor !== base.anchor ||
        r.session !== base.session ||
        r.workspace !== base.workspace ||
        r.symptom !== base.symptom,
    )
  )
    return;
  const merged = { ...remote };
  const conflicts: Requirement["role"][] = [];
  for (const role of ["goal", "quantity", "hold"] as const) {
    const forRole = (n: Note) => n.marks.filter((m) => m.role === role);
    const [before, here, there] = [base, local, remote].map(forRole);
    if (equal(here, before)) continue;
    if (!equal(there, before) && !equal(here, there)) {
      conflicts.push(role);
      continue;
    }
    merged.marks = [...merged.marks.filter((m) => m.role !== role), ...here];
  }
  if (!equal(merged.marks, remote.marks)) delete merged.study;
  merged.next = [...new Set([...local.next, ...remote.next])];
  merged.uncertain = local.uncertain || remote.uncertain;
  if (local.closed !== remote.closed || conflicts.length) delete merged.closed;
  return { merged, conflicts };
}
export type Change =
  | { status: "saved"; notes: Note[] }
  | { status: "deleted" | "duplicate" | "full" }
  | { status: "other"; remote: Note };
export function updateNotes(records: Note[], base: Note | undefined, write: Note | undefined): Change {
  const current = base && records.find((n) => n.id === base.id);
  if (base && !current) return { status: "deleted" };
  if (current && current.edit !== base?.edit) return { status: "other", remote: current };
  if (!base && write && records.some((n) => n.anchor === write.anchor && n.symptom === write.symptom))
    return { status: "duplicate" };
  const notes = records.filter((n) => n.id !== base?.id);
  if (write) {
    if (notes.length >= 64) return { status: "full" };
    notes.unshift(noteSchema.parse({ ...write, edit: crypto.randomUUID() }));
  }
  return { status: "saved", notes };
}
// Hold a browser origin lock through compare-and-write. Never overwrite
// malformed records, resurrect a removed case, or silently resolve a conflict.
export function persist(base: Note | undefined, write?: Note): Promise<Change> {
  return navigator.locks.request(storageName, () => {
    const result = updateNotes(readNotes(localStorage.getItem(storageName)), base, write);
    if (result.status === "saved") {
      const raw = JSON.stringify({ schema: 1, cases: result.notes });
      readNotes(raw);
      localStorage.setItem(storageName, raw);
    }
    return result;
  });
}
