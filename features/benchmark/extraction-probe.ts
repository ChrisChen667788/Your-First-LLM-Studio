import { z } from "zod";
import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";
import { parseBoundedJson } from "./local-load-import";
import { failures } from "./local-load";
import { generationClipped } from "./answer-completeness";
import { probeSlot } from "./json-probe";
import { extractionKeys, extractionTasks } from "./extraction-contract";

export const extractionSchema="studio.receipt-pairs.v1";
export const extractionBytes=64*1024;
export const extractionLimit=192;
export const extractionErrors=[...failures,"rejected"] as const;
const issues=["missing","null","type","value","ok"] as const;
const grade=z.union([
  z.strictObject({kind:z.enum(["empty","filtered","truncated","syntax","object","duplicate","oversize"])}),
  z.strictObject({kind:z.literal("fields"),extra:z.boolean(),reordered:z.boolean(),
    checks:z.tuple([z.enum([...issues,"precision"]),z.enum([...issues,"unit","case"]),
      z.enum([...issues,"enum","case"]),z.enum(issues),z.enum(["omitted","null","type","value","ok"])])}),
]);
export type ExtractionGrade=z.infer<typeof grade>;
type Fields=Extract<ExtractionGrade,{kind:"fields"}>;
type Task=(typeof extractionTasks)[number];
const row=z.strictObject({
  arm:z.enum(["prompt","schema"]),task:z.number().int().min(1).max(4),round:z.number().int().min(1).max(2),
  ms:z.number().int().min(0).max(3600000),echoed:z.boolean(),grade:grade.nullable(),
});
const report=z.strictObject({
  schema:z.literal(extractionSchema), rounds:z.number().int().min(1).max(2),outputLimit:z.literal(extractionLimit),
  budgetMs:z.number().int().min(1000).max(1800000),timeoutMs:z.number().int().min(100).max(300000),
  stopped:z.enum(extractionErrors).nullable(),rows:z.array(row).max(16),
});
export type ExtractionReport=z.infer<typeof report>;

// JSON.parse rounds decimal literals and folds duplicates. Inspect the original,
// validated tokens at depth one, including escaped property names.
function inspect(raw:string) {
  let depth=0,decimal="",duplicate=false;
  const stack:Set<string>[]=[];
  for (const m of raw.matchAll(/"(?:\\.|[^"\\])*"|[{}[\]]/gu)) {
    const token=m[0];
    if (token==="{" || token==="[") { stack.push(new Set()); depth++; }
    else if (token==="}" || token==="]") { stack.pop(); depth--; }
    else {
      let at=m.index+token.length;
      while (/\s/.test(raw[at]??"")) at++;
      if(raw[at]!==":") continue;
      const key=JSON.parse(token) as string;
      if(stack[depth-1].has(key)) duplicate=true;
      stack[depth-1].add(key);
      if(depth===1 && key==="amount") decimal=raw.slice(at+1).match(/^\s*([^\s,}]+)/)?.[1]??"";
    }
  }
  return {decimal,duplicate};
}
function category(value:unknown,name:"currency"|"status",task:Task):Fields["checks"][1] | Fields["checks"][2] {
  if(value===undefined) return "missing";
  if(value===null) return "null";
  if(typeof value!=="string") return "type";
  if(value===task[name]) return "ok";
  const known=extractionTasks.some(row=>row[name]===value.toUpperCase());
  if(!known) return name==="status"?"enum":"unit";
  return value.toUpperCase()===task[name]?"case":"value";
}
export function gradeExtraction(raw:string,task:number,finish="stop",inputTruncated=false):ExtractionGrade {
  const target=extractionTasks[task-1];
  if(!target) throw Error("Invalid task");
  if(generationClipped({finishReason:finish}) || inputTruncated) return {kind:"truncated"};
  if(finish==="content_filter") return {kind:"filtered"};
  if(raw.length>12000) return {kind:"oversize"};
  if(!raw.trim()) return {kind:"empty"};
  let result:unknown;
  try {result=JSON.parse(raw);} catch {return {kind:"syntax"};}
  if(!result || typeof result!=="object" || Array.isArray(result)) return {kind:"object"};
  const record=result as Record<string,unknown>;
  const {decimal,duplicate}=inspect(raw);
  if(duplicate || countJsonMembers(raw)!==Object.keys(record).length) return {kind:"duplicate"};
  const keys=Object.keys(record);
  const order=keys.flatMap(k=>extractionKeys.flatMap((key,i)=>k===key?[i]:[]));
  const reordered=order.some((n,i)=>i>0 && order[i-1]>n);
  const {amount,currency,status,note,paper}=record;
  const checks:Fields["checks"]=[
    amount===undefined?"missing":amount===null?"null":typeof amount!=="number"?"type":
      !/^-?\d+(?:\.\d{1,2})?$/.test(decimal)?"precision":amount===target.amount?"ok":"value",
    category(currency,"currency",target) as Fields["checks"][1],
    category(status,"status",target) as Fields["checks"][2],
    note===undefined?"missing":note===target.note?"ok":note===null?"null":typeof note!=="string"?"type":"value",
    paper===undefined?"omitted":paper===null?"null":typeof paper!=="boolean"?"type":paper===target.paper?"ok":"value",
  ];
  return {kind:"fields",checks,reordered,extra:keys.length>order.length};
}

