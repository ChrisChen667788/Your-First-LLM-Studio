import { services, type LoadService } from "./local-load";

export type PairOptions={service:LoadService;rounds:number;kind:"total"|"receipt"};
export function pairPlan({service,rounds,kind}:PairOptions,file:string) {
  if(!/^total-pairs-[0-9a-f]{24}\.json$/.test(file))throw Error("Invalid output");
  const receipt=kind==="receipt";
  if(!services.includes(service)||!Number.isInteger(rounds)||rounds<1||rounds>(receipt?2:4))throw Error("Invalid plan");
  const base=file.slice(0,-5).replace("total-pairs-",receipt?"extraction-":"total-pairs-");
  const script=receipt?"extraction-probe":"compare-json-output";
  const seconds=receipt?300:180;
  return {first:base+"-a.json",second:base+"-b.json",minutes:seconds/30,requests:rounds*16,
    command:'node --import tsx scripts/'+script+'.ts '+service+' "MODEL_ID" --rounds '+rounds+' --timeout-ms '+
      (receipt?60000:45000)+' --budget-ms '+seconds*1000+' --format v2 --run --out '+base+'-a.json --pair-out '+base+'-b.json'};
}
