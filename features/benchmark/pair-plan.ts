import { services, type LoadService } from "./local-load";

export type PairOptions={service:LoadService;rounds:number;kind:"total"|"receipt"};
export function pairCost({service,rounds,kind}:PairOptions,extended=false) {
  const receipt=kind==="receipt";
  if(!services.includes(service)||!Number.isInteger(rounds)||rounds<1||rounds>(receipt?2:4))
    throw Error("Invalid plan");
  const seconds=extended?360:receipt?300:180;
  const attempt=extended?120:receipt?60:45;
  const requests=rounds*16;
  return {seconds,attempt,requests,minutes:seconds/30,perRequest:Math.floor(seconds*2000/requests)};
}
export function pairPlan(options:PairOptions,file:string,extended=false,progress=false) {
  if(!/^total-pairs-[0-9a-f]{24}\.json$/.test(file))throw Error("Invalid output");
  const {kind,service,rounds}=options;
  const receipt=kind==="receipt";
  const base=file.slice(0,-5).replace("total-pairs-",receipt?"extraction-":"total-pairs-");
  const script=receipt?"extraction-probe":"compare-json-output";
  const cost=pairCost(options,extended);
  return {...cost,first:base+"-a.json",second:base+"-b.json",
    command:'node --import tsx scripts/'+script+'.ts '+service+' "MODEL_ID" --rounds '+rounds+' --timeout-ms '+
      cost.attempt*1000+' --budget-ms '+cost.seconds*1000+' --format v2 --run --out '+base+'-a.json --pair-out '+base+'-b.json'+
      (progress?' --progress':'')};
}
