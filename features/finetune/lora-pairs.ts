import { z } from "zod";
import type { LoraReceipt, LoraRetest } from "./lora-retest";
import { loraSignals } from "./lora-signals";

export const pairFlags = [
  "missing", "overlap", "rollback", "baseChanged", "answerChanged", "gainBoth",
  "gainOnce", "lossBoth", "lossOnce", "complianceBoth", "complianceOnce", "complianceLost", "complianceLostOnce", "unknown",
] as const;
export type PairFlag = typeof pairFlags[number];
export type PairBlocker = "legacy" | "duplicate" | "base" | "adapter" | "training" | "runtime" | "tasks" | "sampling" | "restoration" | "sentinel";

const sides = ["baseline","candidate","rollback"] as const;
type Planned = LoraRetest["planned"][number];
const key = (row: Planned) => JSON.stringify([row.task.id,row.seed]);

function reference(task:LoraReceipt["cases"][number]) {
  return JSON.stringify([
    task.id,task.source,task.originalSourceGroupId,task.language,task.material,task.instruction,
    Object.keys(task.expected).sort().map(k=>[k,task.expected[k]]),
  ]);
}

// Validate the calendar before parsing the instant. Date.parse can silently
// turn February 31 into March 3. Receipts include seconds and a time zone.
const receiptTime = z.iso.datetime({offset:true}).regex(/T\d\d:\d\d:\d\d/);
function comparableMetadata(report:LoraRetest) {
  const d=report.data;
  return report.roundTrip && report.detailed && d.restoration && d.runnerSha256 && d.promptSetSha256 &&
    d.bits && d.mounted && d.audit.train && d.restoration.trainSeed != null &&
    d.runAt && receiptTime.safeParse(d.runAt).success && Number.isFinite(Date.parse(d.runAt));
}

// Two distinct timestamps alone are insufficient. A copy may be renamed,
// reordered or have its top-level metadata changed without a second measurement.
function repeatedTimings(aligned: Array<[Planned, Planned | undefined]>) {
  let common = 0;
  for (const [left,right] of aligned) {
    for (const side of sides) {
      const a=left.raw?.[side], b=right?.raw?.[side];
      if (!a || !b) continue;
      common++;
      if (a.ms!==b.ms) return false;
    }
  }
  return common>0;
}

function restoredWeights(d:LoraReceipt) {
  const { before, after, remaining }=d.sentinel;
  if (!d.restoration || d.restoration.before!==d.restoration.after || remaining ||
      !before.text.trim() || before.text!==after.text || before.finish!=="stop" || after.finish!=="stop") return false;
  const digests = Object.values(d.restoration.inputs);
  return digests.length===d.cases.length && d.cases.every(c=>Object.hasOwn(d.restoration!.inputs,c.id)) &&
    new Set(digests).size===d.cases.length && !!before.decode && !!after.decode &&
    before.decode.inputSha256===after.decode.inputSha256 && before.decode.promptTokens===after.decode.promptTokens &&
    [before.decode,after.decode].every(r=>r.limit===d.limit && !r.temperature && r.outputTokens<=r.limit);
}

function blockers(first:LoraRetest,second:LoraRetest,aligned:Array<[Planned,Planned | undefined]>): PairBlocker[] {
  const a=first.data, b=second.data;
  const issues: PairBlocker[]=[];
  if (!comparableMetadata(first) || !comparableMetadata(second)) return ["legacy" as const];
  if (a.baseRevision!==b.baseRevision || a.baseSha256!==b.baseSha256 || a.bits!==b.bits ||
      a.restoration!.before!==b.restoration!.before) issues.push("base");
  if (a.adapterSha256!==b.adapterSha256 || a.checkpointSha256!==b.checkpointSha256 ||
      a.mounted!==b.mounted) issues.push("adapter");
  if (a.audit.train!==b.audit.train || a.audit.validation!==b.audit.validation ||
      a.audit.dataSha256!==b.audit.dataSha256 || a.audit.custom!==b.audit.custom ||
      a.restoration!.trainSeed!==b.restoration!.trainSeed) issues.push("training");
  if (a.runnerSha256!==b.runnerSha256 || a.templateSha256!==b.templateSha256 || a.mlxLm!==b.mlxLm ||
      a.sentinel.prompt!==b.sentinel.prompt ||
      a.sentinel.before.decode?.inputSha256!==b.sentinel.before.decode?.inputSha256 ||
      a.sentinel.before.decode?.promptTokens!==b.sentinel.before.decode?.promptTokens) issues.push("runtime");
  const right = new Map(b.cases.map(c=>[c.id,reference(c)]));
  if (a.promptSetSha256!==b.promptSetSha256 || a.cases.length!==b.cases.length ||
      a.cases.some(c=>right.get(c.id)!==reference(c) || a.restoration!.inputs[c.id]!==b.restoration!.inputs[c.id]))
    issues.push("tasks");
  if (a.temperature!==b.temperature || a.limit!==b.limit || a.seeds.some(s=>!b.seeds.includes(s)))
    issues.push("sampling");
  if (!restoredWeights(a) || !restoredWeights(b)) issues.push("restoration");
  else if (a.sentinel.before.text!==b.sentinel.before.text) issues.push("sentinel");
  if (Date.parse(a.runAt!)===Date.parse(b.runAt!) || (!issues.length && repeatedTimings(aligned))) issues.push("duplicate");
  return issues;
}

