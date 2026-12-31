"use client";

import {useRef,useState} from "react";
import {useInterfaceText} from "@/components/layout/LocaleProvider";
import {stockTasks,type StockReport} from "./inventory";
import type {StockRetry} from "./inventory-retry";
import {StockHandoffExport} from "./StockHandoff";
import {stockCounts} from "./stock-handoff";
import {useStockStageLabels} from "./useStockHandoffText";
import {readStockFailure,type StockFailure} from "./stock-failure";
import pane from "./DecisionReturn.module.css";
import css from "./InventorySetup.module.css";

export type RecoveryActions={onRetry?:(slot:number)=>void;onInvalidate?:()=>void};
type Props={report:StockReport|StockRetry;source:string}&RecoveryActions;

function FailureDetails({failure}:{failure:StockFailure}){
  const t=useInterfaceText();
  const {side,slot,phase,delivery,reason}=failure;
  const stages=useStockStageLabels();
  // Only verified preflights precede both lanes. A later check can interrupt
  // one task even when the other side has already returned its answer.
  const outcome=delivery==="not-sent"?(slot===null?"run-not-sent":"task-not-sent"):
    phase==="after-response"?"post-check":delivery;
  const progress={
    "run-not-sent":t("本轮停在生成前，A、B 两侧均未发送生成请求。",
      "This run stopped before generation. Neither A nor B sent a generation request.",
      "本輪在生成前中斷，A、B 兩側均未傳送生成請求。",
      "이번 실행은 생성 전에 중단되었습니다. A와 B 모두 생성 요청을 보내지 않았습니다.",
      "今回は生成前に中断しました。A・B ともに生成リクエストは送信されていません。"),
    "task-not-sent":t(`${side} 侧本题未发送生成请求，没有生成新答案。`,
      `No generation request was sent for this task on ${side}. No new answer was generated.`,
      `${side} 側本題未傳送生成請求，未產生新答案。`,
      `${side} 측의 이 문항은 생성 요청을 보내지 않아 새 답변이 없습니다.`,
      `${side} 側のこの問題は生成リクエストが送信されず、新しい回答は生成されませんでした。`),
    "post-check":t(`${side} 侧已读完本题响应。响应后复核未通过，本题未计分。`,
      `The full response from ${side} arrived. This task was not scored because the post-response check did not pass.`,
      `${side} 側已讀完本題回應。回應後複核未通過，本題未計分。`,
      `${side} 측 응답을 모두 받았지만 후속 확인을 통과하지 못해 이 문항은 채점하지 않았습니다.`,
      `${side} 側の応答はすべて受信しました。応答後の確認を通過しなかったため、この問題は未採点です。`),
    unknown:t("无法确认请求是否送达。重试前请检查服务队列。","Delivery is unknown. Check the server queue before retrying.",
      "無法確認請求是否送達。重試前請檢查服務佇列。","요청 전달 여부를 알 수 없습니다. 재시도 전 서버 대기열을 확인하세요.","到達は未確認です。再試行前にサーバーのキューを確認してください。"),
    headers:t("已收到响应头，未读完正文。","Response headers arrived. The body was not fully read.",
      "已收到回應標頭，未讀完本文。","응답 헤더를 받았지만 본문을 끝까지 읽지 못했습니다.","応答ヘッダーを受信しました。本文の読み取りは未完了です。"),
    body:t("已读完响应，本题未计分。","Response read in full. This task was not scored.",
      "已讀完回應，本題未計分。","응답을 모두 읽었지만 이 문항은 채점하지 않았습니다.","応答の読み取りは完了しました。この問題は未採点です。"),
  };
  const advice:Record<NonNullable<StockFailure["reason"]>,string>={
    "catalog-missing":t("目录中找不到所选模型。刷新模型列表并检查模型名。","Model not listed. Refresh the catalog and check the model name.",
      "目錄中找不到所選模型。重新整理清單並核對模型名稱。","선택한 모델이 없습니다. 목록을 새로 고치고 모델명을 확인하세요.","選択したモデルが見つかりません。一覧を更新し、モデル名を確認してください。"),
    "catalog-invalid":t("无法核实模型目录。刷新列表，检查服务地址和重复条目。","Could not verify the catalog. Refresh it and check the server address and duplicate entries.",
      "無法核實模型目錄。重新整理清單，檢查服務位址和重複項目。","목록을 확인할 수 없습니다. 새로 고친 뒤 서버 주소와 중복 항목을 확인하세요.","一覧を確認できません。一覧を更新し、サーバーのアドレスと重複項目を確認してください。"),
    "catalog-changed":t("目录中的配置有变化。核对模型版本和量化。","Catalog details changed. Check the model revision and quantization.",
      "目錄中的設定有變化。核對模型版本和量化。","목록의 설정이 바뀌었습니다. 모델 버전과 양자화를 확인하세요.","一覧の設定が変わりました。モデルの版と量子化を確認してください。"),
    "instance-selection":t("无法确定实例。刷新实例列表，明确选择一个可用实例。","Instance unresolved. Refresh the list and select one available instance.",
      "無法確定執行個體。重新整理清單並選取一個可用的執行個體。","인스턴스를 확인할 수 없습니다. 목록을 새로 고친 뒤 사용 가능한 인스턴스 하나를 선택하세요.","インスタンスを特定できません。一覧を更新し、使用可能なものを一つ選んでください。"),
    "instance-changed":t("已加载的实例有变化。重新选择实例并核对上下文窗口。","Loaded instance changed. Reselect it and check the context window.",
      "已載入的執行個體有變化。重新選取並核對上下文視窗。","로드된 인스턴스가 바뀌었습니다. 다시 선택하고 컨텍스트 길이를 확인하세요.","ロード済みのインスタンスが変わりました。選び直してコンテキスト長を確認してください。"),
    "resident-changed":t("驻留信息不一致。核对内存中的模型摘要和上下文窗口。","Resident details differ. Check the loaded model digest and context window.",
      "駐留資訊不一致。核對記憶體中的模型摘要和上下文視窗。","상주 정보가 다릅니다. 메모리의 모델 해시와 컨텍스트 길이를 확인하세요.","常駐情報が一致しません。メモリ上のモデルのダイジェストとコンテキスト長を確認してください。"),
    "resident-invalid":t("无法核实驻留信息。检查正在运行的模型列表。","Could not verify resident models. Check the list of running models.",
      "無法核實駐留資訊。檢查執行中的模型清單。","상주 모델을 확인할 수 없습니다. 실행 중인 모델 목록을 확인하세요.","常駐情報を確認できません。実行中のモデル一覧を確認してください。"),
    "reply-model":t("响应中的模型名未通过核验。检查模型名和允许的别名。","Response model name not verified. Check the model name and allowed alias.",
      "回應中的模型名稱未通過核對。檢查模型名稱和允許的別名。","응답의 모델명을 확인할 수 없습니다. 모델명과 허용한 별칭을 확인하세요.","応答のモデル名を検証できません。モデル名と許可した別名を確認してください。"),
    "reply-evidence":t("响应中的模型信息不一致。核对版本和量化。","Response metadata differs. Check the model revision and quantization.",
      "回應中的模型資訊不一致。核對版本和量化。","응답의 모델 정보가 다릅니다. 버전과 양자화를 확인하세요.","応答のモデル情報が一致しません。バージョンと量子化を確認してください。"),
    "service-version":t("无法确认服务版本与之前一致。检查服务是否重启或升级。","Service version could not be matched. Check for a restart or upgrade.",
      "無法確認服務版本與先前一致。檢查服務是否重新啟動或升級。","서비스 버전이 같은지 확인할 수 없습니다. 재시작 또는 업데이트 여부를 확인하세요.","サービスのバージョンの一致を確認できません。再起動や更新の有無を確認してください。"),
    remote:t("发现远程标记。请选择仅在本机运行的模型。","Remote marker detected. Select a local-only model.",
      "發現遠端標記。請選取僅在本機執行的模型。","원격 표시가 감지되었습니다. 로컬에서만 실행되는 모델을 선택하세요.","リモートを示す情報があります。ローカル専用のモデルを選んでください。"),
    "identity-unknown":t("未能确认模型身份。检查所选模型和本机服务。","Model identity unverified. Check the selection and local server.",
      "未能確認模型身分。檢查所選模型和本機服務。","모델을 확인할 수 없습니다. 선택한 모델과 로컬 서버를 확인하세요.","モデルを特定できません。選択したモデルとローカルサーバーを確認してください。"),
  };
  return <div className={pane.flow+" "+pane.highlight}>
    <p><strong data-failure-point={side+"-"+(slot??"none")}>{side}{slot!==null&&" #"+slot}</strong>
      {" · "}<span data-failure-phase={phase}>{stages[phase]}</span></p>
    <p data-failure-delivery={delivery} data-failure-generation={outcome}>{progress[outcome]}</p>
    {delivery==="headers"&&failure.stop==="service"&&<p data-failure-recovery="partial-response">{t(
      "本题未计分。请检查本机服务日志和队列，确认原请求已结束后，再单独补测本题。",
      "This task was not scored. Check the local service logs and queue. Once the original request has ended, retry just this task.",
      "本題未計分。請檢查本機服務日誌和佇列，確認原請求已結束後，再單獨補測本題。",
      "이 문항은 채점되지 않았습니다. 로컬 서비스 로그와 대기열에서 기존 요청이 끝났는지 확인한 후 이 문항만 다시 실행하세요.",
      "この問題は未採点です。ローカルサービスのログとキューで元のリクエストが終了したことを確認してから、この問題だけを再実行してください。"
    )}</p>}
    {reason&&<p data-failure-reason={reason}><strong>{side} · </strong>{advice[reason]}{" "}
      {t("核对后请重跑 A、B 两侧全部题。","After checking, rerun every task on A and B.","核對後請重跑 A、B 雙方全部題目。","확인 후 A와 B 모두 모든 문항을 다시 실행하세요.","確認後、A と B の全問を再実行してください。")}</p>}
  </div>;
}

