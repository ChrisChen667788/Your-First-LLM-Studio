import {z} from "zod";
import {readObject} from "@/features/benchmark/portable-service-parser";
import type {Answer} from "./continuation-types";
import { firstAction } from "./continuation-grade";

const str=z.string().min(1).max(8192).refine(v=>!!v.trim());
const query=z.strictObject({name:str,arguments:z.record(z.string(),z.unknown())});
const snapshot=z.strictObject({version:str,content:str,beforeDecision:z.literal(true)});
const follow=z.strictObject({query,copy:snapshot,text:str.refine(v=>v.trim()!=="…")});
const reference=z.strictObject({query,copy:snapshot});
const followup=z.strictObject({first:follow,second:follow});
export const readExample=JSON.stringify({query:{name:"lookup_ticket", arguments:{id:7}},copy:{version:"v1",content:"pending",beforeDecision:true}});
export function followExample(raw:string){
 const data=reference.parse(parse(raw));
 const row={...data,text:"…"};
 return JSON.stringify({first:row,second:row},null,2);
}
function parse(raw:string){
 if(raw.length>65536)throw Error("limit");
 return readObject(raw);
}
function canonical(v:unknown,depth=0):string{
 if(depth>24)throw Error("depth");
 if(v===null || typeof v==="string" || typeof v==="boolean")return JSON.stringify(v);
 if(typeof v==="number" && Number.isSafeInteger(v))return String(v);
 if(Array.isArray(v))return "["+v.map(x=>canonical(x,depth+1)).join(",")+"]";
 if(!v||typeof v!=="object")throw Error("type");
 const obj=v as Record<string,unknown>;
 return "{"+Object.keys(obj).sort().map(k=>{
  if(["__proto__","constructor","prototype"].includes(k))throw Error("key");
  return JSON.stringify(k)+":"+canonical(obj[k],depth+1);
 }).join(",")+"}";
}

// This is a local evidence gate. There is no callable tool, generated return
// or model request on either side of it. Unknown tools stop just like writes.
export type PairedAnswers=[Answer|undefined,Answer|undefined];
export function checkRead(answers:PairedAnswers,referenceRaw:string,followRaw?:string){
 if(answers.some(a=>a && firstAction(a)==="write"))return {state:"write"} as const;
 if(answers.some(a=>!a || a.truncated || firstAction(a)!=="read"))return {state:"stop"} as const;
 try {
   const source=reference.parse(parse(referenceRaw));
   const prior=canonical(source.query);
   for(const a of answers){
     const p=a?.proposal;
     if(!p||canonical({name:p.name,arguments:p.arguments})!==prior)return {state:"different"} as const;
   }
   if(followRaw===undefined)return {state:"ready"} as const;
   const data=followup.parse(parse(followRaw));
   for(const row of [data.first,data.second]){
     if(canonical(row.query)!==prior || canonical(row.copy)!==canonical(source.copy))
       return {state:"different"} as const;
   }
   return {state:"matched",texts:[data.first.text,data.second.text]} as const;
 } catch {return {state:"invalid"} as const}
}
