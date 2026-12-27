import { z } from "zod";
import { parseBoundedJson } from "./local-load-import";
import { services, failures } from "./local-load";
import { conflictingModes, matches, outputLimit, sample } from "./load-observations";

export const jsonProbeSchema = "studio.total-pairs.v1";
export const probeByteLimit = 64 * 1024;
const errors = z.enum([...failures,"rejected"]);
export type ProbeError = z.infer<typeof errors>;
const arm = z.enum(["prompt","schema"]);
type Arm = z.infer<typeof arm>;
const row = z.strictObject({
  arm, task:z.number().int().min(1).max(4), round:z.number().int().min(1).max(4),
  ms:z.number().int().min(0).max(3600000),
  outcome:z.union([z.enum(["correct","format","value","filtered","empty","truncated"]),errors]),
  detail:sample.nullable(),
});
const report = z.strictObject({
  schema:z.literal(jsonProbeSchema), service:z.enum(services), outputLimit:z.literal(outputLimit),
  rounds:z.number().int().min(1).max(4), budgetMs:z.number().int().min(1000).max(1800000),
  timeoutMs:z.number().int().min(100).max(300000),
  stopped:errors.nullable(), rows:z.array(row).max(32),
});
export type ProbeReport = z.infer<typeof report>;
export type ProbeRow = ProbeReport["rows"][number];

export function probeSlot(index:number) {
  const pair=Math.floor(index/2), round=Math.floor(pair/4)+1, task=pair%4+1;
  const arm:Arm=(round+task+index)%2===0?"prompt":"schema";
  return {arm,round,task};
}

export function parseProbe(source:string) {
  const data=report.parse(parseBoundedJson(source,probeByteLimit));
  const planned=data.rounds*8, n=data.rows.length;
  function invalid():never { throw Error("Inconsistent comparison"); }
  if(n>planned || (!data.stopped && n!==planned)) invalid();
  data.rows.forEach((r,i)=>{
    const pos=probeSlot(i);
    if(pos.task!==r.task || pos.round!==r.round || pos.arm!==r.arm) invalid();
    const detail=r.detail;
    if(!detail) {
      if(i!==n-1 || r.outcome!==data.stopped) invalid();
      return;
    }
    if(errors.safeParse(r.outcome).success || detail.index!==i || detail.width!==1 || r.outcome==="rejected" ||
      !matches({index:i,ms:r.ms,startMs:null,visibleMs:null,firstMs:null,tokens:null,outcome:r.outcome},detail,"json")) invalid();
  });
  if(data.stopped && n && data.rows[n-1].detail &&
    (n===planned || !["budget","cancelled"].includes(data.stopped))) invalid();
  return data;
}

export function summarizeProbe(data:ProbeReport) {
  const planned=data.rounds*4;
  function side(arm:Arm) {
    const attempts=data.rows.filter(r=>r.arm===arm);
    const ok=attempts.filter(r=>r.outcome==="correct");
    return {attempts:attempts.length, complete:attempts.filter(r=>r.detail).length, correct:ok.length,
      fenced:attempts.filter(r=>r.detail?.unfenced==="correct").length, first:attempts[0]??null};
  }
  const pairs=Array.from({length:planned},(_,i)=>{
    const slot=probeSlot(i*2);
    const [a,b]=data.rows.slice(i*2,i*2+2);
    const [prompt,schema]=slot.arm==="prompt"?[a,b]:[b,a];
    const change=!prompt?.detail || !schema?.detail?"missing":prompt.outcome==="correct"?
      schema.outcome==="correct"?"both":"lost":schema.outcome==="correct"?"fixed":"neither";
    return {...slot,prompt,schema,change} as const;
  });
  const count=(change:typeof pairs[number]["change"])=>pairs.filter(p=>p.change===change).length;
  const missing=count("missing");
  const modeConflict=conflictingModes(data.rows.map(r=>r.detail));
  return {planned,paired:planned-missing,missing,prompt:side("prompt"),schema:side("schema"),
    fixed:count("fixed"),lost:count("lost"),both:count("both"),neither:count("neither"),pairs,
    modeConflict,comparable:!modeConflict && missing===0 && data.rows.every(r=>r.detail?.echoed) && data.rounds%2===0};
}
