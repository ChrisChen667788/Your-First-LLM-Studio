import {z} from "zod";
import {sides,stockTasks,validateStockNumbers,type StockReport,type StockRow} from "./inventory";
import {parseBoundedJson} from "./local-load-import";
import {
  diagnosticResultSchema,diagnosticSchema,parseStockDiagnostic,readDiagnosticResult,type StockDiagnostic,
} from "./stock-diagnostic";
import type {StockRetry} from "./inventory-retry";
import {failureSchema,parseStockFailure,type StockFailure} from "./stock-failure";
import {stockSourceHash} from "./stock-recovery";

export const handoffSchema="studio.stock-handoff.v1";
export const handoffBytes=2048;
export const legacyBytes=32*1024;
const maximum=sides.length*stockTasks.length;
const count=z.number().int().min(0).max(maximum);
const once=count.max(1);
const envelope=z.strictObject({
  schema:z.literal(handoffSchema),
  planned:count.min(2).multipleOf(2),
  responses:z.strictObject({
    complete:count,empty:count,truncated:count,filtered:count,format:count,incomplete:count,tool:count,
  }),
  stops:z.strictObject({
    "budget-check":once,catalog:once,"before-request":once,transport:once,response:once,"after-response":once,unknown:once,
  }),
}).refine(({planned,responses,stops})=>{
  const n=total(responses);
  // Each file represents one serial run. A stop is an event, not another
  // answer. Even an entire missing lane cannot imply more than one stop.
  return n<=planned&&total(stops)===(n===planned?0:1)&&(!stops.catalog||n===0);
});

export type StockCounts=z.infer<typeof envelope>;
export function total(values:Record<string,number>){
  return Object.values(values).reduce((sum,n)=>sum+n,0);
}
type Status=StockRow["status"];
type Phase=StockFailure["phase"];

function aggregate(planned:number,rows:Status[],stopped:boolean,phase?:Phase){
  const responses={complete:0,empty:0,truncated:0,filtered:0,format:0,incomplete:0,tool:0};
  for(const status of rows)responses[status]++;
  const stops={"budget-check":0,catalog:0,"before-request":0,transport:0,response:0,"after-response":0,unknown:0};
  if(stopped)stops[phase??"unknown"]=1;
  return envelope.parse({schema:handoffSchema,planned,responses,stops});
}

// Only a source-bound sidecar or the runner itself may supply the phase.
export function stockCounts(report:StockReport|StockRetry|StockDiagnostic,phase?:Phase){
  const planned=sides.length*("slots" in report?report.slots.length:stockTasks.length);
  return aggregate(planned,sides.flatMap(k=>report[k].rows.map(row=>row.status)),report.stop!==null,phase);
}

export function serializeStockCounts(counts:StockCounts){
  // Rebuild from the strict schema at the last boundary before download.
  checkKeys(counts);
  return JSON.stringify(envelope.parse(counts),null,2)+"\n";
}

// A schema reader can silently skip prototype keys. Reject them on the
// decoded input, including escaped names, before any projection or transform.
function checkKeys(value:unknown,depth=0){
  if(!value||typeof value!=="object")return;
  if(depth>10)throw Error("Invalid depth");
  for(const [key,nested] of Object.entries(value)){
    if(Object.hasOwn(Object.prototype,key)||key==="prototype")throw Error("Unexpected member");
    checkKeys(nested,depth+1);
  }
}

const receipt=z.strictObject({result:diagnosticResultSchema,counts:envelope.optional()});
export function readDiagnosticReceipt(value:unknown,expected?:Parameters<typeof readDiagnosticResult>[1]){
  checkKeys(value);
  const parsed=receipt.parse(value);
  const result=readDiagnosticResult(parsed.result,expected??parsed.result);
  const rows=sides.flatMap(k=>result[k]?[result[k].status]:[]);
  const derived=aggregate(2,rows,result.stop!==null);
  const counts=parsed.counts??derived;
  // The runner withholds all per-side results after an identity conflict.
  // New receipts can still carry the aggregate. Old ones have no safe rows.
  if(counts.planned!==2||total(counts.stops)!==total(derived.stops)||
    (result.stop!=="identity"&&Object.keys(derived.responses).some(key=>{
      const status=key as Status;
      return counts.responses[status]!==derived.responses[status];
    })))throw Error("Inconsistent diagnostic counters");
  return {result,counts};
}

// A legacy file is a private local input, never a sharing format. Decode the
// embedded JSON first, including escaped member names and path separators.
// Only simple values for the two public inventory fields may cross this reader.
function legacyReport(text:string){
  const report=parseStockDiagnostic(text);
  const scalar=z.union([z.number(),z.boolean(),z.null(),z.string().max(128).regex(/^[\p{L}\p{N} _-]*$/u)]);
  const answer=z.strictObject({sku:scalar.optional(),units:scalar.optional()});
  for(const side of sides)for(const row of report[side].rows){
    if(row.status!=="complete")continue;
    const fields=parseBoundedJson(row.output,8192);
    checkKeys(fields);
    answer.parse(fields);
  }
  return report;
}

function checkInput(text:string){
  const raw=parseBoundedJson(text,legacyBytes);
  checkKeys(raw);
  validateStockNumbers(text);
  return raw;
}

export function parseStockHandoff(text:string){
  const raw=checkInput(text);
  if(raw&&typeof raw==="object"&&"schema" in raw&&raw.schema===diagnosticSchema)
    return {counts:stockCounts(legacyReport(text)),legacy:true};
  if(raw&&typeof raw==="object"&&Object.hasOwn(raw,"result")){
    const {counts}=readDiagnosticReceipt(raw);
    return {counts,legacy:true};
  }
  if(new TextEncoder().encode(text).length>handoffBytes)throw Error("Excess handoff data");
  return {counts:envelope.parse(raw),legacy:false};
}

async function input(file:Blob){
  if(!file.size||file.size>legacyBytes)throw Error("Invalid handoff size");
  const bytes=await file.arrayBuffer();
  return {bytes,text:new TextDecoder("utf-8",{fatal:true}).decode(bytes)};
}

export async function readStockHandoff(file:Blob,extra?:Blob){
  if(!extra)return parseStockHandoff((await input(file)).text);
  // File order and names are untrusted. Never downgrade an invalid pair
  // into an unbound single-file import.
  const parts=await Promise.all([input(file),input(extra)]);
  const [first,second]=parts.map(part=>checkInput(part.text));
  const reverse=first&&typeof first==="object"&&"schema" in first&&first.schema===failureSchema;
  const [main,detail]=reverse?[parts[1],parts[0]]:parts;
  const raw=reverse?second:first;
  if(!raw||typeof raw!=="object"||!("schema" in raw)||raw.schema!==diagnosticSchema||detail.bytes.byteLength>2048)
    throw Error("Invalid handoff pair");
  const report=legacyReport(main.text);
  const failure=parseStockFailure(detail.text,report,await stockSourceHash(main.bytes));
  return {counts:stockCounts(report,failure.phase),legacy:true};
}
