// Synthetic arithmetic only. No URL input, provider credentials, saved targets or automatic fallback.
import { jsonProbeSchema, parseProbe, probeSlot, type ProbeError, type ProbeReport } from "../features/benchmark/json-probe";
import { outputLimit } from "../features/benchmark/load-observations";
import { BENCHMARK_DEFAULT_SYSTEM_PROMPT } from "../features/benchmark/contracts";
import { loadLoopback } from "../features/runtime/private-loopback";
import { readServiceCatalog } from "../features/runtime/user-managed-catalog";
import { listUserManagedTargets, EndpointRefreshConflict } from "../features/runtime/user-managed-endpoints";
import { runUserManagedChat } from "../features/runtime/user-managed-chat";
import { resolveEvaluationTarget } from "../features/benchmark/evaluation-targets";
import { captureResponse, stableGeneration } from "./load-observations";
import { planLoad, taskAt, classifyAnswer } from "./local-load-plan";

const usage="tsx scripts/compare-json-output.ts lm-studio|ollama|vllm MODEL_ID [port] [--rounds 1..4] [--timeout-ms N] [--budget-ms N] [--run]";
function options(args:string[]) {
  const flagStart=args.findIndex((s,i)=>i>=2 && s.startsWith("--"));
  const base=flagStart<0?args:args.slice(0,flagStart);
  const flags=args.slice(base.length);
  let run=false;
  const valid=[...base,"--deadline-ms","1"];
  let rounds=false;
  while(flags.length) {
    const key=flags.shift()!;
    if(key==="--run" && !run) { run=true; continue; }
    if(!["--rounds","--timeout-ms","--budget-ms"].includes(key)) throw Error();
    if(key==="--rounds") rounds=true;
    valid.push(key,flags.shift()??"");
  }
  if(!rounds) valid.push("--rounds","2");
  const parsed=planLoad(valid);
  if(parsed.plan.rounds>4) throw Error();
  return {...parsed,run};
}
async function main() {
  if(process.argv[2]==="--help"){ console.log(usage); return; }
  let opts:ReturnType<typeof options>;
  try { opts=options(process.argv.slice(2)); }
  catch { console.error(usage); process.exitCode=2; return; }
  const {service,model,port,plan:{rounds,timeoutMs,budgetMs}}=opts;
  const common={service,rounds,timeoutMs,budgetMs,outputLimit} as const;
  if(!opts.run) {
    console.log(JSON.stringify({...common,preview:true,pairs:rounds*4,requests:rounds*8,peak:1}));
    return;
  }
  const result:ProbeReport={schema:jsonProbeSchema,...common,rows:[],stopped:null};
  const protocol=service==="vllm"?"compatible":service;
  const baseUrl="http://127.0.0.1:"+port+"/v1";
  const transport=loadLoopback(port);
  const cancel=new AbortController(), budget=AbortSignal.timeout(budgetMs);
  const stop=()=>cancel.abort();
  process.once("SIGINT",stop);
  process.once("SIGTERM",stop);
  const control=AbortSignal.any([cancel.signal,budget]);
  function failure(e:unknown,timeout?:AbortSignal):ProbeError {
    const msg=e instanceof Error?e.message:"";
    if(cancel.signal.aborted) return "cancelled";
    if(budget.aborted) return "budget";
    if(timeout?.aborted) return "timeout";
    if(e instanceof EndpointRefreshConflict || /differs from the selected|conflicting model identities/.test(msg)) return "identity";
    if(/out of memory/i.test(msg)) return "memory";
    if(/HTTP (429|503)/.test(msg)) return "busy";
    if(/HTTP (400|415|422)/.test(msg)) return "rejected";
    return "transport";
  }
  try {
    const sameGeneration=stableGeneration(model);
    const snapshot=await readServiceCatalog(baseUrl,protocol,control,transport);
    const item=listUserManagedTargets([{baseUrl,service:protocol,...snapshot}]).find(m=>m.modelDefault===model);
    if(!item) throw new EndpointRefreshConflict("Missing model");
    const target=resolveEvaluationTarget(item,"standard");
    if(target.resolvedBaseUrl!==baseUrl || target.resolvedModel!==model) throw new EndpointRefreshConflict("Target changed");
    for(let i=0;i<rounds*8;i++) {
      control.throwIfAborted();
      const slot=probeSlot(i), task=taskAt(slot.task-1,"json");
      const timeout=AbortSignal.timeout(timeoutMs), signal=AbortSignal.any([control,timeout]);
      const start=performance.now(), elapsed=()=>Math.round(performance.now()-start);
      try {
        let reasoning=false;
        const reply=await runUserManagedChat({target,signal,standardBenchmark:true,maxTokens:outputLimit,
          beforeProbe:()=>signal.throwIfAborted(),probeTransport:transport,syntheticTotalSchema:slot.arm==="schema",
          onReasoningSignal:()=>{reasoning=true;},
          messages:[{role:"system",content:BENCHMARK_DEFAULT_SYSTEM_PROMPT},{role:"user",content:task.prompt}]});
        signal.throwIfAborted();
        if(!sameGeneration(reply)) throw new EndpointRefreshConflict("Changed model");
        const outcome=classifyAnswer(reply.content,reply.finishReason,task.expected,"json");
        const ms=elapsed();
        const detail=captureResponse(reply,{index:i,ms,firstMs:null,visibleMs:null,startMs:null,tokens:null,outcome},1,reasoning,task.expected,"json");
        result.rows.push({...slot,ms,outcome,detail});
      } catch(e) {
        result.stopped=failure(e,timeout);
        result.rows.push({...slot,ms:elapsed(),outcome:result.stopped,detail:null});
        break;
      }
    }
  } catch(e) { result.stopped=failure(e); }
  finally { process.off("SIGINT",stop); process.off("SIGTERM",stop); }
  console.log(JSON.stringify(parseProbe(JSON.stringify(result)),null,2));
  if(result.stopped) process.exitCode=1;
}
main().catch(()=>{console.error("Could not validate comparison."); process.exitCode=1;});
