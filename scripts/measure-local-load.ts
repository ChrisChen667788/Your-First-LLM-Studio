// Small, opt-in end-to-end check. Only synthetic prompts and loopback services.
// The same questions run at both widths. Failures stay in the denominator.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";

async function measure() {
  const [service, model, rawPort] = process.argv.slice(2);
  if (!["lm-studio","ollama","vllm"].includes(service) || !model)
    throw Error("Usage: tsx scripts/measure-local-load.ts lm-studio|ollama|vllm model-id [port]");
  const port = Number(rawPort ?? (service==="lm-studio" ? 1234 : service==="ollama" ? 11434 : 8000));
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error("Invalid port");
  const dir = mkdtempSync(join(tmpdir(), "studio-load-"));
  process.env.LOCAL_AGENT_DATA_DIR=dir;
  try {
    const {discoverUserManagedEndpoint,listUserManagedTargets} = await import("../features/runtime/user-managed-endpoints");
    const {resolveEvaluationTarget} = await import("../features/benchmark/evaluation-targets");
    const {runBenchmarkSample} = await import("../features/benchmark/run-sample-orchestration");
    await discoverUserManagedEndpoint("http://127.0.0.1:"+port+"/v1",service==="vllm"?"compatible":service);
    const item=listUserManagedTargets().find(m=>m.modelDefault===model);
    if (!item) throw Error("Model missing from eligible local catalog");
    const target=resolveEvaluationTarget(item,"standard");
    const tasks=[["7+4","11"],["6+8","14"],["9+8","17"],["8+4","12"]];
    async function sample([q,expected]:string[],index:number){
      const start=performance.now();
      const result=await runBenchmarkSample(target,2048,96,
        "Calculate "+q+". Return just the number. /no_think","balanced",
        {singleAttempt:true,ensureGateway:false,personalOutputBudget:true,thinkingMode:"standard"});
      return {index,ms:Math.round(performance.now()-start),firstMs:result.firstTokenLatencyMs,
        tokens:result.completionTokens,finish:result.finishReason,ok:result.ok,
        correct:result.ok && result.finishReason!=="length" && result.outputText?.trim()===expected};
    }
    const warmup=await sample(["2+1","3"],-1);
    if (!warmup.ok) throw Error("Local warmup failed");
    const batches=[];
    for (const width of [1,2]) {
      const rows=[];
      const start=performance.now();
      for(let i=0;i<tasks.length;i+=width) {
        const group=await Promise.all(tasks.slice(i,i+width).map((t,k)=>sample(t,i+k)));
        rows.push(...group);
        if(group.some(r=>!r.ok))break;
      }
      const wallMs=Math.round(performance.now()-start);
      batches.push({width,wallMs,planned:tasks.length,completed:rows.filter(r=>r.ok).length,
        correct:rows.filter(r=>r.correct).length,rows});
      if (rows.some(r=>!r.ok))break;
    }
    console.log(JSON.stringify({schema:"studio.local-load.v1",service,protocol:service==="vllm"?"compatible":service,
      requestedContext:2048,quantization:item.quantizationLabel,
      loadedContext:"loadedContext" in item ? item.loadedContext : undefined,
      node:process.version,platform:process.platform,arch:process.arch,measuredAt:new Date().toISOString(),warmup,batches},null,2));
    if(batches.length!==2||batches.some(b=>b.completed!==b.planned))process.exitCode=1;
  } finally { rmSync(dir,{recursive:true,force:true}); }
}
measure().catch(error=>{console.error(error.message);process.exitCode=1;});
