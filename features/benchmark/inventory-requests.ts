import {sides,type StockOptions} from "./inventory";

// One initial catalog check per lane. All requests refresh before generation.
// Identity tracking additionally checks after every answer, including the last.
export function inventoryRequests(services:Pick<StockOptions,"A"|"B">,perSide:number,identity:boolean,extended:boolean) {
  const generations=perSide*2;
  const checks=1+perSide*(identity||extended?2:1);
  let catalog=0,residency=0,versionMax=0;
  for(const side of sides){
    const service=services[side];
    catalog+=checks*(service==="vllm"?1:2);
    if((identity||extended)&&service==="ollama")residency+=checks;
    if(extended&&service!=="lm-studio")versionMax+=checks;
  }
  return {generations,catalog,residency,versionMax,extraMax:catalog+residency+versionMax};
}
