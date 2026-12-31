"use client";

import {useRef,useState} from "react";
import {useInterfaceText} from "@/components/layout/LocaleProvider";
import type {StockObservationsFile} from "./stock-observations";
import type {DiagnoseAction} from "./stock-diagnostic";
import {StockAttempts} from "./StockAttempts";
import type {RecoveryActions} from "./StockFailureCard";
import {StockCorrection} from "./StockCorrection";
import {StockIdentityResult,type Comparison} from "./StockIdentityResult";
import {StockScopeNotice} from "./StockScopeNotice";
import type {ScopeEvidence} from "./stock-scope";
import type {StockReport} from "./inventory";
import type {RetrySource} from "./stock-recovery";
import {bindingIssue,compareStockIdentity,readStockIdentity,type StockIdentity} from "./stock-identity";
import pane from "./DeviceInsight.module.css";
import css from "./InventorySetup.module.css";

type Props={
  initialObservation?:StockObservationsFile;
  onDiagnose?:DiagnoseAction;
  report:StockReport;source:string;critical:number[];onCritical:(v:number[])=>void;
  onScope:(value:ScopeEvidence)=>void;onPlan:()=>void;recovery:RecoveryActions;
};
type Slot="initial"|"retry";
type Input={stage:"reading"|"source"|"settings"|"invalid"}|{stage:"ready";value:StockIdentity};
type Pair=Partial<Record<Slot,Input>>;

