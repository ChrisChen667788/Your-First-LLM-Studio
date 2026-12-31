import {z} from "zod";
import {
  contract,inventoryBytes,inventorySchema,sides,stockReasons,stockTasks,validateStockNumbers,validateStockRows,
  type StockOptions,type StockReport,type StockRow,type StockSide,
} from "./inventory";
import type {StockRetry} from "./inventory-retry";
import type {ObservationRow} from "./stock-observations";
import {stockRowFinding} from "./stock-correction";
import {parseBoundedJson} from "./local-load-import";
import {consistentReply,replyEvidence} from "./stock-reply-evidence";

export type DiagnoseAction=(report:StockReport|StockRetry,side:StockSide,slot:number,trigger:HTMLButtonElement,observation?:ObservationRow)=>void;
export const diagnosticSchema="studio.stock-diagnostic.v1";
const task=z.number().int().min(1).max(stockTasks.length);
const diagnostic=contract.extend({schema:z.literal(diagnosticSchema),slots:z.tuple([task])});
export type StockDiagnostic=z.infer<typeof diagnostic>;

export function parseStockDiagnostic(text:string):StockDiagnostic {
  const data=diagnostic.parse(parseBoundedJson(text,inventoryBytes));
  validateStockNumbers(text);
  validateStockRows({...data,schema:inventorySchema},data.slots);
  return data;
}

export function canDiagnose(report:StockReport|StockRetry,side:StockSide,slot:number){
  if(report.stop==="identity"||!Number.isInteger(slot)||slot<1||slot>stockTasks.length)return false;
  const row=report[side].rows.find(item=>item.slot===slot);
  return !!row&&(row.status!=="complete"||stockRowFinding(row).state==="fail");
}

const issue=z.enum(["missing","type","null","whitespace","value","leading"]);
const fields=z.strictObject({sku:issue.optional(),units:issue.exclude(["leading"]).optional(),shape:z.literal(true).optional(),extra:z.literal(true).optional()});
const outcome=z.strictObject({
  status:z.enum(["complete","empty","truncated","filtered","format","incomplete","tool"]),
  state:z.enum(["pass","fail","gap"]),fields,reply:replyEvidence.optional(),
}).refine(row=>{
  if(row.reply&&!consistentReply(row,row.reply))return false;
  if(row.status!=="complete"&&row.state!=="gap")return false;
  return (row.state==="fail")===!!Object.keys(row.fields).length;
});

export function diagnosticOutcome(row?:StockRow,observed?:ObservationRow){
  if(!row)return null;
  return {status:row.status,...stockRowFinding(row),...(observed?.reply?{reply:observed.reply}:{})};
}

export const diagnosticResultSchema=z.strictObject({
  slot:task,order:contract.shape.order,mode:contract.shape.mode,stop:z.enum(stockReasons).nullable(),
  A:outcome.nullable(),B:outcome.nullable(),
}).refine(v=>{
  const [first,last]=v.order==="AB"?[v.A,v.B]:[v.B,v.A];
  if(v.stop==="identity")return !first&&!last;
  return v.stop===null?!!first&&!!last:!last;
});
export type DiagnosticSummary=z.infer<typeof diagnosticResultSchema>;

type Lanes=Record<StockSide,{rows:ObservationRow[]}>;
export function diagnosticSummary(report:StockDiagnostic,observed?:Lanes):DiagnosticSummary{
  const {order,mode,stop,slots:[slot]}=report;
  function lane(side:StockSide){
    if(stop==="identity")return null;
    const count=report[side].rows.length;
    if(count>1||(observed&&observed[side].rows.length!==count))throw Error("Wrong coverage");
    const row=report[side].rows[0],detail=observed?.[side].rows[0];
    if((row&&row.slot!==slot)||(detail&&detail.slot!==slot))throw Error("Wrong task");
    return diagnosticOutcome(row,detail);
  }
  // No model names, report IDs, expected or generated values in the browser receipt.
  return diagnosticResultSchema.parse({slot,order,mode,stop,A:lane("A"),B:lane("B")});
}

export function readDiagnosticResult(value:unknown,expected:Pick<StockOptions,"order"|"mode"> & {slot:number}){
  const result=diagnosticResultSchema.parse(value);
  if(result.slot!==expected.slot||result.order!==expected.order||result.mode!==expected.mode||
    sides.some(k=>result[k]&&!result[k]?.reply))throw Error("Unverified experiment");
  return result;
}
