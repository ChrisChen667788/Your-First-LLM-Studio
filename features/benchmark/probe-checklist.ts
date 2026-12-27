import { z } from "zod";
import { jsonProbeSchema, probeSlot, type ProbeReport, type ProbeRow } from "./json-probe";
import { parseBoundedJson } from "./local-load-import";
import { differentConditions } from "./probe-stability";

export const checklistBytes = 1024;
const checklistSchema = "studio.total-checklist.v1";
const payload = z.strictObject({
  schema: z.literal(checklistSchema),
  probe: z.literal(jsonProbeSchema),
  rounds: z.number().int().min(1).max(4),
  confirmed: z.array(z.number().int().positive()).min(1).max(32),
}).refine(({ confirmed, rounds }) => confirmed.every((id,i) => id <= rounds * 8 && (!i || id > confirmed[i-1])));

type ChecklistResult = "passed" | "format" | "value" | "truncated" | "filtered" | "empty" | "stopped" | "missing";
function result(r?: ProbeRow):ChecklistResult {
  if (!r) return "missing";
  if (!r.detail) return "stopped";
  switch (r.outcome) {
    case "correct": return "passed";
    case "format": case "value": case "truncated": case "filtered": case "empty": return r.outcome;
    default: return "stopped";
  }
}

// json-probe validates every row against the schedule. A stopped report still
// has the same planned slots, including rows that were never dispatched.
export function checklistRows(first: ProbeReport, second: ProbeReport) {
  if (differentConditions(first,second).length) return [];
  return Array.from({ length: first.rounds * 8 }, (_, index) => {
    const a = result(first.rows[index]), b = result(second.rows[index]);
    return { ...probeSlot(index), id: index + 1, a, b, candidate: a !== "passed" || b !== "passed" };
  });
}

export function checklistFile(rounds: number, confirmed: number[]) {
  return payload.parse({ schema: checklistSchema, probe: jsonProbeSchema, rounds, confirmed: ordered(confirmed) });
}

export function parseChecklist(text: string, rounds: number) {
  const raw = parseBoundedJson(text,checklistBytes);
  // Check numeric tokens before relying on JS numbers. Rounding 1.000...01
  // to 1 must never select a different task.
  if (/[.eE+-]/.test(text.replace(/"(?:[^"\\]|\\.)*"/g, ""))) throw Error("Invalid index");
  const parsed = payload.parse(raw);
  if (parsed.rounds !== rounds) throw Error("Different schedules");
  return parsed.confirmed;
}

function ordered(ids:number[]) { return [...ids].sort((a,b) => a-b); }
function without(ids:number[], remove:number[]) { return ids.filter(id => !remove.includes(id)); }
export function checklistDiff(current:number[], incoming:number[]) {
  return {
    additions: without(incoming,current),
    overlap: incoming.filter(id => current.includes(id)),
    retained: without(current,incoming),
  };
}

type Preview = { ticket:number; ids?:number[]; error?:boolean };
export type ChecklistState = { confirmed:number[]; reviewed:number[]; undo:number[]; preview?:Preview };
export const emptyChecklist:ChecklistState = { confirmed:[], reviewed:[], undo:[] };
type Action = { type:"start"; ticket:number }
  | { type:"settled"; ticket:number; ids?:number[] }
  | { type:"cancel" | "merge" | "undo" }
  | { type:"toggle" | "review"; id:number };

// Only the latest file may reach preview. Neither reading nor previewing a
// file changes the queue. Undo subtracts only the most recent additions.
export function checklistReducer(state:ChecklistState, action:Action):ChecklistState {
  const { confirmed, reviewed, undo, preview } = state;
  switch (action.type) {
    case "start": return { ...state, preview:{ticket:action.ticket} };
    case "settled":
      return preview?.ticket !== action.ticket ? state :
        { ...state, preview:{ ticket:action.ticket, ids:action.ids, error:!action.ids } };
    case "cancel": return { confirmed, reviewed, undo };
    case "merge": {
      if (!preview?.ids) return state;
      const { additions } = checklistDiff(confirmed,preview.ids);
      if (!additions.length) return state;
      return { confirmed:ordered([...confirmed,...additions]), reviewed, undo:additions };
    }
    case "undo":
      return { confirmed:without(confirmed,undo), reviewed:without(reviewed,undo), undo:[] };
    case "toggle": {
      const id = action.id;
      return confirmed.includes(id)
        ? { confirmed:without(confirmed,[id]), reviewed:without(reviewed,[id]), undo:without(undo,[id]) }
        : { confirmed:ordered([...confirmed,id]), reviewed, undo };
    }
    case "review":
      if (!confirmed.includes(action.id)) return state;
      return { ...state, reviewed:reviewed.includes(action.id)
        ? without(reviewed,[action.id]) : ordered([...reviewed,action.id]) };
  }
}
