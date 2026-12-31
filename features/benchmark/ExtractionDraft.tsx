"use client";

import {useLayoutEffect, useRef, useState} from "react";
import {useInterfaceText, useLocale} from "@/components/layout/LocaleProvider";
import {StudioIcon} from "@/components/layout/StudioIcon";
import {checkTaskPrivacy, TaskInputError} from "./task-input";
import type {UpgradePack} from "./upgrade-planner";
import {extractionCopy} from "./extraction-copy";
import {PortableSheet} from "./PortableSheet";
import {PortableReview} from "./PortableReview";
import type {PortablePlan} from "./portable-types";
import {useFocusAfterAction} from "./useFocusAfterAction";
import {DraftBackup} from "./DraftBackup";
import {backupCopy} from "./draft-backup-copy";
import type {DraftState} from "./draft-backup";
import {
  blankColumn, extractionPack, fieldLimit, inspectExtraction, newTask, questionKey, taskLimit,
  tryExtraction, type Column, type TaskDraft,
} from "./extraction-draft";

const control="block w-full min-w-0 max-w-full rounded-lg border border-[var(--control)] bg-[var(--paper)] p-2 text-sm";
type Props={
  busy:boolean;
  editing:(active:boolean)=>void;
  apply:(pack:UpgradePack)=>Promise<boolean>;
};

