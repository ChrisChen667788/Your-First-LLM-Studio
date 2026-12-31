import {consistentReply,replyEvidence} from "./stock-reply-evidence";
import {z} from "zod";
import {parseBoundedJson} from "./local-load-import";
import {sides,stockTasks,validateStockNumbers,type StockReport} from "./inventory";
import type {StockDiagnostic} from "./stock-diagnostic";
import type {StockRetry} from "./inventory-retry";
import type {StockIdentity} from "./stock-identity";

const limit=16*1024;
export const observationsSchema="studio.stock-observations.v1";
export const explainedSchema="studio.stock-observations.v2";
const count=z.number().int().nonnegative();
const context=z.number().int().positive().nullable();
const row=z.strictObject({
  slot:z.number().int().min(1).max(stockTasks.length),
  beforeMs:count,requestMs:count,afterMs:count,
  promptTokens:count.nullable(),cachedTokens:count.nullable(),cacheInvalid:z.boolean(),
  inputTruncated:z.boolean().nullable(),reply:replyEvidence.optional(),
});
const lane=z.strictObject({
  expectedContext:z.number().int().positive().max(1e9).nullable(),
  maxContext:context,loadedContext:context,preflightMs:count,rows:z.array(row).max(stockTasks.length),
}).refine(v=>v.maxContext===null||v.loadedContext===null||v.loadedContext<=v.maxContext);
const observations=z.strictObject({
  schema:z.enum([observationsSchema,explainedSchema]),source:z.string().length(64).regex(/^[a-f0-9]+$/),
  condition:z.enum(["unspecified","after-warmup"]),A:lane,B:lane,
});
export type StockObservationsFile=z.infer<typeof observations>;
export type ObservationRow=z.infer<typeof row>;
type Report=StockReport|StockRetry|StockDiagnostic;

export function contextGap({expectedContext:e,maxContext:m,loadedContext:l}:
  Pick<StockObservationsFile["A"],"expectedContext"|"maxContext"|"loadedContext">){
  return {exceedsDeclared:e===null||m===null?null:e>m,shortfall:e===null||l===null?null:Math.max(0,e-l)};
}

export function parseStockObservations(text:string,report:Report,source:string){
  const input=parseBoundedJson(text,limit);
  validateStockNumbers(text);
  const data=observations.parse(input);
  if(report.stop==="identity"||source!==data.source)throw Error("Unbound observations");
  let spent=0,phases=0;
  for(const side of sides){
    const {rows,preflightMs}=data[side],original=report[side].rows;
    if(rows.length!==original.length||preflightMs>report.timeoutMs)throw Error("Inconsistent coverage");
    spent+=preflightMs;
    phases++;
    rows.forEach((r,i)=>{
      const result=original[i],total=r.beforeMs+r.requestMs+r.afterMs;
      if((data.schema===explainedSchema)!==!!r.reply || (r.reply&&!consistentReply(result,r.reply)))
        throw Error("Inconsistent reply evidence");
      // Legacy ms includes part of the catalog check, never add it to the three phases.
      if(r.slot!==result.slot || total>report.timeoutMs+2 || r.requestMs>result.ms+1 ||
          (r.inputTruncated===true && result.status!=="truncated" && result.status!=="filtered"))
        throw Error("Inconsistent observation");
      if(r.cacheInvalid || (r.promptTokens!==null && r.cachedTokens!==null && r.cachedTokens>r.promptTokens)){
        r.cacheInvalid=true;
        r.cachedTokens=null;
      }
      spent+=total;
      phases+=3;
    });
  }
  if(spent>report.budgetMs+Math.ceil(phases/2))throw Error("Inconsistent budget");
  return data;
}

export async function readStockObservations(file:Blob,report:Report,source:string){
  if(!file.size||file.size>limit)throw Error("Invalid observation size");
  return parseStockObservations(new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer()),report,source);
}

export function matchesObservationIdentity(data:StockObservationsFile,identity:StockIdentity){
  return identity.schema==="studio.stock-identity.v2" && data.source===identity.source &&
    sides.every(k=>data[k].maxContext===identity[k].maxContext && data[k].loadedContext===identity[k].loadedContext);
}
