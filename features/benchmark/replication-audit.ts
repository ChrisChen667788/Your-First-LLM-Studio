import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";
import { loadCurve, taskDrift } from "./device-insights";
import type { Receipt } from "./device-receipt";
import { replicate, type RepeatEntry } from "./device-replication";

export type Assignment = { operator: number; machine: number };
export type Assignments = Partial<Record<number, Assignment>>;
export const blank: Assignment = { operator: 0, machine: 0 };
type System = "mac" | "linux" | "windows" | "other";
const system = (r: Receipt): System => {
  switch (r.controller.platform) {
    case "darwin": return "mac";
    case "linux": return "linux";
    case "win32": return "windows";
    default: return "other";
  }
};

function knownChip(value: string | null) {
  const name = value?.trim().toLowerCase().replace(/\s+/g, " ");
  return name && !["unknown", "unavailable", "n/a", "null", "none", "generic"].includes(name) ? name : null;
}

// The controller is not necessarily the inference host. A different OS can be a
// dual boot. Neither a matching spec nor a clock is a device identifier.
export function environment(a: Receipt, b: Receipt) {
  const local = [a, b].every(r => r.execution.source === "user-declared-local");
  const chipA = knownChip(a.controller.chip), chipB = knownChip(b.controller.chip);
  const known = local && !!chipA && !!chipB && a.controller.memoryGiB > 0 && b.controller.memoryGiB > 0;
  const family = local && ![system(a), system(b)].includes("other");
  return {
    chip: known ? chipA === chipB : null,
    memory: known ? a.controller.memoryGiB === b.controller.memoryGiB : null,
    os: family ? system(a) === system(b) : null,
    arch: local && [a,b].every(r=>["arm64","x64","ia32","arm"].includes(r.controller.arch))
      ? a.controller.arch === b.controller.arch : null,
    release: family && system(a) === system(b) ? a.controller.release === b.controller.release : null,
    sensor: a.pressure?.sensor && b.pressure?.sensor ? a.pressure.sensor === b.pressure.sensor : null,
    warm: a.residencyBeforeWarmup && b.residencyBeforeWarmup &&
      a.residencyBeforeWarmup !== "unknown" && b.residencyBeforeWarmup !== "unknown"
      ? a.residencyBeforeWarmup === b.residencyBeforeWarmup : null,
  };
}

function validGroup(n: number) { return Number.isInteger(n) && n > 0 && n <= 9; }

export function auditReplicas(base: Receipt, entries: RepeatEntry[], assignments: Assignments, directOnly = false) {
  const status = replicate(base, entries, directOnly).status;
  const read = (slot: number) => assignments[slot] ?? blank;
  const runs = entries.flatMap((entry, i) => "run" in entry ? [{
    run: entry.run, slot:entry.slot, ...read(entry.slot), matching: !status[i].reason,
    direct: status[i].direct, diff: environment(base,entry.run),
  }] : []);
  const conflicting = new Set<number>();
  const candidates = runs.filter(r=>r.matching);
  const declared = [{run:base,machine:1}, ...candidates];
  for (const row of candidates) {
    if (!validGroup(row.machine)) continue;
    if (declared.some(other=>{
      if (other.machine !== row.machine) return false;
      const d = environment(row.run,other.run);
      return d.chip === false || d.memory === false;
    })) conflicting.add(row.machine);
  }
  const assessed = runs.map(row => {
    const {diff,operator,machine} = row;
    const reason = !row.matching ? "excluded" : !row.direct ? "indirect"
      : !validGroup(machine) || !validGroup(operator) ? "unassigned"
      : conflicting.has(machine) ? "conflict"
      : diff.chip == null || diff.os == null || diff.arch == null ? "unknown"
      : machine === 1 ? "sameDevice" : operator === 1 ? "sameOperator" : "reported";
    return { ...row, reason } as const;
  });
  const reported = assessed.filter(row => row.reason === "reported");
  const platforms = new Set(reported.map(row=>system(row.run)));
  const operators = new Set(reported.map(row=>row.operator)).size;
  const machines = new Set(reported.map(row=>row.machine)).size;
  return {assessed, included:candidates.length, operators, machines, reported:reported.length,
    platforms, crossOS: reported.filter(row=>row.diff.os === false).length,
    conflict:conflicting.size > 0};
}

