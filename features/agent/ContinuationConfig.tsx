"use client";

import React,{ useEffect,useRef,useState } from "react";
import { readLocal } from "@/features/benchmark/reconcile-read";
import type {ConfigReview,InputPair} from "./continuation-types";
import {configText} from "./continuation-config-text";
import {studyText} from "./continuation-text";
import {localChoices} from "./continuation-config-client";
import {
  configExample, emptySide, estimate, localSide, presets, readConfig, reviewConfig,
  type ConfigResult,type ConfigSource,type Installed,type Preset,type ProfilePair
} from "./continuation-config";

type Props={locale:string;pair?:InputPair;demo:boolean;context?:ConfigSource;candidate?:"B"|"C";onChange:(config:ConfigReview)=>void};
type State={mode:"manual"|"file";profiles:ProfilePair}|{mode:"local";models:Installed[];choice:[string,string]};
function manual(candidate:string):State{return {mode:"manual",profiles:[emptySide("A"),emptySide(candidate)]};}

function Proof({locale,result,pair,candidate}:{locale:string;result:ConfigResult;pair:InputPair;candidate:string}){
  const c=configText(locale),s=studyText(locale);
  const names=["A",candidate],columns=[s.original,s.control];
  const {profiles,findings}=result;
  const show=(v?:string|number)=>v===undefined?c.unobserved:v===""?c.empty:v;
  return <>
    {profiles.map((side,i)=><div key={i} className="cc-stack">
      <strong>{names[i]} · {side.model}</strong>
      {[pair.original,pair.variant].map((seq,j)=>{
        const info=side.observed?.[j];
        const size=info?.tokens??estimate(seq);
        const reserve=Math.max(side.output.actual??0,side.reserve);
        return <div key={j}>
          <span data-cfg-window={i+"-"+j}>{columns[j]} · {info?c.labels.input:c.estimate} · {size} + {reserve} / {side.window}</span>
          {(info?.dropped.length||0)>0&&<p className="cc-notice" data-tone="warning">{c.clipped} · {info?.dropped.join(", ")}</p>}
        </div>;
      })}
    </div>)}
    <div role="status" data-cfg-level={result.review.level}>
      <strong>{c.levels[result.review.level]}</strong>
      {(["blocked","bundle","unknown"] as const).map(level=>{
        const list=findings.filter(f=>f.level===level);
        return list.length?<p key={level}>{level!==result.review.level&&<span>{c.levels[level]} · </span>}
          {[...new Set(list.map(f=>[f.side===undefined?"":names[f.side],f.column===undefined?"":columns[f.column],c.labels[f.key]].filter(Boolean).join(" ")))].join(" · ")}</p>:null;
      })}
    </div>
    <details data-cfg-records="">
      <summary>{c.records}</summary>
      <small>{c.explanation}</small>
      {profiles.map((side,i)=><div className="cc-stack cc-card" key={i}>
        <strong>{names[i]} · {side.model}</strong>
        <p>{c.labels.thinking} · {[side.thinking.default,side.thinking.selected,side.thinking.actual].map(k=>k?c.options[k]:c.unobserved).join(" → ")}</p>
        <p>{c.labels.output} · {[side.output.default,side.output.selected,side.output.actual].map(show).join(" → ")}</p>
        <p>{c.labels.history} · {c.origins[side.history]}</p>
        <p>{c.labels.source} · <bdi>{show(side.source)}</bdi></p>
        {([[c.preset,side.preset],[c.builtin,side.builtin],[c.labels.system,side.received]] as const).map(([name,value])=><div key={name}>{name}<pre dir="auto">{show(value)}</pre></div>)}
        {(["engine","parser","quantization","hardware","artifact","template"] as const).map(k=>
        <p key={k}>{c.labels[k]} · <bdi>{show(side[k])}{k==="template"&&side.controlTokens?" · "+side.controlTokens:""}</bdi></p>)}
        {side.observed?.map((obs,j)=><div key={j}>
          <strong>{columns[j]}</strong>
          <p>{c.labels.role} · {obs.roles.map(r=>c.roles[r]).join(" → ")}</p>
          <p>{c.labels.tools} · {obs.tools}</p>
        </div>)}
      </div>)}
    </details>
  </>;
}

