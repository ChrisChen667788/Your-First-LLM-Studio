import {useEffect,useRef,useState} from "react";
import {BENCHMARK_DEVICE_API_PATH} from "./contracts";
import type {StockReport} from "./inventory";
import {readDiagnosticReceipt} from "./stock-handoff";
import {diagnosticChoices,type DiagnosticChoices,type DiagnosticPlan,type Template} from "./stock-diagnostic-plan";

type Flight={controller:AbortController;ticket?:string};
type Choice={A:string;B:string};
const empty={A:"",B:""};
const reasons=["busy","expired","pressure","cancelled","timeout","unavailable","invalid"] as const;
export type DiagnosticError=typeof reasons[number]|"disabled"|"uncertain";
type Session={choices:DiagnosticChoices;expires:number};
type Mode=StockReport["mode"];

function request(action:string,headers:Record<string,string>,signal:AbortSignal){
  return fetch(BENCHMARK_DEVICE_API_PATH,{method:"POST",redirect:"error",cache:"no-store",mode:"same-origin",signal,
    headers:{"x-studio-lab":"device-check","x-device-action":action,"x-device-protocol":"2",...headers}});
}
function stop(job?:Flight){
  if(!job)return;
  job.controller.abort();
  if(job.ticket)void request("stop",{"x-device-ticket":job.ticket},AbortSignal.timeout(5000)).catch(()=>undefined);
}
function failure(status:number,reason:unknown):DiagnosticError {
  if(status===403)return "disabled";
  return reasons.find(r=>r===reason)??"unavailable";
}

export function useStockDiagnostic(plan:DiagnosticPlan){
  const {slot,options}=plan;
  const flight=useRef<Flight|undefined>(undefined);
  const [session,list]=useState<Session>();
  const [selection,select]=useState<Choice>(empty);
  const [receipt,show]=useState<ReturnType<typeof readDiagnosticReceipt>>();
  const result=receipt?.result;
  const [error,warn]=useState<DiagnosticError>();
  const [phase,set]=useState<"idle"|"catalog"|"running">("idle");
  const [confirmed,confirm]=useState(false);
  const [mode,setMode]=useState<Mode>(options.mode);
  const [template,setTemplate]=useState<Template>("standard");
  const choices=session?.choices;
  const duplicate=!!selection.A&&!!selection.B&&options.A===options.B&&
    choices?.A.find(v=>v.id===selection.A)?.label===choices?.B.find(v=>v.id===selection.B)?.label;
  const ready=!!session&&!!selection.A&&!!selection.B&&!duplicate&&phase==="idle";

  function invalidate(){
    list(undefined);select(empty);confirm(false);
  }
  useEffect(()=>()=>{
    const current=flight.current;
    flight.current=undefined;
    stop(current);
  },[]);
  useEffect(()=>{
    if(!session)return;
    const timer=setTimeout(()=>{
      if(!flight.current){invalidate();warn("expired");}
    },Math.max(0,session.expires-Date.now()));
    return ()=>clearTimeout(timer);
  },[session]);

  function cancel(){
    const job=flight.current;
    if(!job)return;
    flight.current=undefined;
    stop(job);invalidate();set("idle");warn("cancelled");
  }
  async function send(run:boolean){
    if(flight.current||result||run&&(!confirmed||!ready))return;
    if(run&&(!session||session.expires<=Date.now())){invalidate();warn("expired");return;}
    const job:Flight={controller:new AbortController(),ticket:run?crypto.randomUUID():undefined};
    flight.current=job;
    const deadline=AbortSignal.timeout(run?options.budgetMs+8000:15000);
    const signal=AbortSignal.any([deadline,job.controller.signal]);
    const since=Date.now();
    set(run?"running":"catalog");warn(undefined);invalidate();
    try{
      const headers:Record<string,string>=run?{
        "x-device-confirm":"local-diagnostic","x-device-ticket":job.ticket!,
        "x-diagnose-a":selection.A,"x-diagnose-b":selection.B,
        "x-diagnose-slot":String(slot),"x-diagnose-order":options.order,"x-diagnose-mode":mode,
        "x-diagnose-template":template,"x-diagnose-timeout":String(options.timeoutMs),"x-diagnose-budget":String(options.budgetMs),
      }:{"x-diagnose-a":options.A,"x-diagnose-b":options.B};
      const res=await request(run?"diagnose-start":"diagnose-catalog",headers,signal);
      const data=await res.json();
      if(flight.current!==job)return;
      if(!res.ok){warn(failure(res.status,data?.reason));return;}
      if(run)show(readDiagnosticReceipt(data,{slot,mode,order:options.order}));
      else {
        const choices=diagnosticChoices.parse(data);
        if(since+choices.ttlMs<=Date.now()){warn("expired");return;}
        list({choices,expires:since+choices.ttlMs});
      }
    }catch{
      if(flight.current!==job)return;
      if(run)stop(job);
      warn(run?"uncertain":deadline.aborted?"timeout":"unavailable");
    }finally{
      if(flight.current===job){flight.current=undefined;set("idle");}
    }
  }
  return {phase,choices,selection,confirmed,confirm,ready,duplicate,error,mode,template,result,counts:receipt?.counts,cancel,
    list:()=>send(false),start:()=>send(true),
    choose:(next:Choice)=>{confirm(false);select(next);},
    settings:(mode:Mode,template:Template)=>{setMode(mode);setTemplate(template);confirm(false);},
    reset:()=>{invalidate();show(undefined);warn(undefined);},
  };
}