export function StockReview({report,source,initialObservation,critical,onCritical,onScope,onPlan,recovery,onDiagnose}:Props){
  const t=useInterfaceText();
  const ticket=useRef({initial:0,retry:0});
  const [entry,select]=useState<RetrySource>();
  const [inputs,set]=useState<Pair>({});
  const [checked,show]=useState<Comparison>();
  const [active,activate]=useState(false);
  const [generation,reset]=useState(0);
  const initialPicker=useRef<HTMLInputElement>(null);
  function choose(next?:RetrySource){
    ticket.current.retry++;
    onScope(active&&next?{pending:true}:{retry:next?.report});
    select(next);
    set(previous=>({initial:previous.initial}));
    show(undefined);
  }
  function clear(){
    ticket.current.initial++;
    choose();
    set({});
    activate(false);
    reset(n=>n+1);
    initialPicker.current?.focus();
  }
  async function read(key:Slot,file:File){
    const target=key==="initial"?{report,source}:entry;
    if(!target)return;
    const id=++ticket.current[key];
    function update(input:Input){
      if(id===ticket.current[key])set(previous=>({...previous,[key]:input}));
    }
    activate(true);
    onScope({pending:!!entry});
    show(undefined);
    update({stage:"reading"});
    try {
      const value=await readStockIdentity(file);
      const issue=bindingIssue(value,target.report,target.source);
      update(issue?{stage:issue}:{stage:"ready",value});
    }catch{update({stage:"invalid"});}
  }
  const before=inputs.initial?.stage==="ready"?inputs.initial.value:undefined;
  const after=inputs.retry?.stage==="ready"?inputs.retry.value:undefined;
  const labels={
    initial:t("初测附档","Initial details","初測附檔","초기 설정 파일","初回の設定ファイル"),
    retry:t("补测附档","Retry details","補測附檔","재검사 설정 파일","再試行の設定ファイル"),
    reading:t("读取中","Reading","讀取中","읽는 중","読み込み中"),
    ready:t("已关联","Linked","已關聯","연결됨","関連付け済み"),
    invalid:t("请选择有效的配置附档，最多 4 KiB。","Choose a valid details file up to 4 KiB.","請選擇有效的設定附檔，最多 4 KiB。","4 KiB 이하의 올바른 설정 파일을 선택하세요.","4 KiB 以下の有効な設定ファイルを選んでください。"),
    source:t("文件不匹配。请选择同一次运行的原文件。","File mismatch. Use unchanged files from the same run.","檔案不符。請選擇同一次執行的原始檔案。","파일이 일치하지 않습니다. 같은 실행의 원본을 선택하세요.","一致しません。同じ実行の元ファイルを選んでください。"),
    settings:t("服务或生成记录不符。","Service or generation records differ.","服務或生成記錄不符。","서비스 또는 생성 기록이 다릅니다.","サービスまたは生成記録が異なります。"),
  };
  // Opting in suspends the trial *and its export* until the exact selected
  // files have been compared. Switching attempts invalidates in-flight reads.
  const allowed=!active||checked?.status==="consistent"||checked?.status==="partial";
  return <>
    {source&&<StockAttempts initialObservation={initialObservation} allowHistory={allowed} checking={active} key={generation}
      onDiagnose={allowed?onDiagnose:undefined} report={report} source={source} onChange={choose} recovery={recovery}/>}
    {source&&<details className={pane.row} data-stock-identity="">
      <summary>{t("核对两次模型配置","Compare model settings","核對兩次模型設定","두 실행의 모델 설정 비교","モデル設定の照合")}</summary>
      <p>{t("先打开补测报告，再选择初测和补测的配置附档（--identity 或 --identity-v2）。仅有目录信息时，无法确认每条请求使用的模型。",
        "Open a retry report, then select both settings files saved with --identity or --identity-v2. A catalog entry alone cannot confirm which model served each request.",
        "先開啟補測報告，再選取初測與補測的設定附檔（--identity 或 --identity-v2）。僅有目錄資訊無法確認每次請求使用的模型。",
        "먼저 재검사 보고서를 연 뒤 --identity 또는 --identity-v2로 저장한 두 설정 파일을 선택하세요. 목록만으로는 각 요청에 쓰인 모델을 확인할 수 없습니다.",
        "再試行レポートを開き、--identity または --identity-v2 で保存した両方の設定ファイルを選択してください。一覧だけでは各リクエストのモデルを確認できません。")}</p>
      <div className={css.attachments}>{(["initial","retry"] as const).map(key=>{
        const stage=inputs[key]?.stage;
        const error=stage&&stage!=="reading"&&stage!=="ready";
        const disabled=key==="retry"&&!entry?.source;
        return <div key={key}>
          <label className={"analysis-action "+css.file} data-disabled={disabled}>
            {labels[key]}
            <input className="sr-only" type="file" disabled={disabled} accept=".json" data-identity-file={key}
              ref={key==="initial"?initialPicker:undefined} onChange={e=>{
                const file=e.target.files?.[0];e.target.value="";if(file)void read(key,file);
              }}/>
          </label>
          {stage&&<p role={error?"alert":undefined} data-identity-error={error?key:undefined}>{labels[stage]}</p>}
        </div>;
      })}</div>
      <div className={pane.flex}>
        <button type="button" className="analysis-action" data-identity-compare="" disabled={!before||!after}
          onClick={()=>{
            if(!before||!after)return;
            const check=compareStockIdentity(before,after);
            show(check);onScope({check,retry:entry?.report});
          }}>
          {t("核对差异","Check differences","核對差異","차이 확인","差異を確認")}</button>
        {active&&<button type="button" className="analysis-action" data-identity-clear="" onClick={clear}>
          {t("清空附档与补测，保留初测","Clear details and retries, keep initial","清除附檔與補測，保留初測","설정과 재검사 지우기, 초기 검사 유지","設定と再試行をクリアし初回を保持")}</button>}
      </div>
      {checked&&<>
        <StockIdentityResult result={checked} original={before} other={after}/>
        <StockScopeNotice result={checked}/>
        <button className="analysis-action" type="button" data-scope-jump="" onClick={onPlan}>
          {t("查看重测范围","Review rerun scope","檢視重測範圍","재검사 범위 확인","再テスト範囲を確認")}</button>
      </>}
    </details>}
    {entry&&active&&!checked&&<p>{t("核对两份配置后再试算补测结果。","Compare both files to apply this retry.","核對兩份設定後再試算補測結果。","두 파일을 비교한 후 재검사를 반영하세요.","両方の設定を照合してから再試行を反映します。")}</p>}
    <StockCorrection report={report} critical={critical} onCritical={onCritical} retry={allowed?entry?.report:undefined}
      onDiagnose={onDiagnose}/>
  </>;
}