function FailureReader({report,source,onRetry,onInvalidate}:Props){
  const t=useInterfaceText();
  const picker=useRef<HTMLInputElement>(null);
  const ticket=useRef(0);
  const [state,show]=useState<"idle"|"reading"|"invalid"|StockFailure>("idle");
  const failure=typeof state==="object"?state:undefined;
  const slot=failure?.slot;
  const planned="slots" in report?report.slots.length:stockTasks.length;
  async function read(file:File){
    onInvalidate?.();
    const id=++ticket.current;
    show("reading");
    try{
      const next=await readStockFailure(file,report,source);
      if(id===ticket.current)show(next);
    }catch{if(id===ticket.current)show("invalid");}
  }
  function clear(){
    onInvalidate?.();
    ticket.current++;
    show("idle");
    picker.current?.focus();
  }
  return <div className={pane.panel+" "+pane.flow+" "+css.cross} data-stock-failure={"slots" in report?"retry":"initial"}>
    <div className={pane.bar}>
      <strong data-failure-title="">{t("中断位置","Where the run stopped","中斷位置","중단 지점","中断箇所")}</strong>
      <span data-failure-recorded="">{t("已记录","Recorded","已記錄","기록됨","記録済み")} · A {report.A.rows.length}/{planned} · B {report.B.rows.length}/{planned}</span>
    </div>
    {!source?<p>{t("阶段未知。请在安全的本机环境中核对报告。","Stage unknown. Verify the report in a secure local context.","階段未知。請在安全的本機環境中核對報告。","단계를 알 수 없습니다. 안전한 로컬 환경에서 보고서를 확인하세요.","段階は不明です。安全なローカル環境でレポートを確認してください。")}</p>:<>
      <div className={pane.bar}>
        <label className={css.file+" analysis-action"}>
          {t("打开中断记录","Open failure details","開啟中斷紀錄","중단 기록 열기","中断記録を開く")}
          <input type="file" accept=".json" data-failure-file="" ref={picker} className="sr-only" onChange={e=>{
            const file=e.target.files?.[0];e.target.value="";if(file)void read(file);
          }}/>
        </label>
        <button type="button" className="analysis-action" data-failure-clear="" disabled={state==="idle"} onClick={clear}>
          {t("清除中断记录","Clear failure details","清除中斷紀錄","중단 기록 지우기","中断記録をクリア")}</button>
      </div>
      <div role="status" aria-atomic="true">
        {state==="idle"&&<p data-failure-unknown="">{t("阶段未知。若使用 --identity-v2，请打开同次运行的 *-failure.json。",
          "Stage unknown. If you used --identity-v2, open the matching *-failure.json file.",
          "階段未知。若使用 --identity-v2，請開啟同次執行的 *-failure.json。",
          "단계를 알 수 없습니다. --identity-v2를 사용했다면 같은 실행의 *-failure.json을 여세요.",
          "段階は不明です。--identity-v2 を使用した場合は同じ実行の *-failure.json を開いてください。")}</p>}
        {state==="reading"&&<p>{t("读取中…","Reading…","讀取中…","읽는 중…","読み込み中…")}</p>}
        {state==="invalid"&&<p data-failure-invalid="">{t("记录无效或不匹配。请选择同次运行的中断记录，最多 2 KiB。",
          "Invalid or mismatched file. Open the failure details from this run, up to 2 KiB.",
          "紀錄無效或不符。請選取同次執行的中斷紀錄，最多 2 KiB。",
          "파일이 잘못되었거나 일치하지 않습니다. 같은 실행의 중단 기록을 선택하세요(최대 2 KiB).",
          "記録が無効か一致しません。同じ実行の中断記録を選んでください（最大 2 KiB）。")}</p>}
        {failure&&<FailureDetails failure={failure}/>}
      </div>
      {onRetry&&report.stop!=="identity"&&slot!=null&&<div>
        <button type="button" data-failure-retry="" className="analysis-action" onClick={()=>onRetry(slot)}>
          {t("仅选此题并保留诊断（双侧共 2 次）","Select this task and keep diagnostics (2 requests)","僅選此題並保留診斷（雙方共 2 次）","이 문항만 선택하고 진단 유지(양쪽 총 2회)","この問題のみ選択し診断を維持（両側で計 2 回）")}</button>
      </div>}
    </>}
    {state!=="reading"&&<StockHandoffExport key={failure?.phase??"unknown"} counts={stockCounts(report,failure?.phase)}/>}
  </div>;
}

export function StockFailureCard(props:Props){
  // Remount on a different report so an in-flight file read can never label its successor.
  return props.report.stop?<FailureReader key={props.source} {...props}/>:null;
}
