import { jsonProbeSchema, probeSlot, type ProbeReport } from "../../features/benchmark/json-probe";

export function probeFixture(rounds=2):ProbeReport {
  return {schema:jsonProbeSchema,outputLimit:96,rounds,budgetMs:180000,timeoutMs:45000,stopped:null,service:"ollama",
    rows:Array.from({length:rounds*8},(_,index)=>{
      const pos=probeSlot(index);
      const ok=pos.task===1 || (pos.task===2 && pos.arm==="schema") || (pos.task===3 && pos.arm==="prompt");
      return {...pos,ms:450,outcome:ok?"correct":"format",detail:{index,width:1,source:"upstream",
        finish:"stop",shape:ok?"object":"fence",unfenced:ok?null:"correct",reasoning:false,echoed:true,
        catalogMs:9,mode:null,prompt:32,cached:null}};
    })};
}
