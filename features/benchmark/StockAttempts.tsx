"use client";

import {useRef,useState} from "react";
import {useInterfaceText} from "@/components/layout/LocaleProvider";
import {readRetrySource,type RetrySource,addAttempt,retryIssue,maxAttempts} from "./stock-recovery";
import type {StockReport} from "./inventory";
import type {StockObservationsFile} from "./stock-observations";
import type {DiagnoseAction} from "./stock-diagnostic";
import {StockErrorHistory} from "./StockErrorHistory";
import {StockObservations} from "./StockObservations";
import {StockHandoffExport} from "./StockHandoff";
import {stockCounts} from "./stock-handoff";
import {StockFailureCard,type RecoveryActions} from "./StockFailureCard";
import pane from "./DeviceInsight.module.css";
import css from "./InventorySetup.module.css";

type Props={initialObservation?:StockObservationsFile;allowHistory:boolean;checking:boolean;report:StockReport;
  source:string;onChange:(retry?:RetrySource)=>void;recovery:RecoveryActions;onDiagnose?:DiagnoseAction};

export function StockAttempts({report,source,onChange,recovery,initialObservation,allowHistory,checking,onDiagnose}:Props){
  const t=useInterfaceText();
  const ticket=useRef(0),picker=useRef<HTMLInputElement>(null);
  const [attempts,set]=useState<RetrySource[]>([]);
  const [observations,record]=useState<Record<string,StockObservationsFile|undefined>>({});
  // An identity failure may be inspected but must never become a scored attempt.
  const [rejected,inspect]=useState<RetrySource>();
  const [index,select]=useState(-1);
  const [stage,mark]=useState<"idle"|"reading"|"duplicate"|"format"|"source"|"settings"|"identity"|"full">("idle");
  const errors={
    format:t("请选择原始补测文件，最多 96 KiB。","Select a retry report up to 96 KiB.","請選擇原始補測檔，最多 96 KiB。","96 KiB 이하의 재검사 파일을 선택하세요.","96 KiB 以下の再テストファイルを選択してください。"),
    source:t("补测来源与这份初测文件不一致。","This retry belongs to a different initial file.","補測來源與這份初測檔不一致。","다른 원본 파일의 재검사입니다.","この再テストは別の初回ファイルに紐付いています。"),
    settings:t("服务、顺序、格式或单题时限已改变。","Service, order, format or timeout changed.","服務、順序、格式或單題時限已變更。","서비스, 순서, 형식 또는 제한 시간이 변경되었습니다.","サービス、順序、形式または制限時間が異なります。"),
    identity:t("模型身份未确认，无法合并。","Cannot compare unverified models.","模型身分未確認，無法合併。","모델을 확인할 수 없어 비교할 수 없습니다.","モデルを確認できないため比較できません。"),
    full:t("已满。清空补测记录后可继续。","Limit reached. Clear retries to load more.","已滿，請清空補測紀錄後再試。","기록이 가득 찼습니다. 지운 뒤 추가하세요.","上限です。再テスト履歴を消して追加してください。"),
  };
  function choose(n:number,items=attempts){
    ticket.current++;inspect(undefined);select(n);mark("idle");onChange(items[n]);
  }
  async function read(file:File){
    choose(-1);mark("reading");
    const id=ticket.current;
    try{
      const entry=await readRetrySource(file),retry=entry.report;
      if(ticket.current!==id)return;
      const issue=retryIssue(report,source,retry);
      if(issue){
        if(issue==="identity"&&retry.source===source&&source)inspect(entry);
        mark(issue);return;
      }
      const next=addAttempt(attempts.map(a=>a.report),retry);
      if(!next){mark("full");return;}
      // Semantically identical retries count once, but an attachment must
      // correspond to the exact representation that was just opened.
      const updated=attempts.slice();
      const previous=updated[next.index];
      if(previous&&previous.source!==entry.source)record(values=>{
        const next={...values};
        delete next[previous.source];
        return next;
      });
      updated[next.index]=entry;
      set(updated);choose(next.index,updated);
      if(next.repeated)mark("duplicate");
    }catch{if(ticket.current===id)mark("format");}
  }
  const item=attempts[index]?.report;
  const diagnostic=rejected??attempts[index];
  const selected=attempts[index]?.source;
  // An explicit configuration check supersedes unverified side-by-side review.
  // While it is active only the exact checked retry can appear next to the original.
  const history=attempts.flatMap(({report,source},i)=>checking&&(!allowHistory||index!==i)?[]:
    [{report,attempt:i+1,observation:observations[source]}]);
  return <><details className={pane.row} data-stock-attempts="">
    <summary>{t("对照补测文件","Compare a retry","對照補測檔案","재검사 비교","再テストと比較")} · {attempts.length} / {maxAttempts}</summary>
    <p>{t("每次仅对照一份补测。文件指纹只能核对来源，模型与设备需自行确认。","Compare one retry at a time. File matching checks the source only. Verify both models and devices yourself.","每次只對照一份補測。檔案指紋只核對來源，模型與裝置請自行確認。","한 번에 하나만 비교합니다. 파일 지문은 원본만 확인합니다. 모델과 기기를 직접 확인하세요.","比較は 1 件ずつです。ファイル照合は参照元のみ確認します。モデルと端末は別途確認してください。")}</p>
    <div className={pane.flex}>
      <label className={css.file+" analysis-action"}>{t("打开补测文件","Open retry file","開啟補測檔案","재검사 파일 열기","再テストを開く")}
        <input className="sr-only" ref={picker} data-attempt-file="" type="file" accept=".json" onChange={e=>{
          const file=e.target.files?.[0];e.target.value="";if(file)void read(file);
        }}/></label>
      <button className="analysis-action" data-attempt-clear="" type="button" disabled={!attempts.length&&stage==="idle"}
        onClick={()=>{choose(-1);set([]);record({});picker.current?.focus();}}>
        {t("清空补测记录","Clear retries","清空補測紀錄","재검사 기록 지우기","再テスト履歴を消去")}</button>
    </div>
    {stage==="reading"?<p role="status">{t("读取中…","Reading…","讀取中…","읽는 중…","読込中…")}</p>:
      stage==="duplicate"?<p role="status" data-attempt-duplicate="">{t("已选中相同记录。","Selected the existing retry.","已選取相同紀錄。","이미 있는 기록을 선택했습니다.","既存の記録を選択しました。")}</p>:
      stage!=="idle"&&<p role="alert" data-attempt-error={stage}>{errors[stage]}</p>}
    {!!attempts.length&&<div className={pane.box}>
      <label>{t("补测记录","Retry","補測紀錄","재검사","再テスト")}
        <select value={index} data-attempt-select="" onChange={e=>choose(Number(e.target.value))}>
          <option value={-1}>{t("仅初测","Initial only","僅初測","초기 검사만","初回のみ")}</option>
          {attempts.map(({report:v},i)=><option key={i} value={i}>#{i+1} · {v.slots.join(", ")} · {v.budgetMs/1000} s</option>)}
        </select></label></div>}
    {item&&<p role="status" data-attempt-active={index}>
      {item.stop?t("补测中断","Retry stopped","補測中斷","재검사 중단","再テスト中断"):t("补测完成","Retry complete","補測完成","재검사 완료","再テスト完了")}
      {" · "}{item.A.rows.length+item.B.rows.length} / {item.slots.length*2}{" · "}
      {t("展开下方逐题复查。","Open the review below.","展開下方逐題複查。","아래에서 문항별 결과를 확인하세요.","下の問題別結果を開いてください。")}</p>}
    {item&&selected&&!rejected&&<StockObservations report={item} source={selected} value={observations[selected]} onDiagnose={onDiagnose}
      onRead={file=>record(values=>({...values,[selected]:file}))}/>}
    {item&&!item.stop&&!rejected&&<StockHandoffExport key={selected} counts={stockCounts(item)}/>}
    {diagnostic?.report.stop&&<StockFailureCard report={diagnostic.report} source={diagnostic.source} {...recovery}/>}
  </details>
    {!rejected&&<StockErrorHistory onDiagnose={onDiagnose} pending={stage==="reading"} runs={[{report,observation:initialObservation},...history]}/>}
  </>;
}
