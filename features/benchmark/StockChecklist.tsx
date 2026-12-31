"use client";

import {useRef,useState} from "react";
import {useInterfaceText} from "@/components/layout/LocaleProvider";
import type {StockReport} from "./inventory";
import {makeStockRecipe,readStockRecipe,stockConstraintsMatch,type StockRecipe} from "./stock-recovery";
import {RecipeSummary} from "./StockRecipePreview";
import pane from "./DeviceInsight.module.css";
import css from "./InventorySetup.module.css";

type Props={
  report:StockReport;slots:number[];critical:number[];valid:boolean;budgetMs:number;
  restore:(v:StockRecipe)=>void;initialPlan?:StockRecipe;onDraft:(pending:boolean)=>void;
};

export function StockChecklist({report,slots,critical,valid,budgetMs,restore,initialPlan,onDraft}:Props){
  const t=useInterfaceText();
  const id=useRef(0);
  const picker=useRef<HTMLInputElement>(null);
  const [draft,set]=useState<StockRecipe|undefined>(initialPlan);
  const compatible=draft&&stockConstraintsMatch(report,draft);
  const [state,show]=useState<"idle"|"loading"|"invalid"|"failed">("idle");
  const alerts={
    invalid:t("清单损坏或题组版本不同。","Invalid checklist or task version.","清單損毀或題組版本不符。","목록 형식 또는 문항 버전이 다릅니다.","リストの形式または問題の版が異なります。"),
    failed:t("无法保存，请检查下载权限。","Check download permissions.","無法儲存，請檢查下載權限。","다운로드 권한을 확인하세요.","ダウンロード権限を確認してください。"),
    mismatch:t("顺序、请求方式或单次时限不符。请选择对应的初测报告。","Order, mode or timeout differs. Open the matching initial report.","順序、方式或單次時限不符。請選對應的初測報告。","순서, 방식 또는 제한 시간이 다릅니다. 맞는 초기 보고서를 여세요.","順序、方式または制限時間が異なります。対応する初回結果を選んでください。"),
  };
  function save(){
    try{
      const content=JSON.stringify(makeStockRecipe(report,slots,critical,budgetMs));
      const url=URL.createObjectURL(new Blob([content],{type:"application/json"}));
      try{
        const a=document.createElement("a");
        a.href=url;a.download="inventory-checklist.json";a.click();show("idle");
      }finally{setTimeout(()=>URL.revokeObjectURL(url),1500);}
    }catch{show("failed");}
  }
  async function read(file:File){
    const active=++id.current;
    onDraft(true);
    set(undefined);show("loading");
    try{
      const plan=await readStockRecipe(file);
      if(active!==id.current||!picker.current)return;
      set(plan);show("idle");
    }catch{if(active===id.current&&picker.current){show("invalid");onDraft(false);}}
  }
  return <details className={pane.row} data-checklist="" open={initialPlan?true:undefined}>
    <summary>{t("下次换模沿用清单","Reuse a checklist","下次換模沿用清單","다음 모델에 목록 재사용","次のモデルでリストを再利用")}</summary>
    <p>{t("仅保存题号、关键题和执行条件。无模型、文件指纹或答案。","Only task numbers, required tasks and settings. No models, file fingerprints or answers.","只儲存題號、關鍵題和執行條件，不含模型、檔案指紋或答案。","문항 번호, 필수 문항과 설정만 저장합니다. 모델, 파일 지문과 답변은 제외됩니다.","問題番号、必須問題、条件だけを保存します。モデル、ファイル識別子、回答は含みません。")}</p>
    <p>{t("已选","Selected","已選","선택","選択")} · {slots.join(", ")||"—"}　{t("关键题","Required","關鍵題","필수","必須")} · {critical.join(", ")||"—"}</p>
    <div className={pane.flex}>
      <button type="button" data-checklist-save="" className="analysis-action" onClick={save}
        disabled={!valid||!slots.length||state==="loading"||!!draft}>{t("保存清单","Save checklist","儲存清單","목록 저장","リストを保存")}</button>
      <label className={"analysis-action "+css.file}>{t("打开清单","Open checklist","開啟清單","목록 열기","リストを開く")}
        <input ref={picker} className="sr-only" type="file" accept=".json" data-checklist-file="" onChange={e=>{
          const f=e.target.files?.[0];e.target.value="";if(f)void read(f);
        }}/></label>
    </div>
    {state==="loading"?<p role="status">{t("读取中…","Reading…","讀取中…","읽는 중…","読込中…")}</p>:state!=="idle"&&<p role="alert">{alerts[state]}</p>}
    {draft&&<div data-checklist-preview="">
      <RecipeSummary plan={draft} current={{report,slots,critical,budgetMs}}/>
      {compatible?<p>{t("将替换所选题目和时限。请重新核对模型。","This replaces your selection and budget. Check the models again.","將替換所選題目及時限。請重新核對模型。","선택 문항과 시간이 변경됩니다. 모델을 다시 확인하세요.","選択と時間設定を置き換えます。モデルを再確認してください。")}</p>
        :<p role="alert">{alerts.mismatch}</p>}
      <div className={pane.flex}>
        {compatible&&<button className="analysis-action" type="button" data-checklist-apply="" onClick={()=>restore(draft)}>
          {t("应用清单","Apply checklist","套用清單","목록 적용","リストを適用")}</button>}
        <button className="analysis-action" type="button" data-checklist-discard="" onClick={()=>{
          set(undefined);onDraft(false);picker.current?.focus();
        }}>{t("保留当前选择","Keep current selection","保留目前選擇","현재 선택 유지","現在の選択を保持")}</button>
      </div>
    </div>}
  </details>;
}
