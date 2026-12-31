"use client";

import {useRef,useState} from "react";
import {useInterfaceText} from "@/components/layout/LocaleProvider";
import {readStockRecipe,type StockRecipe} from "./stock-recovery";
import type {StockReport} from "./inventory";
import {recipeDelta} from "./stock-scope";
import pane from "./DeviceInsight.module.css";
import css from "./InventorySetup.module.css";

const numbers=(slots:number[])=>slots.join(", ")||"—";
type Current={report:StockReport;slots:number[];critical:number[];budgetMs:number};
export function RecipeSummary({plan,current}:{plan:StockRecipe;current?:Current}){
  const t=useInterfaceText();
  const next=current&&recipeDelta(current.report,plan,current);
  const mode=(v:StockRecipe["mode"])=>v==="schema"?"JSON Schema":t("仅提示","Prompt only","僅提示","프롬프트만","指示のみ");
  const duration=(n:number)=>Number.isFinite(n)&&n>=1000&&n<=1800000?n/1000+" s":"—";
  const values=[
    [t("顺序","Order","順序","순서","順序"),current?.report.order,plan.order],
    [t("请求方式","Mode","請求方式","요청 방식","リクエスト形式"),current&&mode(current.report.mode),mode(plan.mode)],
    [t("单题时限","Per task","單題時限","문항 제한 시간","問題ごとの制限"),current&&current.report.timeoutMs/1000+" s",plan.timeoutMs/1000+" s"],
    [t("总时限","Budget","總時限","총 제한 시간","合計制限"),current&&duration(current.budgetMs),duration(plan.budgetMs)],
    [t("题号","Tasks","題號","문항","問題"),current&&numbers(current.slots),numbers(plan.slots)],
    [t("关键题","Required","關鍵題","필수","必須"),current&&numbers(current.critical),numbers(plan.critical)],
  ];
  return <div data-recipe-summary="">
    {next&&<p data-recipe-delta="">
      {t("新增","Added","新增","추가","追加")} {numbers(next.added)} · {t("移除","Removed","移除","제외","除外")} {numbers(next.removed)}
      {!!next.requiredRemoved.length&&<> · {t("取消必答","No longer required","取消必答","필수 해제","必須から除外")} {numbers(next.requiredRemoved)}</>}
      {!!next.requiredAdded.length&&<> · {t("新增必答","Newly required","新增必答","필수 추가","必須に追加")} {numbers(next.requiredAdded)}</>}
    </p>}
    <dl className={pane.box}>
      {values.map(([label,prior,value])=><div key={label}>
        <dt>{label}</dt><dd dir="auto">{prior&&prior!==value&&<>{prior} → </>}{value}</dd>
      </div>)}
    </dl>
    <CriticalOmissions critical={plan.critical} slots={plan.slots}/>
  </div>;
}

export function CriticalOmissions({critical,slots,include}:{critical:number[];slots:number[];include?:()=>void}){
  const t=useInterfaceText();
  const missing=critical.filter(slot=>!slots.includes(slot));
  if(!missing.length)return null;
  return <div className={pane.flex}>
    <strong data-scope-required="">{t("未选的关键题","Required tasks left out","未選的關鍵題","선택하지 않은 필수 문항","未選択の必須問題")} · {numbers(missing)}</strong>
    {include&&<button className="analysis-action" type="button" data-scope-include="" onClick={include}>
      {t("补选关键题","Include required tasks","補選關鍵題","필수 문항 추가","必須問題を追加")}</button>}
  </div>;
}

export function StockRecipePreview({onDraft}:{onDraft?:(v?:StockRecipe)=>void}){
  const t=useInterfaceText(),ticket=useRef(0),picker=useRef<HTMLInputElement>(null);
  const [draft,set]=useState<StockRecipe>();
  const [state,mark]=useState<"idle"|"reading"|"error">("idle");
  function clear(){
    ticket.current++;
    onDraft?.(undefined);set(undefined);mark("idle");
  }
  async function read(file:File){
    clear();
    const current=ticket.current;
    mark("reading");
    try{
      const plan=await readStockRecipe(file);
      if(current!==ticket.current||!picker.current)return;
      set(plan);onDraft?.(plan);mark("idle");
    }catch{if(current===ticket.current&&picker.current)mark("error");}
  }
  return <details className={pane.row} data-recipe-standalone="">
    <summary>{t("仅查看旧错清单","Inspect a checklist without answers","只檢視舊錯清單","답변 없이 목록 확인","回答なしでリストを確認")}</summary>
    <p>{t("可先核对库存六题的执行条件。打开初测报告后再选择是否应用。","Review the six inventory tasks and settings. Open an initial report before applying.",
      "可先核對庫存六題的執行條件。開啟初測報告後再選擇是否套用。","재고 문항 6개의 설정을 확인한 뒤 초기 보고서를 열어 적용하세요.",
      "在庫 6 問の設定を確認できます。適用するには初回レポートを開きます。")}</p>
    <div className={pane.flex}>
      <label className={"analysis-action "+css.file}>{t("打开清单","Open checklist","開啟清單","목록 열기","リストを開く")}
        <input type="file" className="sr-only" ref={picker} accept=".json" data-recipe-inspect="" onChange={e=>{
          const file=e.target.files?.[0];e.target.value="";if(file)void read(file);
        }}/>
      </label>
      {(draft||state!=="idle")&&<button type="button" className="analysis-action" data-recipe-cancel="" onClick={()=>{clear();picker.current?.focus();}}>
        {t("清除预览","Clear preview","清除預覽","미리보기 지우기","プレビューを消去")}</button>}
    </div>
    {state==="reading"&&<p role="status">{t("读取中…","Reading…","讀取中…","읽는 중…","読込中…")}</p>}
    {state==="error"&&<p role="alert">{t("请选择原始清单，最多 2 KiB。","Select an unmodified checklist up to 2 KiB.","請選擇原始清單，最多 2 KiB。","2 KiB 이하의 원본 목록을 선택하세요.","2 KiB 以下の元リストを選択してください。")}</p>}
    {draft&&<RecipeSummary plan={draft}/>}
  </details>;
}
