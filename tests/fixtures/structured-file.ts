import { type StructuredMeta, totalV2, receiptV2 } from "../../features/benchmark/structured-report";
import { probeFixture } from "./json-probe";
import { receiptExamples } from "./receipt-pairs";

export function structuredFixture(side:"A"|"B"="A") {
  const report=probeFixture(1);
  if(side==="B"){report.rows[0].ms++;report.rows[0].outcome="value";}
  const meta:StructuredMeta={protocol:"ollama",batch:{id:"d14cafe90000e000b0000002",side},rejectedInput:false,
    catalog:{variant:false,revision:true,quantization:true,loaded:4096,maximum:32768},
    observations:report.rows.map(()=>({revision:false,quantization:false,mode:null,submitted:null,context:4096,inputCut:false}))};
  return {report,schema:totalV2,meta};
}
export function receiptV2Fixture(side:"A"|"B"="A"){
  return {schema:receiptV2,report:receiptExamples()[side],meta:structuredFixture(side).meta};
}
