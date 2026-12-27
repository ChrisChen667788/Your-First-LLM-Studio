import {
  inventorySchema,stockTasks,type StockReport,type StockRow,
} from "../../features/benchmark/inventory";

function arm(offset:number,items:("pass"|"fail"|Exclude<StockRow["status"],"complete">)[]) {
  return items.map((item,i):StockRow=>{
    const slot=i+1,ms=offset+i;
    if(item!=="pass"&&item!=="fail")return {slot,ms,status:item};
    const {sku,units}=stockTasks[i];
    const output=JSON.stringify({sku:item==="pass"?sku:"sensitive-answer",units});
    return {slot,ms,status:"complete",output};
  });
}

export function stockRuns() {
  const first:StockReport={
    schema:inventorySchema,order:"AB",mode:"prompt",timeoutMs:45000,budgetMs:240000,stop:null,
    A:{service:"ollama",rows:arm(200,["pass","fail","fail","pass","empty","truncated"])},
    B:{service:"lm-studio",rows:arm(50,["fail","pass","fail","pass","pass","fail"])},
  };
  const second:StockReport={
    ...first,order:"BA",
    A:{service:"ollama",rows:arm(100,["fail","pass","fail","pass","pass","pass"])},
    B:{service:"lm-studio",rows:arm(150,["pass","pass","fail","fail","pass","truncated"])},
  };
  return {first,second};
}
