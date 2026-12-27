import { connect } from "node:net";
import assert from "node:assert/strict";
import { privateLoopback } from "../features/runtime/private-loopback";
import { verifyOllamaFiles } from "../features/benchmark/private-artifact";
import { checkTrialTarget, localTrialCatalog } from "../features/benchmark/trial-catalog";
async function probe(){
  const port=Number(process.argv[2]);
  assert.ok(Number.isInteger(port)&&port>1024&&port!==11434);
  const reason=await new Promise<string>((resolve,reject)=>{
    const socket=connect({host:"127.0.0.1",port});
    socket.setTimeout(4000,()=>socket.destroy(Error("timeout")));
    socket.once("connect",()=>{socket.destroy();reject(Error("OS isolation is not active"));});
    socket.once("error",(error:NodeJS.ErrnoException)=>resolve(error.code??"unknown"));
  });
  assert.ok(["EPERM","EACCES"].includes(reason),"The negative control must be blocked by the OS");
  const signal=AbortSignal.timeout(12000);
  const {targets}=await localTrialCatalog(signal);
  const model=targets.filter(x=>x.bytes<=2*1024**3).sort((a,b)=>a.bytes-b.bytes)[0];
  assert.ok(model,"No eligible small, local model");
  assert.equal(await checkTrialTarget(model,signal),"ready");
  await verifyOllamaFiles(model.name,model.digest);
  // Metadata requests above use the same transport as the private preflight.
  const response=await privateLoopback("http://127.0.0.1:11434/v1/chat/completions",{
    method:"POST",signal:AbortSignal.timeout(120000),
    body:JSON.stringify({model:model.name,stream:false,max_tokens:24,reasoning_effort:"none",
      messages:[{role:"user",content:"Return just the number for 2+2."}]})});
  assert.ok(response.ok);
  const data=await response.json();
  assert.ok(data.choices?.[0]?.message?.content?.trim());
  console.log(JSON.stringify({blocked:reason,modelBytes:model.bytes,verifiedLayers:true,reply:true}));
}
probe().catch(e=>{console.error(e.message);process.exitCode=1;});
