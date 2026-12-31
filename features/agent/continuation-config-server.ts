import { createHash } from "node:crypto";
import { request as send } from "node:http";
import { z } from "zod";
import { assertTrustedOperatorRequest } from "@/features/security/operator-auth";
import { reportsRemote } from "@/features/runtime/remote-flags";
import { verifyOllamaFiles } from "@/features/benchmark/private-artifact";
import { readObject } from "@/features/benchmark/portable-service-parser";
import { readLocalTrial, localTrialCatalog, checkTrialTarget, type TrialTarget } from "@/features/benchmark/trial-catalog";
import { chatInput, installed, localWindow, localReserve } from "./continuation-config";

const run=z.strictObject({
  action:z.literal("run"), model:installed.shape.model, fingerprint:installed.shape.fingerprint,
  reserve:z.literal(localReserve),input:z.array(z.strictObject({
    role:z.enum(["user","assistant","system"]),content:z.string().min(1).max(localWindow)
  })).min(1).max(128).refine(chatInput)
});
const schema=z.discriminatedUnion("action",[z.strictObject({action:z.literal("catalog")}),run]);
type Run=z.infer<typeof run>;
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{"cache-control":"private, no-store, no-transform"}});
const invalid=(status:number)=>reply({enabled:false},status);

function allow(r:Request){
  const url=new URL(r.url),h=r.headers,host=h.get("host");
  if(process.env.FIRST_LLM_WEB_HOST!=="127.0.0.1" || process.env.FIRST_LLM_DEVICE_CHECK!=="1" ||
     r.method!=="POST" || r.signal.aborted || !host || !/^127\.0\.0\.1(?::\d{1,5})?$/.test(host) ||
     !["localhost","127.0.0.1"].includes(url.hostname) || url.protocol!=="http:" || url.search ||
     url.port!==new URL("http://"+host).port || h.get("origin")!=="http://"+host ||
     h.get("sec-fetch-site")!=="same-origin" || h.get("x-studio-lab")!=="continuation" ||
     h.get("content-type")!=="application/json" ||h.has("content-encoding")||h.has("transfer-encoding")||
     h.has("forwarded")||h.has("x-real-ip")||
     (h.has("x-forwarded-host")&&h.get("x-forwarded-host")!==host)||
     (h.has("x-forwarded-for")&&!["127.0.0.1","::ffff:127.0.0.1"].includes(h.get("x-forwarded-for")!)))return false;
  assertTrustedOperatorRequest(r);
  return true;
}
async function body(r:Request){
  const max=32768;
  if(!r.body || Number(r.headers.get("content-length"))>max)throw Error("body");
  const reader=r.body.getReader();
  const chunks:Uint8Array[]=[];
  let size=0;
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done) break;
      if((size+=value.length)>max)throw Error("body");
      chunks.push(value);
    }
  }finally{await reader.cancel().catch(()=>{});}
  const raw=new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks));
  return schema.parse(readObject(raw));
}
export function localOption(m:TrialTarget){
  const fingerprint=createHash("sha256").update(JSON.stringify(["local-chat-v1",m.digest,m.version,m.bytes,m.quantization,localWindow,localReserve])).digest("hex");
  return {model:m.name,quantization:m.quantization,version:m.version,fingerprint};
}
export function localRequest(data:Run){
  return {model:data.model,messages:data.input,stream:false,think:false,
    options:{temperature:0,num_predict:localReserve,num_ctx:localWindow}};
}
// A single native loopback call. No redirects, proxy, plugins, retrieval, or automatic retries.
async function generate(payload:ReturnType<typeof localRequest>,signal:AbortSignal){
  const data=JSON.stringify(payload);
  const res=await new Promise<import("node:http").IncomingMessage>((resolve,reject)=>{
    const req=send({hostname:"127.0.0.1",port:11434,path:"/api/chat",method:"POST",signal,agent:false,
      headers:{"content-type":"application/json","content-length":Buffer.byteLength(data)}},resolve);
    req.once("error",reject);req.end(data);
  });
  try{
    if(res.statusCode!==200)throw Error("response");
    const chunks:Buffer[]=[];
    let size=0;
    for await(const chunk of res){
      signal.throwIfAborted();
      if((size+=chunk.length)>512*1024)throw Error("large");
      chunks.push(chunk);
    }
    if(!res.complete)throw Error("incomplete");
    return readObject(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)));
  }finally{res.destroy();}
}
export function localAnswer(raw:unknown,name:string){
  const result=z.object({model:z.literal(name),done:z.literal(true),done_reason:z.enum(["stop","length"]),
    prompt_eval_count:z.int().nonnegative().optional(),error:z.null().optional(),
    message:z.object({role:z.literal("assistant"),content:z.string().min(1).max(60000),
      thinking:z.literal("").optional(),tool_calls:z.array(z.unknown()).max(0).optional()})
  }).parse(raw);
  if(reportsRemote(raw)||reportsRemote((raw as {message:unknown}).message)||!result.message.content.trim()||
    (result.prompt_eval_count??0)+localReserve>localWindow)throw Error("unsafe");
  return {text:result.message.content,truncated:result.done_reason!=="stop"};
}
const defaults={read:readLocalTrial,files:verifyOllamaFiles,generate,allow};
export function continuationService(deps=defaults){
  let busy=false;
  async function verify(target:TrialTarget,signal:AbortSignal){
    const status=await checkTrialTarget(target,signal,async(path,s,model)=>{
      const value=await deps.read(path,s,model);
      if(path==="/api/show"){
        const info=value as {system?:unknown;messages?:unknown;template?:unknown};
        if(typeof info.template!=="string"||!info.template.trim()|| (info.system!=null && info.system!=="")||
        (info.messages!=null&&(!Array.isArray(info.messages)||info.messages.length)))throw Error("preset");
      }
      return value;
    });
    if(status!=="ready")throw Error("changed");
  }
  return async (r:Request)=>{
    let data:z.infer<typeof schema>;
    try{if(!deps.allow(r))return invalid(403);data=await body(r);}catch{return invalid(400);}
    if(busy||r.signal.aborted)return invalid(409);
    busy=true;
    try{
      const signal=AbortSignal.any([r.signal,AbortSignal.timeout(90000)]);
      const {targets}=await localTrialCatalog(signal,deps.read);
      if(data.action==="catalog")return reply({models:targets.map(localOption)});
      const current=targets.find(m=>m.name===data.model);
      if(!current||localOption(current).fingerprint!==data.fingerprint)return invalid(409);
      await deps.files(current.name,current.digest);
      signal.throwIfAborted();
      await verify(current,signal);
      signal.throwIfAborted();
      const answer=localAnswer(await deps.generate(localRequest(data),signal),current.name);
      await verify(current,signal);
      signal.throwIfAborted();
      return reply(answer);
    }catch{return invalid(503);}finally{busy=false;}
  };
}
export const runContinuation=continuationService();
