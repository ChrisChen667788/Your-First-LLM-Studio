import {z} from "zod";
import {
  contract, inventoryBytes, inventorySchema, stockCommand, stockTasks,
  validateStockNumbers, validateStockRows, type StockOptions,
} from "./inventory";
import {parseBoundedJson} from "./local-load-import";

// A selective retry is never a full run, even if all six slots are selected.
// The source identifies the exact parent bytes. It cannot authenticate the
// models or prove that a user supplied a genuine report.
export const retrySchema="studio.stock-retry.v1";
const selection=z.strictObject({
  source:z.string().regex(/^[a-f0-9]{64}$/),
  slots:z.array(z.number().int().min(1).max(stockTasks.length))
    .min(1).max(stockTasks.length)
    .refine(slots=>slots.every((slot,i)=>i===0||slot>slots[i-1])),
});
const retryContract=contract.extend({...selection.shape,schema:z.literal(retrySchema)});
export type StockRetry=z.infer<typeof retryContract>;

export function retrySelection(raw:string,source:string){
  // Don't coerce whitespace, signs, fractions, or numbers with leading zeros.
  if(raw.length>stockTasks.length*(String(stockTasks.length).length+1)-1)throw Error("Invalid retry slots");
  const slots=raw.split(",");
  if(!slots.every(token=>/^[1-9]\d*$/.test(token)))throw Error("Invalid retry slots");
  return selection.parse({source,slots:slots.map(Number)});
}

export function retryCommand(options:StockOptions,file:string,run:boolean,slots:readonly number[],source:string){
  const safe=selection.parse({slots,source});
  return stockCommand(options,file,run)+" --retry "+safe.slots.join(",")+" --source "+safe.source;
}

export function parseRetry(raw:string):StockRetry{
  const report=retryContract.parse(parseBoundedJson(raw,inventoryBytes));
  validateStockNumbers(raw);
  validateStockRows({...report,schema:inventorySchema},report.slots);
  return report;
}

export async function openRetry(file:Blob){
  if(file.size>inventoryBytes)throw Error("File too large");
  return parseRetry(new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer()));
}
