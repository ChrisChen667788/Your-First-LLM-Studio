"use client";

import React, { useEffect, useRef, useState } from "react";
import { readLocal } from "@/features/benchmark/reconcile-read";
import type { InputPair, InputPick, Message, StudyContext } from "./continuation-types";
import { modes, reviseStudy, type Edit, type Mode } from "./continuation-input";
import { inputText } from "./continuation-input-text";
import { availableLines, exercise, inputExample, materialPlan, readInputSource, type InputSource } from "./continuation-input-source";
import { studyText } from "./continuation-text";
import { ticketWords } from "./triage-intent";

type Props = {
  context:StudyContext;
  onChange:(pair:InputPair|undefined)=>void;
  restored?:InputPick;
};

function Messages({rows,locale}:{rows:Message[];locale:string}){
  const {roles}=inputText(locale);
  return <div className="cc-stack">
    {rows.map((m,i)=><div key={i}>
      <small>{i+1} · {roles[m.role]} · {m.group}</small>
      <pre dir="auto">{m.content}</pre>
    </div>)}
  </div>;
}

export function ContinuationInputs(props:Props){
  const {context:c,restored}=props;
  return <Inputs key={JSON.stringify([c.locale,c.sessionId,c.turnId,c.turn,c.step,c.branch,c.decision,c.demo,restored])}
    {...props} />;
}