export function ExtractionDraft({busy,editing,apply}:Props){
  const t=useInterfaceText(), {locale}=useLocale(), c=extractionCopy(t);
  const root=useRef<HTMLDetailsElement>(null);
  const [open,setOpen]=useState(false);
  const [plan,review]=useState<PortablePlan>();
  const sheet=useRef<HTMLDivElement>(null);
  const backToSheet=useFocusAfterAction(sheet);
  const [scenario,name]=useState("");
  const [tasks,save]=useState<TaskDraft[]>([]);
  const [draft,write]=useState<TaskDraft|null>(null);
  const [at,edit]=useState<number|null>(null);
  const [undo,remember]=useState<{item:TaskDraft;index:number}>();
  const [beforeLoad,snapshot]=useState<{state:DraftState;undo:typeof undo}>();
  const [revision,advance]=useState(0);
  const [practice,answer]=useState("");
  const [tested,score]=useState(false);
  const [error,alert]=useState<{message:string;control?:string}>();
  const [confirm,ask]=useState(false);
  const [waiting,wait]=useState(false);
  const item=draft??newTask();
  const checked=inspectExtraction(item,locale);
  const result=tested&&checked.ok?tryExtraction(practice,checked.rule):null;
  const dirty=!!(scenario || draft || tasks.length || undo);
  const current={scenario,tasks,draft,at};
  useLayoutEffect(()=>{editing(dirty||!!plan);},[dirty,plan,editing]);

  function focus(id:string){
    requestAnimationFrame(()=>root.current?.querySelector<HTMLElement>('[data-extract="'+id+'"]')?.focus());
  }
  function fail(message:string,control?:string){
    alert({message,control});
    if(control) focus(control);
  }
  // Any edit cancels outstanding file reads, preview and one-time consent.
  // Keep only one in-memory undo point, never the last practice response.
  function invalidate(){
    advance(v=>v+1); snapshot(undefined);
  }
  function change(next:TaskDraft|null){
    invalidate();
    write(next); score(false); answer(""); alert(undefined); ask(false);
  }
  function load(next:DraftState,revert=false){
    change(next.draft); edit(next.at); save(next.tasks); name(next.scenario);
    remember(revert?beforeLoad?.undo:undefined);
    if(!revert) snapshot({state:current,undo});
    focus(next.draft?"prompt":"scenario");
  }
  function updateField(index:number,next:Column){
    change({...item,fields:item.fields.map((f,i)=>i===index?next:f)});
  }
  function add(){
    if(!scenario.trim())return fail(c.issues.scenario,"scenario");
    try {checkTaskPrivacy(scenario,t);}catch{return fail(c.issues.privacy,"scenario");}
    if(!checked.ok){
      const n=checked.control.split("-")[1];
      return fail((n?c.field+" "+(Number(n)+1)+" · ":"")+c.issues[checked.issue],checked.control);
    }
    const duplicate=tasks.findIndex((r,i)=>at!==i&&questionKey(r.prompt)===questionKey(item.prompt));
    if(duplicate!==-1)return fail(c.issues.repeated+" #"+(duplicate+1),"prompt");
    if(at===null && tasks.length>=taskLimit)return fail(c.issues.size);
    const next=at===null?[...tasks,item]:tasks.map((r,i)=>i===at?item:r);
    save(next); edit(null); change(null); remember(undefined);
    focus("edit-"+(at??next.length-1));
  }
  function clear(){
    save([]);edit(null);name("");remember(undefined);change(null);
  }
  async function accept(){
    if(draft||waiting||busy||!tasks.length||confirm)return;
    if(!scenario.trim())return fail(c.issues.scenario,"scenario");
    alert(undefined);
    let pack:UpgradePack;
    try{pack=extractionPack(scenario,tasks,locale);}
    catch(e){return fail(e instanceof TaskInputError?e.message:c.issues.retry,"scenario");}
    wait(true);
    try{
      if(!await apply(pack))return fail(c.issues.retry,"apply");
      clear();
      if(root.current)root.current.open=false;
      document.getElementById("upgrade-tasks")?.focus();
    }catch{fail(c.issues.retry,"apply");}
    finally{wait(false);}
  }
  const invalid=(key:string)=>error?.control===key||undefined;
  return <details ref={root} className="analysis-pane min-w-0 [overflow-wrap:anywhere]" data-extraction=""
    onToggle={event=>{
      if(event.target!==event.currentTarget)return;
      setOpen(event.currentTarget.open);
      // A collapsed editor retains the work and undo point, never consent or an outstanding read.
      if(!event.currentTarget.open)advance(v=>v+1);
    }}>
    <summary className="cursor-pointer"><span className="analysis-title"><StudioIcon name="file" size={16}/>{c.title}</span></summary>
    {plan&&<PortableReview plan={plan} current={current} open={open}
      leave={next=>{
        review(undefined);
        if(next) load(next);
        else backToSheet();
      }}/>}
    {!plan&&(open||dirty)&&<fieldset disabled={busy||waiting} className="mt-3 min-w-0 space-y-3">
      <p className="analysis-note">{c.note}</p>
      <DraftBackup key={revision+"-"+locale} current={current} dirty={dirty} restore={next=>load(next)}/>
      {open&&<div tabIndex={-1} ref={sheet} data-portable-entry="">
        <PortableSheet current={current} revision={revision} begin={frozen=>{
          ask(false);alert(undefined);review(frozen);
        }}/>
      </div>}
      {beforeLoad&&<div className="analysis-head">
        <span role="status">{backupCopy(t).loaded}</span>
        <button className="analysis-action" type="button" data-extract="revert" onClick={()=>load(beforeLoad.state,true)}>
          <StudioIcon name="undo" size={15}/>{backupCopy(t).undo}
        </button>
      </div>}
      <label className="block">{c.scenario}
        <input className={control} data-extract="scenario" autoComplete="off" dir="auto" value={scenario} maxLength={80} aria-invalid={invalid("scenario")}
          onChange={e=>{invalidate();name(e.target.value);alert(undefined);ask(false);}}/>
      </label>
      {tasks.length>0&&<div className="space-y-2">
        <div role="status" className="analysis-head">
          <strong data-extraction-budget="">{c.budget} · {tasks.length} × 2 = {tasks.length*2}</strong>
          <span>{c.sources} {new Set(tasks.map(r=>r.source.trim().normalize("NFC"))).size} · {c.required} {tasks.filter(r=>r.critical).length}</span>
        </div>
        {tasks.map((r,i)=><div className="analysis-head rounded-lg bg-[var(--rail)] p-2" key={i} data-extraction-row={i}>
          <span>#{i+1} · <bdi>{r.source}</bdi> · <bdi>{r.prompt.trim().slice(0,60)}</bdi>{r.prompt.trim().length>60?"…":""} {r.critical&&c.required}</span>
          <div className="flex flex-wrap gap-2">
            <button className="analysis-action" type="button" data-extract={"edit-"+i} aria-label={c.edit+" #"+(i+1)} disabled={!!draft}
              onClick={()=>{edit(i);change(r);focus("prompt");}}>{c.edit}</button>
            <button className="analysis-action" type="button" data-extract={"remove-"+i} aria-label={c.remove+" #"+(i+1)} disabled={!!draft}
              onClick={()=>{invalidate();remember({item:r,index:i});save(tasks.filter((_,k)=>k!==i));ask(false);alert(undefined);focus("undo");}}>{c.remove}</button>
          </div>
        </div>)}
      </div>}
      {undo&&<button className="analysis-action" type="button" data-extract="undo" disabled={!!draft} onClick={()=>{
        const restored=tasks.slice();restored.splice(undo.index,0,undo.item);
        invalidate();save(restored);remember(undefined);ask(false);focus("edit-"+undo.index);
      }}>{c.undo} #{undo.index+1}</button>}
      {error&&<p role="alert" className="analysis-badge" data-tone="bad">{error.message}</p>}
      {(tasks.length<taskLimit||at!==null)&&<div className="space-y-3 rounded-xl border border-[var(--line)] p-3">
        <div className="analysis-head"><strong>{at===null?c.add:c.edit} #{(at??tasks.length)+1} / {taskLimit}</strong>
          <label><input data-extract="critical" type="checkbox" checked={item.critical} onChange={e=>change({...item,critical:e.target.checked})}/> {c.required}</label>
        </div>
        <label className="block">{c.prompt}
          <textarea rows={3} className={control} maxLength={6000} data-extract="prompt" dir="auto" spellCheck={false} value={item.prompt}
            aria-invalid={invalid("prompt")} onChange={e=>change({...item,prompt:e.target.value})}/>
        </label>
        <label className="block">{c.source}
          <input className={control} autoComplete="off" maxLength={80} data-extract="source" dir="auto" value={item.source}
            aria-invalid={invalid("source")} onChange={e=>change({...item,source:e.target.value})}/>
        </label>
        {item.fields.map((field,i)=><fieldset key={i} className="min-w-0 rounded-lg bg-[var(--rail)] p-2">
          <legend>{c.field} {i+1}</legend>
          <div className="grid min-w-0 items-end gap-2 sm:grid-cols-3">
            <label className="min-w-0">{c.key}
              <input autoComplete="off" className={control} dir="auto" data-extract={"key-"+i} maxLength={64} value={field.key}
                aria-invalid={invalid("key-"+i)} onChange={e=>updateField(i,{...field,key:e.target.value})}/>
            </label>
            <label className="min-w-0">{c.type}
              <select className={control} data-extract={"type-"+i} value={field.type} onChange={e=>{
                const type=e.target.value as Column["type"];
                updateField(i,{...field,type,value:type==="boolean"?"":field.value});
              }}>
                {(["string","number","boolean"] as const).map(k=><option value={k} key={k}>{c.types[k]}</option>)}
              </select>
            </label>
            <label className="min-w-0">{c.value}
              {field.type==="boolean"?
                <select className={control} data-extract={"value-"+i} value={field.value} aria-invalid={invalid("value-"+i)}
                  onChange={e=>updateField(i,{...field,value:e.target.value})}>
                  <option value="">—</option><option>true</option><option>false</option>
                </select>:
                <input className={control} autoComplete="off" data-extract={"value-"+i} maxLength={256} dir="auto"
                  value={field.value} aria-invalid={invalid("value-"+i)} onChange={e=>updateField(i,{...field,value:e.target.value})}/>}
            </label>
          </div>
          {item.fields.length>1&&<button className="analysis-action mt-2" type="button" data-extract={"drop-"+i}
            onClick={()=>{change({...item,fields:item.fields.filter((_,n)=>n!==i)});focus("key-"+Math.max(0,i-1));}}>
            {c.remove+" "+c.field+" "+(i+1)}
          </button>}
        </fieldset>)}
        <div className="analysis-head">
          <button type="button" className="analysis-action" data-extract="append" disabled={item.fields.length>=fieldLimit}
            onClick={()=>{change({...item,fields:[...item.fields,blankColumn()]});focus("key-"+item.fields.length);}}>
            {c.addField} · {item.fields.length}/{fieldLimit}
          </button>
          <label><input type="checkbox" data-extract="exact" checked={item.exact} onChange={e=>change({...item,exact:e.target.checked})}/> {c.exact}</label>
        </div>
        {checked.ok&&<details className="space-y-2" data-extraction-preview="">
          <summary className="cursor-pointer text-[var(--blue)]">{c.preview}</summary>
          <p className="whitespace-pre-wrap" dir="auto">{checked.prompt}</p>
          <label className="block">{c.trial}
            <textarea rows={2} maxLength={12000} data-extract="trial" spellCheck={false} className={control} dir="auto" value={practice}
              onChange={e=>{answer(e.target.value);score(false);}}/>
          </label>
          <div className="flex flex-wrap gap-2">
            <button className="analysis-action" type="button" data-extract="answer" onClick={()=>{answer(checked.answer);score(false);focus("trial");}}>{c.useAnswer}</button>
            <button className="analysis-action" type="button" data-extract="check" disabled={!practice.trim()} onClick={()=>score(true)}>{c.check}</button>
          </div>
          <div role="status" data-extraction-grade={result?.reason}>
            {result&&<>{c.results[result.reason==="amount"?"value":result.reason]} {result.key&&<bdi>{result.key}</bdi>}</>}
          </div>
        </details>}
        <div className="flex flex-wrap gap-2">
          <button className="analysis-action" type="button" data-extract="save" onClick={add}>{at===null?c.add:c.update}</button>
          {draft&&<button className="analysis-action" type="button" data-extract="cancel" onClick={()=>{
            change(null);edit(null);focus(at===null?"prompt":"edit-"+at);
          }}>{c.cancel}</button>}
        </div>
      </div>}
      {dirty&&<div className="analysis-head">
        <button className="analysis-action" data-extract="discard" type="button" onClick={()=>{ask(true);focus("clear");}}>{c.discard}</button>
        {confirm?<div className="flex flex-wrap gap-2">
          <button className="analysis-action" data-extract="clear" type="button" onClick={()=>{clear();focus("scenario");}}>{c.confirm}</button>
          <button className="analysis-action" data-extract="keep" type="button" onClick={()=>{ask(false);focus("discard");}}>{c.cancel}</button>
        </div>:tasks.length>0&&<button className="analysis-action" type="button" disabled={!!draft} data-extract="apply" onClick={accept}>{c.apply}</button>}
      </div>}
    </fieldset>}
  </details>;
}
