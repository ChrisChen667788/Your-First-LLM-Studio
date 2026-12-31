import {z} from "zod";
import {inventoryBytes,parseStock,sides,stockTasks,validateStockNumbers,type StockOptions,type StockReport} from "./inventory";
import {diagnoseStock} from "./stock-diagnosis";
import {parseRetry,type StockRetry} from "./inventory-retry";
import {parseBoundedJson} from "./local-load-import";

export const taskSlots=stockTasks.map((_,i)=>i+1);
export const maxAttempts=4;
const ordered=z.array(z.number().int().min(1).max(stockTasks.length)).max(stockTasks.length)
  .refine(values=>values.every((v,i)=>!i||v>values[i-1]));
const recipe=z.strictObject({
  schema:z.literal("studio.stock-recheck.v1"),tasks:z.literal("inventory.zh.1"),
  slots:ordered.refine(v=>v.length>0),critical:ordered,mode:z.enum(["schema","prompt"]),
  order:z.enum(["AB","BA"]),timeoutMs:z.number().int().min(100).max(300000),
  budgetMs:z.number().int().min(1000).max(1800000),
});
export type StockRecipe=z.infer<typeof recipe>;

export function makeStockRecipe(report:StockReport,slots:number[],critical:number[],budgetMs:number){
  if(report.stop==="identity")throw Error("Changed endpoint");
  return recipe.parse({schema:"studio.stock-recheck.v1",tasks:"inventory.zh.1",
    slots,critical,order:report.order,mode:report.mode,timeoutMs:report.timeoutMs,budgetMs});
}
export async function readStockRecipe(file:Blob){
  if(file.size>2048)throw Error("Oversize");
  const text=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
  const parsed=parseBoundedJson(text,2048);
  validateStockNumbers(text);
  return recipe.parse(parsed);
}
export function stockConstraintsMatch(report:StockReport,other:Pick<StockReport,"mode"|"order"|"timeoutMs">) {
  return report.stop!=="identity" && report.mode===other.mode && report.order===other.order &&
    report.timeoutMs===other.timeoutMs;
}
export function retryOptions(report:StockReport,budgetMs:number):StockOptions{
  const {mode,order,timeoutMs}=report;
  return {A:report.A.service,B:report.B.service,mode,order,timeoutMs,budgetMs};
}
export function initialSlots(report:StockReport){
  return report.stop==="identity"?[]:taskSlots.filter(slot=>sides.some(k=>!report[k].rows[slot-1]));
}
export function formatSlots(report:StockReport){
  return report.stop==="identity"?[]:taskSlots.filter(slot=>sides.some(k=>report[k].rows[slot-1]?.status==="format"));
}

export function retryCost(report:StockReport,slots:number[],budgetMs:number){
  const requests=slots.length*2;
  // One initial catalog check on each side. Per-answer refreshes are already
  // included in the answer timer. Local parsing and saving are outside it.
  const upperMs=requests?Math.min(budgetMs,(requests+2)*report.timeoutMs):0;
  const {lanes}=diagnoseStock(report);
  let covered=0,estimateMs:number|null=0;
  for(const side of sides){
    const rows=report[side].rows;
    covered+=slots.filter(slot=>rows[slot-1]).length;
    if(!slots.length)continue;
    const {firstMs,medianMs}=lanes[side];
    if(firstMs===null || (slots.length>1 && medianMs===null)){estimateMs=null;continue;}
    if(estimateMs!==null)estimateMs+=firstMs+(medianMs??0)*(slots.length-1);
  }
  return {requests,covered,upperMs,estimateMs,over:estimateMs!==null&&estimateMs>budgetMs};
}

// Bind to the exact original bytes, including line endings and any UTF-8 BOM.
export async function stockSourceHash(bytes:ArrayBuffer){
  const digest=await crypto.subtle.digest("SHA-256",bytes);
  return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,"0")).join("");
}
// A missing Web Crypto context must not prevent inspection of older files.
async function readSource<T>(file:Blob,parse:(text:string)=>T){
  if(file.size>inventoryBytes)throw Error("Oversize");
  const bytes=await file.arrayBuffer();
  const report=parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
  let source="";
  try{
    source=await stockSourceHash(bytes);
  }catch{/* Only local retests require a file fingerprint. */}
  return {report,source};
}
export const readRecoverySource=(file:Blob)=>readSource(file,parseStock);
export const readRetrySource=(file:Blob)=>readSource(file,parseRetry);
export type RetrySource=Awaited<ReturnType<typeof readRetrySource>>;

export function retryIssue(report:StockReport,source:string,retry:StockRetry){
  if(report.stop==="identity" || retry.stop==="identity")return "identity";
  if(!source || retry.source!==source)return "source";
  if(!stockConstraintsMatch(report,retry)||sides.some(k=>report[k].service!==retry[k].service))return "settings";
  return null;
}
export function addAttempt(previous:StockRetry[],retry:StockRetry){
  const index=previous.findIndex(item=>JSON.stringify(item)===JSON.stringify(retry));
  if(index>=0)return {attempts:previous,index,repeated:true};
  if(previous.length>=maxAttempts)return null;
  return {attempts:[...previous,retry],index:previous.length,repeated:false};
}
