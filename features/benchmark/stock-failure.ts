import {z} from "zod";
import {sides,stockReasons,stockTasks,validateStockNumbers,type StockReport} from "./inventory";
import type {StockDiagnostic} from "./stock-diagnostic";
import type {StockRetry} from "./inventory-retry";
import {parseBoundedJson} from "./local-load-import";

// Bind diagnostics to the exact report, not an ID or an inferred position.
// Do not extend the score format. Existing readers reject unknown properties.
export const failureSchema="studio.stock-failure.v1";
const identityReasons=[
  "catalog-missing","catalog-invalid","catalog-changed","instance-selection","instance-changed",
  "resident-changed","resident-invalid","reply-model","reply-evidence","service-version","remote","identity-unknown",
] as const;
export type IdentityReason=typeof identityReasons[number];
const failure=z.strictObject({
  schema:z.literal(failureSchema),source:z.string().regex(/^[a-f0-9]{64}$/),
  side:z.enum(sides),slot:z.number().int().min(1).max(stockTasks.length).nullable(),
  phase:z.enum(["budget-check","catalog","before-request","transport","response","after-response"]),
  stop:z.enum(stockReasons),delivery:z.enum(["not-sent","unknown","headers","body"]),
  reason:z.enum(identityReasons).nullable(),
});
export type StockFailure=z.infer<typeof failure>;
export type FailurePoint=Omit<StockFailure,"schema"|"source">;

function consistent(point:StockFailure,report:StockReport|StockDiagnostic|StockRetry) {
  const {side,slot,stop,phase,delivery,reason}=point;
  if(report.stop!==stop || (stop==="identity")!==(reason!==null))return false;
  // During preflight even the second service can fail before row one.
  if(slot===null){
    if(report.A.rows.length||report.B.rows.length||!["catalog","budget-check"].includes(phase))return false;
  }else{
    const slots="slots" in report?report.slots:stockTasks.map((_,i)=>i+1);
    const first=report.order==="AB"?"A":"B";
    const expected=report[first].rows.length<slots.length?first:first==="A"?"B":"A";
    if(phase==="catalog"||side!==expected||slot!==slots[report[side].rows.length])return false;
  }
  if(phase==="budget-check"&&stop!=="cancelled"&&stop!=="budget")return false;
  if(phase==="response"){
    if(delivery!=="body"&&delivery!=="headers")return false;
  }else if(delivery!==(phase==="transport"?"unknown":phase==="after-response"?"body":"not-sent"))return false;
  if((stop==="limit"||stop==="protocol")&&phase!=="response")return false;
  if(stop==="identity"){
    if(phase==="transport"||phase==="budget-check")return false;
    if(phase==="response"&&(delivery!=="body"||!["reply-model","reply-evidence","remote","identity-unknown"].includes(reason!)))return false;
    if(phase!=="response"&&(reason==="reply-model"||reason==="reply-evidence"))return false;
    if(reason?.startsWith("resident-")&&report[side].service!=="ollama")return false;
    if(reason?.startsWith("instance-")&&report[side].service!=="lm-studio")return false;
  }
  return true;
}

export function parseStockFailure(text:string,report:StockReport|StockDiagnostic|StockRetry,source:string){
  const input=parseBoundedJson(text,2048);
  validateStockNumbers(text);
  const point=failure.parse(input);
  if(point.source!==source||!consistent(point,report))throw Error("Inconsistent interruption record");
  return point;
}

export async function readStockFailure(file:Blob,report:StockReport|StockDiagnostic|StockRetry,source:string){
  if(!file.size||file.size>2048)throw Error("Invalid interruption file size");
  return parseStockFailure(new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer()),report,source);
}