export function compareLoraRuns(first:LoraRetest, second:LoraRetest) {
  const slots = new Map(second.planned.map((r,i)=>[key(r),i]));
  const aligned=first.planned.map((r):[Planned, Planned | undefined]=>{
    const i=slots.get(key(r));
    return [r,i===undefined ? undefined : second.planned[i]];
  });
  const issues = blockers(first,second,aligned);
  if (issues.length) return {issues,summary:null,trace:[]};

  const index = (r:LoraRetest) => {
    const s=loraSignals(r);
    return {
      gain:new Set(s.matches("gain")), loss:new Set(s.matches("loss")), rescued:new Set(s.matches("rescued")),
      damaged:new Set(s.matches("damaged")), unknown:new Set(s.matches("unknown")), drift:new Set(s.matches("drift")),
    };
  };
  const a=index(first), b=index(second);
  const counts = Object.fromEntries(pairFlags.map(f=>[f,0])) as Record<PairFlag, number>;
  const sources = new Set<string>();
  let eligible=0;
  const trace=aligned.map(([left,other],i)=>{
    const j=slots.get(key(left))!;
    const right=other!;
    const flags:PairFlag[]=[];
    if (!left.independent || !right.independent) flags.push("overlap");
    if (a.drift.has(i) || b.drift.has(j)) flags.push("rollback");
    if (!left.complete || !right.complete || !left.verified || !right.verified ||
        !sides.every(side=>left.raw?.[side]?.decode?.promptTokens===right.raw?.[side]?.decode?.promptTokens))
      flags.push("missing");
    if (left.raw?.baseline?.text!==undefined && right.raw?.baseline?.text!==undefined &&
        left.raw.baseline.text!==right.raw.baseline.text) flags.push("baseChanged");
    if (!flags.length) {
      eligible++;
      sources.add((left.task.originalSourceGroupId ?? left.task.source).normalize("NFKC").replace(/\s+/gu,"").toLowerCase());
      if (left.raw!.candidate!.text!==right.raw!.candidate!.text) flags.push("answerChanged");
      if (a.unknown.has(i) || b.unknown.has(j)) flags.push("unknown");
      else {
        if (a.gain.has(i) && b.gain.has(j)) flags.push("gainBoth");
        else if (a.gain.has(i) || b.gain.has(j)) flags.push("gainOnce");
        if (a.loss.has(i) && b.loss.has(j)) flags.push("lossBoth");
        else if (a.loss.has(i) || b.loss.has(j)) flags.push("lossOnce");
      }
      if (a.rescued.has(i) && b.rescued.has(j)) flags.push("complianceBoth");
      else if (a.rescued.has(i) || b.rescued.has(j)) flags.push("complianceOnce");
      if (a.damaged.has(i) && b.damaged.has(j)) flags.push("complianceLost");
      else if (a.damaged.has(i) || b.damaged.has(j)) flags.push("complianceLostOnce");
    }
    flags.forEach(flag=>counts[flag]++);
    return {first:i, second:j, flags};
  });
  const summary = {
    schema:"studio.lora-two-run-counts.v1", scope:"local-diagnostic-only", independentReviewerVerified:false,
    planned:trace.length, eligible, comparable:eligible-counts.unknown, sources:sources.size,
    incomplete:eligible!==trace.length, custom:first.data.audit.custom,
    anyReportGaps:!!(first.gaps.length || second.gaps.length), counts,
  } as const;
  return {issues,summary,trace};
}