function Inputs({context:c,onChange,restored}:Props){
  const {locale}=c;
  const u=inputText(locale), {t}=u, copy=studyText(locale);
  const lines=availableLines(c);
  const recent=c.intent.accepted.filter(m=>m.role==="quantity" && lines.some(l=>l.turn===m.turn))
    .sort((a,b)=>b.turn-a.turn)[0];
  const [edit,set]=useState<Edit>(()=>restored?.mode==="restore"?
    {turn:restored.turn, position:restored.position, mode:"restore"}:{turn:recent?.turn??lines.at(-1)?.turn??0});
  const [source,load]=useState<InputSource>();
  const [error,setError]=useState(false);
  const [reading,busy]=useState(false);
  const read=useRef<AbortController|null>(null);
  useEffect(()=>()=>read.current?.abort(),[]);
  const input=source??exercise(c,edit.turn);
  const current=lines.find(l=>l.turn===edit.turn);
  const mode=edit.mode??(input.messages.some(m=>m.turn===edit.turn)?"remove":"restore");
  const {two,three,hold}=ticketWords(locale);
  const defaults:Partial<Record<Mode,string>>=c.demo?{
    quantity:t("四张","four","四張","네 장","4枚"),noise:three,
    paraphrase:t("暂不提交","Hold off on submitting","暫不提交","아직 제출하지 말아 주세요","提出はまだ控えてください"),
    remove:current?.text.includes(two)&&current.text.includes(hold)?current.text.slice(0,current.text.indexOf(hold)):"",
  }:{};
  const replacement=edit.replacement??defaults[mode]??"";
  const {pair,positions,problem,changes,leftRestored}=reviseStudy(c,input,{...edit,mode,replacement});
  const currentPair=reading?undefined:pair;
  const last=useRef<string>();
  // Parent may create fresh objects each render. Publish semantic changes only.
  useEffect(()=>{
    const key=JSON.stringify(currentPair??null);
    if(last.current!==key){last.current=key;onChange(currentPair);}
  },[onChange,currentPair]);
  const plan=materialPlan(input.messages,!!edit.without);
  const criteria={quantity:copy.match,hold:copy.pause,claim:copy.claim};
  async function choose(file:File) {
    read.current?.abort();
    const control=new AbortController();
    read.current=control;busy(true);setError(false);
    try {
      const raw=await readLocal(file,control.signal);
      if(control.signal.aborted)return;
      const opened=readInputSource(raw,c);
      load(opened);
      set(old=>({turn:old.turn,position:restored?.mode==="restore" && restored.turn===old.turn?restored.position:undefined}));
    }catch{
      if(!control.signal.aborted)setError(true);
    }finally{
      if(!control.signal.aborted)busy(false);
    }
  }
  return <section className="cc-stack" data-ci-inputs="">
    <h3>{u.title}</h3>
    <strong data-ci-source={input.source}>{u.source[input.source]}</strong>
    {!c.demo && <>
      <label data-triage-picker="">{u.upload}
        <input type="file" data-ci-import="" accept=".json" onChange={e=>{
          const file=e.target.files?.[0];e.target.value="";
          if(file)void choose(file);
        }}/>
      </label>
      {reading&&<small role="status">…</small>}
      {error&&<p role="alert">{u.invalid}</p>}
      {source&&<button disabled={reading} type="button" className="cc-link" data-ci-clear=""
        onClick={()=>{load(undefined);setError(false);set({turn:edit.turn});}}>{u.removeFile}</button>}
      <details><summary>{u.format}</summary>
        <small>JSON · 2 MiB · studio.input.v1 · studio.triage.v1</small>
        <p>{t("仅选决定前的记录。核对来源和时间，原文件不变。需要核对另一份输入时，将同格式的消息数组放在 comparison。",
          "Use pre-decision evidence only. Check the source and time. To check another input, supply its message array in comparison. Files stay unchanged.",
          "僅選決定前的紀錄。核對來源和時間，原檔不變。需要核對另一份輸入時，將同格式的訊息陣列放在 comparison。",
          "결정 전 기록만 사용하세요. 출처와 시간을 확인하고 다른 입력은 comparison 메시지 배열에 넣으세요. 원본은 유지됩니다.",
          "判断前の記録だけを選択し、出典と日時を確認してください。別の入力は comparison にメッセージ配列を指定します。元のファイルは変更されません。")}</p>
        <pre>{inputExample}</pre>
      </details>
    </>}
    <label>{u.turn}
      <select data-ci-turn="" value={edit.turn} onChange={e=>set({turn:Number(e.target.value)})}>
        {lines.map(line=><option key={line.turn} value={line.turn}>{u.turn} {line.turn} · {line.text.slice(0,48)}</option>)}
      </select>
    </label>
    {current && <p dir="auto">{current.text}</p>}
    <label>{copy.control}
      <select data-ci-mode="" value={mode} onChange={e=>set({turn:edit.turn,mode:e.target.value as Mode,without:edit.without})}>
        {modes.map(m=><option key={m} value={m}>{u.modes[m]}</option>)}
      </select>
    </label>
    {(mode==="restore"||mode==="position") ? positions.length>0 &&
      <label>{u.labels[mode]}
        <select data-ci-position="" value={pair?.pick.position??""}
          onChange={e=>set({...edit,position:Number(e.target.value)})}>
          {!pair&&<option value="" disabled>—</option>}
          {positions.map(i=><option key={i} value={i}>{i+1}</option>)}
        </select>
      </label>:<>
      <label>{u.labels[mode]}
        <input data-ci-quantity={mode==="quantity"?"":undefined} data-ci-paraphrase={mode==="paraphrase"?"":undefined}
          data-ci-old={mode==="noise"?"":undefined} data-ci-remove={mode==="remove"?"":undefined}
          value={replacement} autoComplete="off" onChange={e=>set({...edit,replacement:e.target.value,approved:false})} />
      </label>
      {mode==="paraphrase"&&<label><input data-ci-approved="" type="checkbox" checked={!!edit.approved}
        onChange={e=>set({...edit,approved:e.target.checked})} />{u.approved}</label>}
    </>}
    {input.messages.map((m,i)=>m.snapshot&&<small key={i}>
      {u.roles[m.role]} · {m.snapshot.version} · {m.snapshot.captured} · {m.snapshot.sides==="both"?"A + B":m.snapshot.sides==="neither"?"—":m.snapshot.sides}
    </small>)}
    {plan.omitted.length>0&&<div className="cc-notice" data-tone="warning">
      <p>{u.missing} · {[...plan.criteria].map(k=>criteria[k]).join(" / ")}</p>
      <label><input type="checkbox" data-ci-omit="" checked={!!edit.without}
        onChange={e=>set({...edit,without:e.target.checked,position:undefined})} />{u.shared}</label>
    </div>}
    {problem&&<p role="status" data-ci-problem={problem}>{u.problems[problem]}</p>}
    {pair&&<>
      <div role="status" className="cc-notice" data-tone={pair.blocked?"warning":"neutral"}>
        {leftRestored&&<p>{copy.original} · {u.restored}</p>}
        <strong>{u.modes[mode]} · {u.turn} {pair.pick.turn} · #{pair.pick.position+1}</strong>
        {pair.artificial&&<p>{u.artificial}</p>}
        {changes.length>0?<p>{u.diff} {changes.join(", ")}</p>:!pair.controlled&&<p>{u.separate}</p>}
        {(!pair.original.length||!pair.variant.length)&&<p>{u.blank}</p>}
        {mode==="quantity"&&<p>{copy.match} · {pair.expected[0].quantity} → {pair.expected[1].quantity}</p>}
      </div>
      <details data-ci-traces="">
        <summary>{leftRestored?u.restored:copy.original} ({pair.original.length}) → {copy.control} ({pair.variant.length})</summary>
        <div className="cc-stack">
          <div data-ci-left=""><h4>{leftRestored?u.restored:copy.original}</h4><Messages rows={pair.original} locale={locale}/></div>
          <div data-ci-right=""><h4>{copy.control}</h4><Messages rows={pair.variant} locale={locale}/></div>
          {!!changes.length&&input.comparison&&<div><h4>{u.diff}</h4><Messages rows={input.comparison} locale={locale}/></div>}
        </div>
      </details>
    </>}
  </section>;
}
