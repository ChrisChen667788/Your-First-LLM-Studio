import { z } from "zod";
import { extractionSchema,type ExtractionPolicy } from "./extraction-probe";
import type { ReceiptComparison } from "./receipt-comparison";
import { parseBoundedJson } from "./local-load-import";

// No original result, answer, exception, user label or environment data.
// A slot denotes its original request position, never the filtered list index.
export const receiptFollowupBytes=8192;
const targets=["complete","object","extra",1,2,3,4,5] as const;
const step=z.strictObject({slot:z.number().int().min(1).max(16),
  check:z.union([z.enum(["complete","object","extra"]),z.literal([1,2,3,4,5])])});
export type ReceiptStep=z.infer<typeof step>;
export const stepKey=(target:ReceiptStep)=>target.slot+"-"+target.check;
const position=(s:ReceiptStep)=>8*s.slot+targets.indexOf(s.check);
const sorted=(items:ReceiptStep[])=>[...items].sort((a,b)=>position(a)-position(b));
const schema="studio.receipt-followup.v1";
const plan=z.strictObject({
  schema:z.literal(schema),task:z.literal(extractionSchema),
  rounds:z.literal([1,2]),policy:z.enum(["strict","relaxed"]),steps:z.array(step).min(1).max(128),
}).refine(v=>v.steps.every((s,i)=>s.slot<=8*v.rounds && (v.policy==="strict"||s.check!=="extra") &&
  (!i || position(v.steps[i-1])<position(s))));

export function receiptPlan(rounds:number,policy:ExtractionPolicy,steps:ReceiptStep[]) {
  return plan.parse({schema,task:extractionSchema,rounds,policy,steps:sorted(steps)});
}
export function readReceiptPlan(text:string,rounds:number,policy:ExtractionPolicy) {
  const raw=parseBoundedJson(text,receiptFollowupBytes);
  if(/[.eE+-]/.test(text.replace(/"(?:[^"\\]|\\.)*"/gu,""))) throw Error("Invalid position");
  const data=plan.parse(raw);
  if(data.rounds!==rounds || data.policy!==policy) throw Error("Plan does not match");
  return data.steps;
}

type Observed=ReceiptComparison["slots"][number]["A"];
type Status="pass"|"fail"|"unknown";
export const followupGroups=["both","fixed","returned","persistent","unknown"] as const;
type Group=typeof followupGroups[number];
function hasPassed(row:Observed,check:ReceiptStep["check"]):Status {
  if(!row.grade) return "unknown";
  if(check==="complete") return row.scorable?"pass":"fail";
  if(!row.scorable) return "unknown";
  if(check==="object") return row.fields?"pass":"fail";
  if(row.grade.kind!=="fields") return "unknown";
  if(check==="extra") return row.grade.extra?"fail":"pass";
  const outcome=row.grade.checks[check-1];
  return outcome==="omitted"?"unknown":outcome==="ok"?"pass":"fail";
}

export function inspectStep(data:ReceiptComparison,item:ReceiptStep) {
  const pair=data.slots[item.slot-1];
  const A=hasPassed(pair.A,item.check),B=hasPassed(pair.B,item.check);
  const group:Group=A==="unknown" || B==="unknown"?"unknown":A==="pass"?
    (B==="pass"?"both":"returned"):(B==="fail"?"persistent":"fixed");
  return {A,B,group,task:pair.task,arm:pair.arm,round:pair.round};
}

export function followupCandidates(data:ReceiptComparison,policy:ExtractionPolicy) {
  const out:ReceiptStep[]=[];
  for(const pair of data.slots) for(const check of targets) {
    if(check==="extra" && policy==="relaxed") continue;
    if([pair.A,pair.B].some(side=>hasPassed(side,check)==="fail")) out.push({slot:pair.id,check});
  }
  return out;
}

export type ReceiptFollowupState={
  steps:ReceiptStep[];undo:ReceiptStep[];
  pending?:{ticket:number;steps?:ReceiptStep[];error?:boolean};
};
export const initialPlan:ReceiptFollowupState={steps:[],undo:[]};
type Action={type:"start";ticket:number}|{type:"read";ticket:number;steps?:ReceiptStep[]}
  | {type:"toggle";item:ReceiptStep}|{type:"merge"|"cancel"|"undo"|"clear"};

export function previewSteps({pending,steps}:ReceiptFollowupState) {
  const keys=new Set(steps.map(stepKey));
  const incoming=pending?.steps??[];
  return {newItems:incoming.filter(s=>!keys.has(stepKey(s))),overlap:incoming.filter(s=>keys.has(stepKey(s)))};
}
export function updateFollowup(state:ReceiptFollowupState,action:Action):ReceiptFollowupState {
  const {steps,undo,pending}=state;
  switch(action.type) {
    case "start":return {steps,undo,pending:{ticket:action.ticket}};
    case "read":return pending?.ticket===action.ticket ? {steps,undo,pending:{ticket:action.ticket,
      steps:action.steps,error:!action.steps}} : state;
    case "clear":return initialPlan;
    case "cancel":return {steps,undo};
    case "toggle":{
      const other=(s:ReceiptStep)=>stepKey(s)!==stepKey(action.item);
      const next=steps.filter(other);
      if(next.length<steps.length) return {steps:next,undo:undo.filter(other)};
      return {steps:sorted([...steps,action.item]),undo};
    }
    case "merge":{
      const {newItems}=previewSteps(state);
      return newItems.length?{steps:sorted([...steps,...newItems]),undo:newItems}:state;
    }
    case "undo":{
      const added=new Set(undo.map(stepKey));
      return {steps:steps.filter(s=>!added.has(stepKey(s))),undo:[]};
    }
  }
}
