"use client";

import {useRef,useState} from "react";
import {useInterfaceText} from "@/components/layout/LocaleProvider";
import {readRecoverySource} from "./stock-recovery";
import {readStockIdentity,type StockIdentity} from "./stock-identity";
import {compareStockReports,type Origin,type StockOriginal} from "./stock-comparison";
import {StockObservationDelta} from "./StockObservationDelta";
import {StockIdentityResult} from "./StockIdentityResult";
import {StockScopeNotice} from "./StockScopeNotice";
import pane from "./DeviceInsight.module.css";
import css from "./InventorySetup.module.css";

type Slot="report"|"left"|"right";
type Files={report?:StockOriginal;left?:StockIdentity;right?:StockIdentity};
type Stage="reading"|"invalid"|"ready";

export function StockComparison(original:StockOriginal){
  const t=useInterfaceText();
  const [files,set]=useState<Files>({});
  const [stages,mark]=useState<Partial<Record<Slot,Stage>>>({});
  const [origin,select]=useState<Origin|"">("");
  const [result,show]=useState<ReturnType<typeof compareStockReports>>();
  const ticket=useRef({report:0,left:0,right:0});
  const first=useRef<HTMLInputElement>(null);
  const {report,left,right}=files;
  const names={
    report:t("另一份初测报告","Other initial report","另一份初測報告","다른 초기 보고서","別の初回レポート"),
    left:t("当前报告的配置","Current report settings","目前報告的設定","현재 보고서 설정","現在のレポートの設定"),
    right:t("另一份报告的配置","Other report settings","另一份報告的設定","다른 보고서 설정","別のレポートの設定"),
  };
  const sources={
    same:t("本机 · 同一人","Same device and operator","本機 · 同一人","같은 기기와 사용자","同じ端末・同じ実行者"),
    other:t("其他设备 · 同一人","Other device, same operator","其他裝置 · 同一人","다른 기기, 같은 사용자","別の端末・同じ実行者"),
    independent:t("其他设备 · 另一位操作者","Other device and operator","其他裝置 · 另一位操作者","다른 기기와 사용자","別の端末・別の実行者"),
    unknown:t("未核实","Unverified","未核實","미확인","未確認"),
  };
  const labels={
    reading:t("读取中","Reading","讀取中","읽는 중","読み込み中"),
    invalid:t("文件不符，请检查类型和大小。","Check the file type and size.","請檢查類型與大小。","파일 유형과 크기를 확인하세요.","ファイルの種類とサイズを確認してください。"),
    ready:t("已读取","Read","已讀取","읽음","読込済み"),
  };
  async function read(key:Slot,file:File){
    const id=++ticket.current[key];
    show(undefined);
    if(key==="report"){
      ticket.current.right++;
      select("");
      set(v=>({left:v.left}));
      mark(v=>({left:v.left,report:"reading"}));
    }else{
      set(v=>({...v,[key]:undefined}));
      mark(v=>({...v,[key]:"reading"}));
    }
    try{
      const read=key==="report"?await readRecoverySource(file):await readStockIdentity(file);
      if(ticket.current[key]!==id)return;
      set(v=>({...v,[key]:read}));
      mark(v=>({...v,[key]:"ready"}));
    }catch{
      if(ticket.current[key]===id)mark(v=>({...v,[key]:"invalid"}));
    }
  }
  function clear(){
    ticket.current.report++;ticket.current.left++;ticket.current.right++;
    set({});mark({});select("");show(undefined);first.current?.focus();
  }
  return <details className={css.cross} data-stock-cross="">
    <summary>{t("核对另一轮的模型与环境","Compare another run’s settings","核對另一輪的模型與環境","다른 실행의 모델과 환경 비교","別の実行のモデルと環境を照合")}</summary>
    <p>{t("选择另一份独立初测和两份配置附档。请使用原文件。操作者来源由你标注，不计入真实复访。",
      "Open a separate original report and both settings files. Use the original bytes. You label the source. This does not count as a return visit.",
      "選取另一份獨立初測及兩份設定附檔。請使用原始檔案。操作者來源由你標示，不列入真實回訪。",
      "별도의 초기 보고서와 두 설정 원본 파일을 선택하세요. 직접 지정한 출처는 재방문 통계에 포함되지 않습니다.",
      "独立した初回レポートと両方の設定ファイルを元のまま選択してください。実行元は自己申告で、再訪には数えません。")}</p>
    <div className={css.attachments}>{(["report","left","right"] as const).map(key=>{
      const state=stages[key];
      const disabled=key==="right"&&!report;
      return <div key={key}>
        <label className={"analysis-action "+css.file} data-disabled={disabled}>
          {names[key]}
          <input type="file" className="sr-only" data-cross-file={key} ref={key==="report"?first:undefined}
            disabled={disabled} accept=".json" onChange={e=>{
              const file=e.target.files?.[0];e.target.value="";
              if(file)void read(key,file);
            }}/>
        </label>
        {state&&<p role={state==="invalid"?"alert":undefined}>{labels[state]}</p>}
      </div>;
    })}</div>
    <label>{t("另一份报告的来源","Source of other report","另一份報告的來源","다른 보고서 출처","別のレポートの出所")}
      <select data-cross-origin="" disabled={!report} value={origin} onChange={e=>{select(e.target.value as Origin|"");show(undefined);}}>
        <option value="">{t("请选择","Choose","請選擇","선택","選択")}</option>
        {(Object.keys(sources) as Origin[]).map(k=><option key={k} value={k}>{sources[k]}</option>)}
      </select>
    </label>
    <div className={pane.flex}>
      <button type="button" className="analysis-action" data-cross-check="" disabled={!report||!left||!right||!origin}
        onClick={()=>{if(report&&left&&right&&origin)show(compareStockReports(original,report,left,right,origin));}}>
        {t("核对两轮配置","Compare settings","核對兩輪設定","설정 비교","設定を照合")}
      </button>
      <button type="button" className="analysis-action" data-cross-clear="" disabled={!Object.keys(stages).length} onClick={clear}>
        {t("清除对照","Clear comparison","清除對照","비교 지우기","比較をクリア")}
      </button>
    </div>
    {result?.issue&&<p role="alert" data-cross-error={result.issue}>{result.issue==="duplicate"?
      t("同一份报告，请另选一轮。","Same report. Choose another run.","同一份報告，請另選一輪。","같은 보고서입니다. 다른 실행을 선택하세요.","同じレポートです。別の実行を選んでください。"):
      t("配置未能关联，请核对两份原报告及附档。","Check each original file and its settings. The pair could not be verified.","請核對兩份原始報告與設定附檔。","보고서와 설정 파일이 일치하는지 확인하세요.","レポートと設定の対応を確認してください。")}</p>}
    {result&&!result.issue&&<>
      <p data-cross-source={result.origin}>{sources[result.origin]}</p>
      {result.budget&&<p>{t("总预算变化","Run budget changed","總預算變更","시간 예산 변경","合計制限が変更されました")}</p>}
      {(result.input||result.timeout||result.order)&&<p>{t("测试条件变动，需整组重跑。","Run all tasks again. Test conditions changed.","測試條件變動，需全部重跑。","조건이 바뀌어 전체를 다시 실행해야 합니다.","テスト条件が変わったため全問を再実行してください。")}{" "}
        {[result.input&&t("请求格式","Request format","請求格式","요청 형식","要求形式"),result.timeout&&t("时限","Timeout","時限","시간 제한","時間制限"),result.order&&t("顺序","Order","順序","순서","順序")].filter(Boolean).join(" · ")}</p>}
      <StockIdentityResult result={result.settings} original={left} other={right} independent/>
      <StockScopeNotice result={result.settings}/>
      {report&&left?.schema==="studio.stock-identity.v2"&&right?.schema===left.schema&&
        !original.report.stop&&!report.report.stop&&!result.settings.conflicts&&
        <StockObservationDelta current={{...original,identity:left}} other={{...report,identity:right}} sameDevice={result.origin==="same"}/>}
    </>}
  </details>;
}
