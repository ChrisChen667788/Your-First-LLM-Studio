"use client";
import {useState} from "react";
import {exampleProtocol,replayProtocol,type TicketRun} from "@/lib/agent/ticket-protocol";
import type {TicketScenario} from "@/lib/agent/ticket-replay";

async function send(data:object){
  const response=await fetch("/api/benchmarks/ticket-lab",{method:"POST",redirect:"error",headers:{"content-type":"application/json","x-studio-lab":"ticket"},body:JSON.stringify(data)});
  if(!response.ok)throw Error("offline");
  return response.json();
}
export function TicketLab({scenario,zh}:{scenario:TicketScenario;zh:boolean}){
 const t=(a:string,b:string)=>zh?a:b;
 const [text,setText]=useState(()=>JSON.stringify(exampleProtocol(scenario),null,2));
 const [models,setModels]=useState<string[]>([]);
 const [model,setModel]=useState("");
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [live,setLive]=useState<TicketRun>();
 const style="rounded border border-cyan-400/40 p-2 text-cyan-200 disabled:opacity-40";
 async function start(list:boolean){
   if(busy)return;
   setBusy(true);setError("");setLive(undefined);
   try{
     if(list){
       const r=await send({action:"list"});setModels(r.models);setModel(r.models[0]??"");
       if(!r.models.length)setError(t("未发现已安装的本地模型。","No installed local model."));
     }else setLive(await send({action:"run",model,scenario,confirm:true}));
   }catch{setError(t("请检查本机 Ollama 连接、操作权限和运行中的测试。未自动重试。","Check Ollama, permissions and active tests. No automatic retry."));}
   finally{setBusy(false);}
 }
 function report(r:TicketRun){
   const labels={id:t("缺少或重复调用编号","Missing or duplicate ID"),text:t("未收到工具事件","No tool event"),multiple:t("每轮必须恰好一次调用","Expected one call per turn"),reply:t("回执或编号不匹配","Mismatched result or ID"),trace:t("记录格式不符","Invalid trace"),backend:t("模型响应未核实","Unverified response")};
   const ok=!r.fault&&r.result.status==="passed";
   return <div className="space-y-1 break-words" aria-live="polite">
     <p className={ok?"text-emerald-300":"text-amber-200"}>{r.fault?labels[r.fault]:ok?t("四步通过","All four steps passed"):t("未完成","Incomplete")+" · "+(r.result.issue??r.result.next)} · {t("内存工单","In-memory tickets")} {r.result.rows.length}</p>
     {r.events.map((e,i)=><details key={i}><summary className="cursor-pointer break-all">{i+1}. {e.name} · {e.id}</summary><code className="break-all">{e.arguments}</code></details>)}
   </div>;
 }
 return <div className="my-3 space-y-3 border-t border-white/15 pt-3 text-xs leading-5 text-slate-300">
  <details><summary className="cursor-pointer">{t("协议回放 · 核对调用和回执编号","Protocol replay · Match calls to results")}</summary>
    <p>{t("交替粘贴助手工具事件与工具回执。提交后模拟断线，回执填 connection_lost，其余填 ok。粘贴内容仅作模拟。","Alternate assistant tool calls and tool replies. Use connection_lost after creation, ok elsewhere. Pasted data is simulation only.")}</p>
    <textarea className="w-full rounded bg-slate-950 p-2 font-mono" rows={6} aria-label={t("协议记录","Protocol trace")} value={text} onChange={e=>setText(e.target.value)}/>
    {report(replayProtocol(text,scenario))}
  </details>
  <details><summary className="cursor-pointer">{t("原生工具调用 · 本机 Ollama","Native tool calls · Local Ollama")}</summary>
    <p>{t("仅向 127.0.0.1:11434 发送选中的虚构场景，最多 4 次。批准和断线由程序模拟，只写内存。","Send the selected fictional scenario to 127.0.0.1:11434 only, up to 4 calls. Simulated approval and disconnect. Writes stay in memory.")}</p>
    <div className="flex flex-wrap gap-2 py-2"><button className={style} type="button" disabled={busy} onClick={()=>void start(true)}>{t("读取本机列表","List local models")}</button>
    {model&&<><select aria-label={t("工具测试模型","Tool model")} className="max-w-full bg-slate-950" value={model} disabled={busy} onChange={e=>{setModel(e.target.value);setLive(undefined);}}>{models.map(k=><option key={k}>{k}</option>)}</select>
    <button className={style} type="button" disabled={busy} onClick={()=>void start(false)}>{t("发送模拟工单","Send fictional ticket")}</button></>}</div>
    {busy&&t("等待本机响应…","Waiting for local response…")}{error&&<p role="alert">{error}</p>}{live&&report(live)}
  </details>
 </div>;
}