export function extractionVerdict(result:ExtractionGrade|null) {
  const content=result?.kind==="fields" && result.checks.every(x=>x==="ok" || x==="omitted");
  return {strict:!!content && !result.extra, relaxed:!!content};
}

export function parseExtraction(text:string) {
  const data=report.parse(parseBoundedJson(text,extractionBytes));
  const n=data.rows.length,plan=data.rounds*8;
  const bad=()=>{throw Error("Invalid extraction report");};
  if(n>plan || (!data.stopped && n!==plan)) bad();
  for(const [i,r] of data.rows.entries()) {
    const pos=probeSlot(i);
    if(r.arm!==pos.arm || r.task!==pos.task || r.round!==pos.round) bad();
    if(!r.grade && (i!==n-1 || !data.stopped || r.echoed)) bad();
    if(r.grade?.kind==="fields"){
      const {checks,reordered}=r.grade;
      if(reordered && checks.filter(c=>c!=="missing" && c!=="omitted").length<2) bad();
      if(checks[3]==="null" && extractionTasks[r.task-1].note===null) bad();
    }
  }
  if(data.stopped && n && data.rows[n-1].grade &&
    (n===plan || !["budget","cancelled"].includes(data.stopped))) bad();
  return data;
}

export const trialNames=["original","optional","reorder","duplicate","extra","array","type","missing","null","amount","precision","unit","case","enum","truncated"] as const;
export type TrialName=typeof trialNames[number];
export type ExtractionPolicy="strict"|"relaxed";
export function syntheticTrial(task:number,variant:TrialName) {
  const record=extractionTasks[task-1];
  if(!record || !trialNames.includes(variant)) throw Error("Invalid synthetic task");
  const base:Record<string,unknown>=Object.fromEntries(extractionKeys.map(k=>[k,record[k]]));
  const finish=variant==="truncated"?"length":"stop";
  let text=JSON.stringify(base);
  switch(variant) {
    case "optional":text=JSON.stringify({...base,paper:undefined});break;
    case "reorder":text=JSON.stringify(Object.fromEntries(Object.entries(base).reverse()));break;
    case "duplicate":text='{"amount":0,'+text.slice(1);break;
    case "extra":text=JSON.stringify({...base,other:1});break;
    case "array":text="["+text+"]";break;
    case "missing":text=JSON.stringify({...base,note:undefined});break;
    case "null":text=JSON.stringify({...base,note:null});break;
    case "type":text=JSON.stringify({...base,amount:String(record.amount)});break;
    case "amount":text=JSON.stringify({...base,amount:Math.round(record.amount*100)});break;
    case "precision":text=text.replace(/"amount":[\d.]+/,'"amount":'+record.amount.toFixed(3));break;
    case "unit":text=JSON.stringify({...base,currency:"cents"});break;
    case "case":text=JSON.stringify({...base,status:record.status.toLowerCase()});break;
    case "enum":text=JSON.stringify({...base,status:"CLOSED"});break;
  }
  const result=gradeExtraction(text,task,finish);
  return {text,result,...extractionVerdict(result)};
}
export function extractionReview(data:ExtractionReport) {
  const planned=4*data.rounds;
  const arm=(mode:"prompt"|"schema")=>{
    const rows=data.rows.filter(r=>r.arm===mode && r.grade);
    const grades=rows.map(r=>extractionVerdict(r.grade));
    return {returned:rows.length,strict:grades.filter(g=>g.strict).length,relaxed:grades.filter(g=>g.relaxed).length,
      objects:rows.filter(r=>r.grade?.kind==="fields").length,
      reordered:rows.filter(r=>r.grade?.kind==="fields" && r.grade.reordered).length};
  };
  const pairs=Array.from({length:planned},(_,i)=>{
    const slot=probeSlot(2*i);
    const rows=data.rows.slice(2*i,2*i+2);
    return {...slot,rows,complete:rows.length===2 && rows.every(r=>!!r.grade)};
  });
  const complete=pairs.filter(p=>p.complete).length;
  return {planned,pairs,complete,prompt:arm("prompt"),schema:arm("schema"),
    unconfirmed:data.rows.filter(r=>r.grade && !r.echoed).length};
}
