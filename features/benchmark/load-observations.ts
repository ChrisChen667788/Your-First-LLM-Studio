import { z } from "zod";
import { failedLoad, type LoadRow, type LocalLoad } from "./local-load";

// Only closed, bounded values from one completed response. Never retain text,
// tool arguments, native errors, arbitrary finish labels or a provider model ID.
export const observationSchema = "studio.local-load.v3";
export const outputLimit = 96;
const token = z.number().int().min(0).max(1_000_000).nullable();
export const sample = z.strictObject({
  width:z.number().int().min(0).max(4),
  index:z.number().int().min(-4).max(127),
  source:z.enum(["upstream","buffered","non-stream","observed"]),
  finish:z.enum(["stop","length","max_tokens","content_filter","end_turn","stop_sequence","eos","eos_token"]),
  mode:z.enum(["standard","thinking"]).nullable(),
  reasoning:z.boolean(),
  echoed:z.boolean(),
  shape:z.enum(["none","integer","object","decimal","fence","duplicate","extra","key","type","syntax","other"]),
  // A fence repair is a local counterfactual only. It cannot change row.outcome.
  unfenced:z.enum(["correct","value","format"]).nullable(),
  prompt:token, cached:token,
  catalogMs:z.number().int().min(0).max(3600000).nullable(),
});
export type SampleObservation = z.infer<typeof sample>;
const bundle = z.strictObject({
  outputLimit:z.literal(outputLimit),
  observations:z.array(sample.nullable()).max(388),
});
export type LoadObservations = z.infer<typeof bundle>;

export function orderedRequests(report:LocalLoad) {
  return [{width:0,rows:report.warmup},...report.batches]
    .flatMap(b=>b.rows.map(row=>({width:b.width,row})));
}

export function matches(r:LoadRow, o:SampleObservation, work:LocalLoad["plan"]["workload"]) {
  if ((o.source==="non-stream" || o.source==="buffered") && r.firstMs!==null) return false;
  if (o.cached!==null && o.prompt!==null && o.cached>o.prompt) return false;
  if (o.catalogMs!==null && o.catalogMs>r.ms) return false;
  if (o.shape==="none" && r.visibleMs!==null) return false;
  if (work==="arithmetic" ? ["object","extra","key","type","syntax","duplicate"].includes(o.shape)
    : ["integer","other"].includes(o.shape)) return false;
  const cut = o.finish==="length" || o.finish==="max_tokens";
  if ((o.finish==="content_filter") !== (r.outcome==="filtered") || cut !== (r.outcome==="truncated")) return false;
  if ((o.unfenced!==null)!==(r.outcome==="format" && o.shape==="fence")) return false;
  if (cut || o.finish==="content_filter") return true;
  if (r.outcome==="empty") return o.shape==="none";
  if (o.shape==="none") return false;
  const exactForm = o.shape==="integer" || o.shape==="object";
  return exactForm === (r.outcome==="correct" || r.outcome==="value");
}

export function readObservations(value:unknown, report:LocalLoad) {
  const parsed=bundle.parse(value);
  const requests=orderedRequests(report);
  if (parsed.observations.length!==requests.length || requests.some(({row,width},i)=>{
    const o=parsed.observations[i];
    if (failedLoad(row)) return o!==null;
    return !o || o.index!==row.index || o.width!==width || !matches(row,o,report.plan.workload);
  })) throw Error("Mismatched observations");
  return parsed;
}

export function observationRows(report:LocalLoad, measurements:LoadObservations) {
  return orderedRequests(report).map(({row,width},i)=>{
    const observed=measurements.observations[i];
    const beforeVisible=row.visibleMs===null || row.firstMs===null ? null : row.visibleMs-row.firstMs;
    return {row,width,observed,beforeVisible,
      noAnswer:observed?.shape==="none",
      limit:row.outcome==="truncated",
      unconfirmed:!!observed && !observed.echoed,
      hiddenOnly:!!observed?.reasoning && observed.shape==="none",
      noStream:observed?.source==="buffered" || observed?.source==="non-stream",
      afterCheck:observed?.catalogMs==null ? null : row.ms-observed.catalogMs,
    };
  });
}

export type ObservationRow = ReturnType<typeof observationRows>[number];
export const inspectionFilters=["issue","hidden","limit","structure","repair","missing","cache","all"] as const;
export type InspectionFilter=typeof inspectionFilters[number];

export function inspectObservation(r:ObservationRow, key:InspectionFilter) {
  switch (key) {
    case "issue":return r.row.outcome!=="correct";
    case "hidden":return r.hiddenOnly;
    case "limit":return r.limit;
    case "structure":return r.row.outcome==="format";
    case "repair":return r.observed?.unfenced==="correct";
    case "missing":return !!r.observed && (r.unconfirmed || r.row.visibleMs===null || r.observed.mode===null);
    case "cache":return (r.observed?.cached ?? 0)>0;
    case "all":return true;
  }
}

export function summarizeObservations(rows:ObservationRow[]) {
  const count=(test:(r:ObservationRow)=>boolean)=>rows.filter(test).length;
  const answered=count(r=>r.observed!==null);
  const measured=rows.flatMap(r=>r.observed?.prompt==null ? [] : [r.observed.prompt]);
  return {
    answered,
    failed:rows.length-answered,
    reasoning:count(r=>!!r.observed?.reasoning),
    noAnswer:count(r=>r.noAnswer),
    noStream:count(r=>r.noStream),
    echoed:count(r=>!!r.observed?.echoed),
    missingMode:count(r=>!!r.observed && r.observed.mode===null),
    limits:count(r=>r.limit),
    cutBefore:count(r=>r.limit && r.noAnswer),
    range:measured.length ? [Math.min(...measured),Math.max(...measured)] : [],
    promptCount:measured.length,
    cached:count(r=>(r.observed?.cached ?? 0)>0),
    cacheCount:count(r=>r.observed?.cached!=null),
  };
}

// The absence of a mode is not evidence for either standard or thinking.
// A positive contradiction makes shared capacity and paired deltas misleading.
export function conflictingModes(samples:(SampleObservation|null)[]) {
  return new Set(samples.map(s=>s?.mode).filter(Boolean)).size>1;
}
