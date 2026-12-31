"use client";

import {useRef,useState} from "react";
import {useInterfaceText} from "@/components/layout/LocaleProvider";
import {readStockHandoff,serializeStockCounts,total,type StockCounts} from "./stock-handoff";
import {useStockHandoffText} from "./useStockHandoffText";
import pane from "./DecisionReturn.module.css";
import css from "./InventorySetup.module.css";
import ui from "./StockHandoff.module.css";

type Received=Awaited<ReturnType<typeof readStockHandoff>>;
type Labels=ReturnType<typeof useStockHandoffText>;

function Counters({counts,w}:{counts:StockCounts;w:Labels}){
  const {planned,responses,stops}=counts;
  const recorded=total(responses);
  const stats=[
    [w.planned,planned],[w.recorded,recorded],[w.unrecorded,planned-recorded],[w.interrupted,total(stops)],
  ] as const;
  const details=[
    ...Object.entries(responses).map(([status,n])=>[w.statuses[status as keyof typeof responses],n] as const),
    ...Object.entries(stops).map(([phase,n])=>[w.stages[phase as keyof typeof stops],n] as const),
  ].filter(([,n])=>n>0);
  return <>
    <dl className={ui.metrics}>{stats.map(([label,n])=>
      <div key={label}><dt>{label}</dt><dd>{n}</dd></div>)}</dl>
    <dl className={ui.values}>{details.map(([label,n])=>
      <div key={label}><dt>{label}</dt><dd>{n}</dd></div>)}</dl>
  </>;
}

export function StockHandoffExport({counts,converted=false}:{counts:StockCounts;converted?:boolean}){
  const w=useStockHandoffText();
  const [status,mark]=useState<"saved"|"error">();
  function save(){
    try{
      const url=URL.createObjectURL(new Blob([serializeStockCounts(counts)],{type:"application/json"}));
      try{
        const link=document.createElement("a");
        link.download="stock-stage-counts.json";
        link.href=url;
        link.click();
        mark("saved");
      }finally{setTimeout(()=>URL.revokeObjectURL(url),1500);}
    }catch{mark("error");}
  }
  return <div className={ui.export}>
    <button className="analysis-action" type="button" data-handoff-export="" onClick={save}>{w.exportCounts}</button>
    {!converted&&<details className={ui.preview}>
      <summary>{w.breakdown}</summary>
      <p>{w.privacy}</p>
      <Counters counts={counts} w={w}/>
    </details>}
    {!converted&&counts.stops.unknown===1&&<span data-handoff-missing="">{w.missing}</span>}
    {status&&<span role={status==="error"?"alert":"status"}>{status==="error"?w.exportError:w.saved}</span>}
  </div>;
}

function ImportedCounts({record,w}:{record:Received;w:Labels}){
  const [other,confirmOther]=useState(false);
  const [recipe,confirmRecipe]=useState(false);
  const {legacy,counts}=record;
  const ready=other&&recipe;
  return <div data-handoff-imported="" className={ui.card}>
    <strong>{w.received}</strong>
    <p>{w.readOnly}</p>
    {legacy&&<p data-handoff-legacy="">{w.legacy}</p>}
    <Counters counts={counts} w={w}/>
    {counts.stops.unknown===1&&<p data-handoff-missing="">{w.missing}</p>}
    {legacy&&<StockHandoffExport counts={counts} converted/>}
    <fieldset className={ui.checks}>
      <legend>{w.operator}</legend>
      <label><input type="checkbox" data-handoff-other="" checked={other}
        onChange={e=>confirmOther(e.target.checked)}/>{w.otherOperator}</label>
      <label><input type="checkbox" data-handoff-recipe="" checked={recipe}
        onChange={e=>confirmRecipe(e.target.checked)}/>{w.sameRunbook}</label>
    </fieldset>
    <p role="status" aria-atomic="true" data-handoff-review={ready?"manual":"blocked"}>
      {ready?w.review:w.blocked}
    </p>
  </div>;
}

// This reader has no write access to the current report, recipe, budget,
// retry selection or score. Undo discards only this local read-only overlay.
export function StockHandoffImport(){
  const w=useStockHandoffText(),t=useInterfaceText();
  const picker=useRef<HTMLInputElement>(null);
  const ticket=useRef(0);
  const [current,show]=useState<{record:Received;id:number}>();
  const [state,set]=useState<"idle"|"reading"|"invalid">("idle");
  async function read(files:File[]){
    const id=++ticket.current;
    set("reading");
    try{
      if(files.length>2)throw Error("Unexpected file count");
      const record=await readStockHandoff(files[0],files[1]);
      if(id!==ticket.current||!picker.current)return;
      show({record,id});set("idle");
    }catch{if(id===ticket.current&&picker.current)set("invalid");}
  }
  function undo(){
    ticket.current++;
    show(undefined);set("idle");picker.current?.focus();
  }
  return <section className={ui.handoff+" "+pane.flow} aria-label={w.title} data-stock-handoff="">
    <div className={pane.bar}>
      <strong>{w.title}</strong>
      <div className={ui.actions}>
        <label className={css.file+" analysis-action"}>{w.open}
          <input className="sr-only" ref={picker} type="file" multiple accept=".json" data-handoff-file="" onChange={e=>{
            const files=Array.from(e.target.files??[]);e.target.value="";if(files.length)void read(files);
          }}/>
        </label>
        {(current||state!=="idle")&&<button type="button" className="analysis-action" data-handoff-undo="" onClick={undo}>
          {w.undo}
        </button>}
      </div>
    </div>
    <p>{w.privacy}</p>
    <span className={ui.hint}>{t("计数文件","Counts","計數檔案","집계 파일","件数ファイル")} ≤ 2 KiB · {t(
      "旧版单题诊断","Legacy single-task diagnostic","舊版單題診斷","기존 단일 문항 진단","旧形式の単問診断")} ≤ 32 KiB</span>
    <details className={ui.preview}>
      <summary>{t("旧诊断如何补全中断阶段？","How do I recover a missing stage?","舊診斷如何補全中斷階段？","누락된 중단 단계 복원 방법","中断段階を補うには")}</summary>
      <p>{t("同时选择旧版单题报告和同次运行的 *-failure.json（≤ 2 KiB）。文件须匹配。请只分享重新导出的计数。",
        "Select the legacy single-task report and its matching *-failure.json (≤ 2 KiB) together. Share only the exported counts.",
        "同時選擇舊版單題報告與同次執行的 *-failure.json（≤ 2 KiB）。檔案須相符。請只分享重新匯出的計數。",
        "기존 단일 문항 보고서와 같은 실행의 *-failure.json(≤ 2 KiB)을 함께 선택하세요. 내보낸 집계만 공유하세요.",
        "旧形式の単問レポートと同じ実行の *-failure.json（≤ 2 KiB）を一緒に選択してください。共有するのは書き出した件数のみです。")}</p>
    </details>
    {state==="reading"&&<span role="status">{w.reading}</span>}
    {state==="invalid"&&<p role="alert" data-handoff-invalid="">{w.invalid} {current&&t(
      "仍显示上次成功导入的记录。","The last valid import is still shown.","仍顯示上次成功匯入的紀錄。",
      "마지막으로 가져온 유효한 기록을 계속 표시합니다.","前回読み込んだ有効な記録を表示しています。")}</p>}
    {current&&<ImportedCounts key={current.id} record={current.record} w={w}/>}
  </section>;
}
