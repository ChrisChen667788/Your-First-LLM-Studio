import {z} from "zod";
import {services} from "./local-load";
import {parseBoundedJson} from "./local-load-import";
import {readLocalDocument} from "./personal-json-document";
import {compareDual,pairDual} from "./dual-batch";

// Public, fixed prompts only. The key and reference are never taken from a report.
export const stockTasks=[
  {question:"收货单 0032 收到红色笔 12 支，退回 3 支。",sku:"0032",units:9},
  {question:"黑色胶带编号 0048，库存 3 箱，每箱 8 卷。",sku:"0048",units:24},
  {question:"编号 0136 的文件夹到货 24 个，已分发 9 个，次日又补货 6 个。",sku:"0136",units:21},
  {question:"货号 0007 共有两袋夹子，每袋 10 个，今天领用了 20 个。",sku:"0007",units:0},
  {question:"0030 和 0031 原来分别有 8 和 5 个，今天领走 0031 两个。只统计 0030。",sku:"0030",units:8},
  {question:"0099 有 18 支，另有 0098 共 20 支。报废 0099 三支，0098 一支。只统计 0099。",sku:"0099",units:15},
] as const;
export const stockRef=stockTasks.map(({sku,units},i)=>JSON.stringify({custom_id:String(i+1),expected:{sku,units}})).join("\n");
export const inventorySchema="studio.stock-pair.v1";
export const inventoryBytes=96*1024;
export const sides=["A","B"] as const;
export type StockSide=typeof sides[number];
export const stockReasons=["identity","timeout","budget","cancelled","service","protocol","limit"] as const;
export type StockStop=typeof stockReasons[number];
const common={slot:z.number().int().min(1).max(stockTasks.length),ms:z.number().int().min(0).max(3600000),
  loadNs:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional()};
const stockRow=z.discriminatedUnion("status",[
  z.strictObject({...common,status:z.literal("complete"),output:z.string().min(1).max(2048)}),
  z.strictObject({...common,status:z.enum(["empty","truncated","filtered","format","incomplete","tool"])}),
]);
const arm=z.strictObject({service:z.enum(services),rows:z.array(stockRow).max(stockTasks.length)});
export const contract=z.strictObject({
  schema:z.literal(inventorySchema),order:z.enum(["AB","BA"]),mode:z.enum(["prompt","schema"]),
  timeoutMs:z.number().int().min(100).max(300000),budgetMs:z.number().int().min(1000).max(1800000),
  A:arm,B:arm,stop:z.enum(stockReasons).nullable(),
});
export type StockReport=z.infer<typeof contract>;
export type StockRow=StockReport["A"]["rows"][number];
export type StockOptions=Pick<StockReport,"mode"|"order"|"timeoutMs"|"budgetMs"> & Record<StockSide,StockReport["A"]["service"]>;

export function stockPreviewCommand(opt:StockOptions) {
  const {A,B,mode,order,budgetMs,timeoutMs}=opt;
  contract.parse({schema:inventorySchema,A:{service:A,rows:[]},B:{service:B,rows:[]},mode,order,budgetMs,timeoutMs,stop:null});
  return 'node --import tsx scripts/compare-inventory.ts '+A+' "MODEL_A" '+B+' "MODEL_B" --order '+order+
    ' --mode '+mode+' --timeout-ms '+timeoutMs+' --budget-ms '+budgetMs;
}

export function stockCommand(opt:StockOptions,file:string,run:boolean) {
  if(!/^inventory-[a-f0-9]{24}\.json$/.test(file))throw Error("Invalid output name");
  return stockPreviewCommand(opt)+(run?' --run --out '+file:'');
}

export function parseStock(raw:string) {
  const plan=contract.parse(parseBoundedJson(raw,inventoryBytes));
  validateStockNumbers(raw);
  return validateStockRows(plan,stockTasks.map((_,i)=>i+1));
}

export function validateStockNumbers(raw:string){
  // JSON.parse rounds some non-integers to integers. Only check envelope
  // numbers here. Decimal/exponent spelling inside answer strings is evidence.
  for(const [token] of raw.matchAll(/"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/gu)){
    if(!token.startsWith('"') && !/^\d+$/.test(token))throw Error("Invalid report integer");
  }
}

export function validateStockRows(plan:StockReport,slots:readonly number[]){
  const [first,second]=plan.order==="AB"?[plan.A,plan.B]:[plan.B,plan.A];
  const n=slots.length;
  if(!n || first.rows.length>n || second.rows.length>n ||
    (first.rows.length<n && second.rows.length) || (second.rows.length===n)!==(plan.stop===null))
    throw Error("Inconsistent stop position");
  let spent=0;
  for(const side of sides){
    plan[side].rows.forEach((r,i)=>{
      if(r.slot!==slots[i])throw Error("Skipped position");
      if(r.loadNs!==undefined && plan[side].service!=="ollama")throw Error("Unrecognized duration source");
      // Account for timer rounding and a delayed event loop on a busy host.
      spent+=r.ms;
      if(r.ms>plan.timeoutMs+1000 || spent>plan.budgetMs+1000)throw Error("Inconsistent duration");
      if(r.status==="complete" && !readLocalDocument(r.output).root)throw Error("Invalid result");
    });
  }
  return plan;
}

export async function openStock(file:Blob){
  if(file.size>inventoryBytes)throw Error("File too large");
  return parseStock(new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer()));
}

// An absent row was never completed. Only an intact, finished JSON answer
// can be compared. Identity drift invalidates the entire comparison.
export function stockSheets(plan:StockReport){
  function sheet(side:StockSide){
    return stockTasks.map((_,i)=>{
      const row=plan[side].rows[i];
      const custom_id=String(i+1);
      if(row?.status==="complete" && plan.stop!=="identity")
        return JSON.stringify({custom_id,status:"complete",output:row.output});
      if(!row)return "";
      return JSON.stringify({custom_id,status:row.status==="truncated"||row.status==="incomplete"?"partial":"error"});
    }).filter(Boolean).join("\n");
  }
  const A=sheet("A"),B=sheet("B");
  const review=A&&B&&plan.stop!=="identity"? compareDual(pairDual(stockRef,A,B)):null;
  return {expected:stockRef,A,B,review};
}
