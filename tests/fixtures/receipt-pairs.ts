import {
  extractionLimit,extractionSchema,syntheticTrial,type ExtractionReport,type TrialName,
} from "../../features/benchmark/extraction-probe";
import {probeSlot} from "../../features/benchmark/json-probe";

export function receiptFixture(variants:TrialName[]=[],base=100,rounds=1):ExtractionReport {
  return {schema:extractionSchema,outputLimit:extractionLimit,rounds,timeoutMs:60000,budgetMs:300000,stopped:null,
    rows:Array.from({length:rounds*8},(_,i)=>{
      const slot=probeSlot(i);
      return {...slot,grade:syntheticTrial(slot.task,variants[i]??"original").result,echoed:true,ms:base+i*2};
    })};
}
export const receiptExamples=()=>({
  A:receiptFixture(["precision","original","original","unit","extra","original","missing","truncated"]),
  B:receiptFixture(["original","precision","original","unit","original","extra","null","duplicate"],140),
});
