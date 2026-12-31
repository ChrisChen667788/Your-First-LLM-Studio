"use client";

import { useRef, useState } from "react";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { TaskInputError } from "./task-input";
import { extractionCopy } from "./extraction-copy";
import { backupCopy } from "./draft-backup-copy";
import { hasContent, loadDraftBackup, previewDraft, serializeDraft, type DraftFile, type DraftState } from "./draft-backup";
import { useFocusAfterAction } from "./useFocusAfterAction";

type Props={
  current:DraftState;
  dirty:boolean;
  restore:(next:DraftState)=>void;
};

export function DraftBackup({current,dirty,restore}:Props) {
  const t=useInterfaceText(), {locale}=useLocale();
  const c=backupCopy(t), labels=extractionCopy(t);
  const panel=useRef<HTMLDetailsElement>(null);
  const input=useRef<HTMLInputElement>(null);
  const summary=useRef<HTMLDivElement>(null);
  const picker=useRef<HTMLButtonElement>(null);
  const permission=useRef<HTMLInputElement>(null);
  const focusSummary=useFocusAfterAction(summary);
  const focusPicker=useFocusAfterAction(picker);
  const focusPermission=useFocusAfterAction(permission);
  const request=useRef(0);
  const [allow,consent]=useState(false);
  const [sent,notify]=useState(false);
  const [reading,wait]=useState(false);
  const [loaded,preview]=useState<DraftFile>();
  const [replace,approve]=useState(false);
  const [error,report]=useState("");
  const incoming=loaded?.state;
  const plan=incoming && previewDraft(current,incoming);

  function cancel() {
    ++request.current;
    wait(false); approve(false); preview(undefined);
    report(""); notify(false); consent(false);
  }
  async function inspect(file:File) {
    cancel();
    const id=request.current;
    wait(true);
    try {
      const data=await loadDraftBackup(file,locale);
      if (request.current!==id || !panel.current) return;
      preview(data); focusSummary();
    } catch(e) {
      if (request.current!==id || !panel.current) return;
      report(e instanceof TaskInputError?e.message:c.error);
      focusPicker();
    } finally {
      if (request.current===id && panel.current) wait(false);
    }
  }
  function download() {
    if (!allow || reading || loaded) return;
    consent(false); report(""); notify(false); focusPermission();
    try {
      const text=serializeDraft(current,locale);
      const url=URL.createObjectURL(new Blob([text],{type:"application/json"}));
      try {
        const link=document.createElement("a");
        link.download="extraction-draft.json";
        link.href=url;
        link.click();
        notify(true);
      } finally { setTimeout(()=>URL.revokeObjectURL(url),1000); }
    } catch(e) { report(e instanceof TaskInputError?e.message:c.error); }
  }
  return <details ref={panel} data-draft-backup="" className="min-w-0 rounded-lg border border-[var(--line)] p-2"
    onToggle={e=>{if (e.currentTarget===e.target && !e.currentTarget.open) cancel();}}>
    <summary className="cursor-pointer font-medium text-[var(--blue)]">{c.title}</summary>
    <div className="mt-2 space-y-2">
      <div className="analysis-head">
        <input ref={input} hidden type="file" accept=".json,application/json" data-backup="file" aria-label={c.choose}
          onChange={e=>{
            const file=e.target.files?.[0];
            e.target.value="";
            if (file) void inspect(file);
          }}/>
        <button ref={picker} type="button" className="analysis-action" data-backup="choose" onClick={()=>input.current?.click()}>
          <StudioIcon name="file" size={15}/>{c.choose}
        </button>
        <span className="analysis-note">JSON · UTF-8 · ≤ 1 MiB</span>
      </div>
      {error&&<p role="alert" className="analysis-badge" data-tone="bad">{error}</p>}
      {reading&&<p role="status">{c.reading}</p>}
      {loaded&&incoming&&plan&&<div className="min-w-0 space-y-2">
        <div ref={summary} tabIndex={-1} data-backup="preview" className="space-y-1 rounded-lg bg-[var(--rail)] p-2">
          <strong>{c.preview}{incoming.scenario&&<> · <bdi>{incoming.scenario}</bdi></>}</strong>
          <p>{labels.sources} {plan.sources} · {labels.required} {plan.critical}</p>
          <p>{labels.budget} · {incoming.tasks.length} × 2 = {incoming.tasks.length*2}</p>
          {incoming.draft&&<p className="analysis-badge" data-tone="warn">{incoming.at===null?c.pendingNew:c.pending+" #"+(incoming.at+1)}</p>}
          {loaded.locale!==locale&&<p data-backup="language">{loaded.locale} → {locale} · {c.language}</p>}
        </div>
        {dirty&&<>
          {plan.matches.length>0&&<ul className="space-y-1">{plan.matches.map(m=>
            <li key={m.file} data-match={m.same?"same":"conflict"}>
              {c.file} #{m.file} · {c.local} #{m.local} <span className="analysis-badge" data-tone={m.same?"good":"warn"}>{m.same?c.same:c.conflict}</span>
            </li>
          )}</ul>}
          {plan.blocked?<p className="analysis-note" data-blocked={plan.blocked}>{c.blocked[plan.blocked]}</p>:
            <p>{c.after} · {plan.total} × 2 = {plan.total*2}</p>}
          {plan.merged&&<button type="button" className="analysis-action" data-backup="merge"
            onClick={()=>{if(plan.merged) restore(plan.merged);}}><StudioIcon name="plus" size={14}/>{c.merge} · {plan.added}</button>}
          <div className="space-y-2 border-t border-[var(--line)] pt-2">
            <p className="analysis-note">{c.local} · {current.tasks.length} / 12 {current.draft&&" · "+(current.at===null?c.pendingNew:c.pending+" #"+(current.at+1))}</p>
            <label className="block"><input type="checkbox" data-backup="confirm" checked={replace} onChange={e=>approve(e.target.checked)}/> {c.allow}</label>
          </div>
        </>}
        <button type="button" className="analysis-action" data-backup="restore" disabled={dirty&&!replace}
          onClick={()=>restore(incoming)}>{dirty?c.replace:c.restore}</button>
      </div>}
      {(loaded||reading)?<button type="button" className="analysis-action" data-backup="cancel" onClick={()=>{cancel();focusPicker();}}>{labels.cancel}</button>:
        hasContent(current)&&<div className="space-y-2 border-t border-[var(--line)] pt-2">
          <p className="analysis-note">{c.privacy}</p>
          <label className="block"><input ref={permission} type="checkbox" data-backup="consent" checked={allow} onChange={e=>{consent(e.target.checked);notify(false);}}/> {c.consent}</label>
          <button type="button" className="analysis-action" data-backup="save" disabled={!allow} onClick={download}>{c.download}</button>
          {sent&&<p role="status">{c.requested}</p>}
        </div>}
    </div>
  </details>;
}
