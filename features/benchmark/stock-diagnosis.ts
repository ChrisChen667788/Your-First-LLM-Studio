import {sides,stockTasks,type StockReport,type StockRow,type StockSide} from "./inventory";

function median(values:number[]){
  if(values.length<2)return null;
  const sorted=values.sort((a,b)=>a-b);
  const i=Math.floor(sorted.length/2);
  return sorted.length%2?sorted[i]:(sorted[i-1]+sorted[i])/2;
}

// The CLI rounds whole-request durations to the nearest millisecond. Only
// compare the two clocks where the reported loading time cannot fit.
function loading({ms,loadNs}:StockRow){
  if(loadNs===undefined)return {state:"unknown",ns:null} as const;
  if(loadNs>=ms*1_000_000+500_000)return {state:"conflict",ns:loadNs} as const;
  return {state:"reported",ns:loadNs} as const;
}

// Input is a validated full-run report, whose recorded rows form a prefix.
// No answer text is needed or retained in the diagnosis.
export function diagnoseStock(report:StockReport){
  const order:StockSide[]=report.order==="AB"?["A","B"]:["B","A"];
  const planned=sides.length*stockTasks.length;
  const recorded=order.reduce((total,k)=>total+report[k].rows.length,0);
  const next=order.find(k=>report[k].rows.length<stockTasks.length);
  function lane(k:StockSide){
    const requests=report[k].rows;
    return {
      firstMs:requests[0]?.ms??null,
      medianMs:median(requests.slice(1).map(r=>r.ms)),
      entries:requests.map(r=>({slot:r.slot,ms:r.ms,load:loading(r)})),
    };
  }
  const lanes={A:lane("A"),B:lane("B")};
  const near=order.flatMap(side=>lanes[side].entries
    .filter(r=>r.ms*10>=report.timeoutMs*9)
    .map(({slot,ms})=>({side,slot,ms})));
  return {
    planned,recorded,missing:planned-recorded,
    invalid:order.reduce((total,k)=>total+report[k].rows.filter(r=>r.status!=="complete").length,0),
    firstMissing:next?{side:next,slot:report[next].rows.length+1}:null,
    action:report.stop,near,lanes,
  };
}