const blocked:ConfigReview={level:"blocked",runnable:false,sides:[0,1].map(()=>({model:"",window:0,reserve:0,fingerprint:""})) as ConfigReview["sides"]};
const example:ConfigSource={sessionId:"SESSION_ID",turnId:"TURN_ID",step:0};
export function ContinuationConfig(props:Props){
  const ctx=props.context;
  return <Settings key={JSON.stringify([props.demo,ctx?.sessionId,ctx?.turnId,ctx?.step,props.candidate])} {...props}/>;
}
function Settings({pair,onChange,demo,context,candidate="B",locale}:Props){
  const c=configText(locale);
  const [preset,setPreset]=useState<Preset>("matched");
  const [setup,setSetup]=useState(()=>manual(candidate));
  const [result,finish]=useState<{key:string;data?:ConfigResult;format?:string}>();
  const [notice,tell]=useState<"invalid"|"unavailable">();
  const [busy,setBusy]=useState(false);
  const read=useRef<AbortController|null>(null);
  useEffect(()=>()=>read.current?.abort(),[]);
  const state=JSON.stringify([pair,setup,preset]);
  const latest=useRef("");
  const active=result?.key===state?result:undefined;
  const review=active?.data?.review??blocked;
  useEffect(()=>{
    const key=JSON.stringify(review);
    if(latest.current!==key){latest.current=key;onChange(review);}
  },[review,onChange]);
  const source=context?{sessionId:context.sessionId,turnId:context.turnId,step:context.step}:example;
  useEffect(()=>{
    let current=true;
    async function compute(){
      if(!pair)return;
      const simulated=await configExample(pair,candidate,preset,source);
      const local=setup.mode==="local"?setup.choice.map(model=>setup.models.find(m=>m.model===model)):undefined;
      const profiles=demo?simulated:setup.mode!=="local"?setup.profiles:local!.map(m=>m?localSide(m):emptySide("")) as ProfilePair;
      const selected=local?.[0]&&local[1]?[local[0],local[1]] as [Installed,Installed]:undefined;
      // Compare known synthetic controls only inside the drill. No inference or signed record.
      const data=await reviewConfig(demo?{...pair,verified:true}:pair,profiles,source,demo?undefined:selected);
      const format=demo?undefined:JSON.stringify({format:"studio.continuation.config.v1",origin:"record",...example,
        sides:simulated.map(s=>({...s,source:example.sessionId,model:"MODEL",artifact:"MODEL_SHA256",preset:"PRESET",builtin:"BUILTIN",received:"SYSTEM",
          observed:s.observed?.map(o=>({...o,tokens:"INPUT_TOKENS",tools:"TOOLS_SHA256"}))}))},null,2);
      if(current)finish({key:state,data,format});
    }
    void compute().catch(()=>{if(current)finish({key:state});});
    return ()=>{current=false;};
    // state includes all input and profile fields. Settings remounts when the source changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[state]);

  async function choose(file?:File){
    read.current?.abort();
    const ctrl=new AbortController(); read.current=ctrl;
    setBusy(true);tell(undefined);
    try{
      if(file){
        const profiles=readConfig(await readLocal(file,ctrl.signal),context);
        if(!ctrl.signal.aborted)setSetup({mode:"file",profiles});
      }else{
        const models=await localChoices(ctrl.signal);
        if(models.length<2)throw Error("catalog");
        if(!ctrl.signal.aborted)setSetup({mode:"local",models,choice:["",""]});
      }
    }catch{if(!ctrl.signal.aborted)tell(file?"invalid":"unavailable");}
    finally{if(!ctrl.signal.aborted)setBusy(false);}
  }
  const names=["A",candidate];
  return <section className="cc-stack cc-card" data-cfg="" aria-busy={busy}>
    <h3>{c.title}</h3>
    {demo?<label>{c.example}<select data-cfg-preset="" value={preset} onChange={e=>setPreset(e.target.value as Preset)}>
      {presets.map(k=><option key={k} value={k}>{c.samples[k]}</option>)}
    </select></label>:<>
      <small>{c.warning}</small>
      <div className="cc-row">
        <label data-triage-picker="">{c.import}<input data-cfg-file="" type="file" accept=".json" disabled={busy}
          onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void choose(f);}}/></label>
        <button type="button" className="cc-button" disabled={busy} data-cfg-catalog="" onClick={()=>void choose()}>{c.catalog}</button>
        {setup.mode!=="manual"&&<button type="button" className="cc-button" disabled={busy} onClick={()=>{setSetup(manual(candidate));tell(undefined);}}>{c.form}</button>}
      </div>
      {notice&&<p role="alert">{c[notice]}</p>}
      {setup.mode==="local"?<>
        <p>{c.local}</p>
        {names.map((name,i)=><label key={i}>{name} · {c.choose}
          <select value={setup.choice[i]} data-cfg-select={i} disabled={busy} onChange={e=>{
            const choice=setup.choice.slice() as [string,string];choice[i]=e.target.value;setSetup({...setup,choice});
          }}>
            <option value="">{c.choose}</option>
            {setup.models.map(m=><option key={m.model} value={m.model}>{m.model} · {m.quantization}</option>)}
          </select>
        </label>)}
      </>:setup.mode==="manual"?<details>
        <summary>{c.form}</summary>
        {names.map((name,i)=><div className="cc-stack" key={name}>
          {(["model","window","reserve"] as const).map(k=><label key={k}>{name} · {c.labels[k]}
            <input type={k==="model"?"text":"number"} value={setup.profiles[i][k]||""} min={k==="model"?undefined:1}
              maxLength={k==="model"?256:undefined} disabled={busy} autoComplete="off" data-cfg-field={name+"-"+k}
              onChange={e=>{
                const profiles=setup.profiles.slice() as ProfilePair;
                profiles[i]={...profiles[i],[k]:k==="model"?e.target.value:Number(e.target.value)};
                setSetup({mode:"manual",profiles});
              }} />
          </label>)}
        </div>)}
      </details>:null}
      {active?.format&&<details><summary>{c.hash}</summary><p>{c.need}</p>
        <label>studio.continuation.config.v1<textarea readOnly value={active.format} rows={8}/></label>
      </details>}
    </>}
    {active?.data&&pair?<Proof locale={locale} result={active.data} pair={pair} candidate={candidate}/>:active&&!active.data?<p role="alert">{c.invalid}</p>:null}
  </section>;
}