// Compare each task across all complete windows before counting flips.
// A row can have more wrong answers and more late answers at once.
export function compareRepeatTasks(a: Receipt, b: Receipt, level:number) {
  if (!replicate(a,[{slot:1,run:b}]).valid) return null;
  const x = taskDrift(a,level), y = taskDrift(b,level);
  const ca = loadCurve(a).find(r=>r.level===level), cb = loadCurve(b).find(r=>r.level===level);
  if (!ca || !cb) return null;
  const delta = (before:number|null, after:number|null) => before == null || after == null ? null : after-before;
  const tasks = x && y ? x.map((row,i)=>{
    const next = y[i];
    return { task:row.task, before:row.passed, after:next.passed, wrong:next.wrong-row.wrong,
      late:next.late-row.late, unstable:!row.stable || !next.stable,
      missed:row.passed===0 && next.passed===0,
      direction:next.passed === row.passed ? "equal" : next.passed > row.passed ? "gain" : "loss" };
  }) : null;
  return {tasks, rate:delta(ca.rate,cb.rate), p95:delta(ca.p95,cb.p95),
    first:ca.source && ca.source === cb.source ? delta(ca.first,cb.first) : null,
    kept:delta(ca.kept,cb.kept), windows:a.recipe.windows};
}

// Only broad, explicitly enabled categories may leave this tab. The recipient
// cannot reconstruct a private receipt or combine aggregates as distinct users.
export function cohortSummary(data: ReturnType<typeof auditReplicas>, selected:number, includeOS:boolean) {
  return {
    schema:"studio.replication-counts.v1",
    scope:"self-reported-repeats",
    submitted:selected, comparable:data.included, reported:data.reported,
    operators:data.operators, machines:data.machines,
    ...(includeOS ? {systems: (["mac","linux","windows"] as const).filter(s=>data.platforms.has(s)),
      otherOS:data.crossOS} : {}),
  };
}
export type CohortSummary = ReturnType<typeof cohortSummary>;
export function readCohortSummary(text:string): CohortSummary {
  function ensure(v:unknown): asserts v { if(!v) throw Error("Invalid count summary"); }
  ensure(text.length>0 && text.length<=2048);
  const row = JSON.parse(text);
  ensure(row && typeof row === "object" && !Array.isArray(row));
  const extra = Object.hasOwn(row,"systems");
  const keys = ["schema","scope","submitted","comparable","reported","operators","machines",
    ...(extra ? ["systems","otherOS"] : [])];
  ensure(Object.keys(row).length===keys.length && keys.every(k=>Object.hasOwn(row,k)) &&
    countJsonMembers(text,true)===keys.length && row.schema==="studio.replication-counts.v1" &&
    row.scope==="self-reported-repeats");
  const {submitted,comparable,reported,operators,machines,systems,otherOS}=row;
  ensure([submitted,comparable,reported,operators,machines].every(n=>Number.isSafeInteger(n)&&n>=0));
  ensure(submitted>0 && submitted<=8 && reported<=comparable && comparable<=submitted);
  ensure([operators,machines].every(n=>n<=reported && (n>0)===(reported>0)));
  if(extra) {
    ensure(Array.isArray(systems) && systems.every(s=>["mac","linux","windows"].includes(s)));
    ensure(systems.length===new Set(systems).size && systems.length<=reported && (systems.length>0)===(reported>0));
    ensure(Number.isSafeInteger(otherOS) && otherOS>=0 && otherOS<=reported);
    ensure(otherOS>=systems.length-1 && (otherOS===0 || otherOS===reported || systems.length>1));
  }
  return row;
}
