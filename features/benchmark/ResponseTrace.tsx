import { useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { LocalLoad, LoadOutcome } from "./local-load";
import { observationRows, inspectObservation, inspectionFilters, summarizeObservations, type InspectionFilter, type LoadObservations } from "./load-observations";
import { ResponseTraceDetails } from "./ResponseTraceDetails";
import { loadReportPayload } from "./local-load";
import pane from "./DeviceInsight.module.css";
import controls from "./LocalLoadPanel.module.css";
import css from "./ResponseTrace.module.css";

type Props={report:LocalLoad; diagnostics:LoadObservations; labels:Record<LoadOutcome,string>};

function saveCompatible(report:LocalLoad) {
  const url=URL.createObjectURL(new Blob([JSON.stringify(loadReportPayload(report),null,2)+"\n"],{type:"application/json"}));
  const a=document.createElement("a");
  a.href=url;
  a.download="local-load-v2.json";
  a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1500);
}

function TraceList({report,diagnostics,labels}:Props) {
  const t=useInterfaceText();
  const filterInput=useRef<HTMLSelectElement>(null);
  const all=observationRows(report,diagnostics);
  const [scope,setScope]=useState(-1);
  const [filter,setFilter]=useState<InspectionFilter>("issue");
  const [index,setIndex]=useState(0);
  const rows=all.filter(r=>scope===-1 ? r.width>0 : r.width===scope);
  const stats=summarizeObservations(rows);
  const visible=rows.filter(r=>inspectObservation(r,filter));
  const current=visible[index];
  const names={
    issue:t("未通过","Did not pass","未通過","미통과","未通過"),
    hidden:t("仅看到思考信号","Reasoning with no answer","只見思考訊號","추론만 관측","推論のみ観測"),
    limit:t("达到生成上限","Generation limit","達到生成上限","생성 제한","生成上限"),
    structure:t("格式不符","Format errors","格式不符","형식 오류","形式エラー"),
    repair:t("去掉代码块后可通过","Pass without fences","移除程式碼區塊後可通過","코드 블록 제거 시 통과","コード枠除去で通過"),
    missing:t("缺少核对信息","Missing evidence","缺少核對資訊","확인 정보 누락","確認情報なし"),
    cache:t("报告了缓存命中","Reported cache hits","回報快取命中","캐시 적중 보고","キャッシュヒットあり"),
    all:t("全部请求","All requests","全部請求","모든 요청","すべてのリクエスト"),
  };
  const warm=t("预热","Warm-up","預熱","워밍업","ウォームアップ");
  const tag=(r:typeof rows[number])=>(r.width ? "×"+r.width : warm)+" · #"+(r.width ? r.row.index+1 : -r.row.index);
  const ratio=(n:number,d=stats.answered)=>d ? n+" / "+d : "—";
  return <div className={pane.group}>
    <div className={pane.box}>
      <label>{t("查看范围","Scope","檢視範圍","조회 범위","表示範囲")}
        <select data-observation-scope="" value={scope} onChange={e=>{setScope(+e.target.value);setIndex(0);}}>
          <option value={-1}>{t("正式请求","Timed requests","正式請求","본 측정","本計測")}</option>
          {report.warmup.length>0 && <option value={0}>{warm}</option>}
          {report.batches.map(b=><option key={b.width} value={b.width}>×{b.width}</option>)}
        </select>
      </label>
      <label>{t("筛选原因","Filter","篩選原因","조건 선택","絞り込み")}
        <select ref={filterInput} data-observation-filter="" value={filter} onChange={e=>{setFilter(e.target.value as InspectionFilter);setIndex(0);}}>
          {inspectionFilters.map(k=><option key={k} value={k}>{names[k]} · {rows.filter(r=>inspectObservation(r,k)).length}</option>)}
        </select>
      </label>
    </div>
    <dl className={css.cards} data-observation-stats="">
      {[
        [t("完成 / 已发","Completed / sent","完成 / 已送","완료 / 전송","完了 / 送信"),ratio(stats.answered,rows.length)],
        [t("无可见答案 / 完成","No text / completed","無可見答案 / 完成","답변 없음 / 완료","本文なし / 完了"),ratio(stats.noAnswer)],
        [t("思考信号 / 完成","Reasoning / completed","思考訊號 / 完成","추론 신호 / 완료","推論信号 / 完了"),ratio(stats.reasoning)],
        [t("上限前无正文 / 截断","No text / limited","截斷前無正文 / 截斷","본문 없음 / 잘림","本文なし / 上限"),ratio(stats.cutBefore,stats.limits)],
      ].map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
    </dl>
    <dl className={css.properties}>
      {[
        [t("服务回显模型 / 完成","Model echoed / completed","服務回報模型 / 完成","모델 확인 / 완료","モデル応答あり / 完了"),ratio(stats.echoed)],
        [t("思考模式未知 / 完成","Unknown mode / completed","思考模式未知 / 完成","모드 미상 / 완료","モード不明 / 完了"),ratio(stats.missingMode)],
        [t("缓冲或非流式 / 完成","Buffered or non-stream / completed","緩衝或非串流 / 完成","버퍼링 또는 비스트리밍 / 완료","バッファーまたは非ストリーム / 完了"),ratio(stats.noStream)],
        [t("输入词元范围","Input token range","輸入詞元範圍","입력 토큰 범위","入力トークン範囲"),stats.range.length ? stats.range.join("–")+" · n="+stats.promptCount : "—"],
        [t("缓存命中 / 有读数","Cache hits / measured","快取命中 / 有讀數","캐시 적중 / 관측","キャッシュヒット / 計測"),ratio(stats.cached,stats.cacheCount)],
      ].map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
    </dl>
    <div className={css.heading}>
      <strong role="status" data-observation-count="">{names[filter]} · {visible.length}</strong>
      {filter!=="all" && <button type="button" className={controls.button} data-observation-reset="" onClick={()=>{setFilter("all");setIndex(0);filterInput.current?.focus();}}>{names.all}</button>}
    </div>
    {current ? <>
      <div className={pane.box}><label>{t("请求序号","Request","請求序號","요청 번호","リクエスト番号")}
        <select data-observation-request="" value={index} onChange={e=>setIndex(+e.target.value)}>
          {visible.map((r,i)=><option key={tag(r)} value={i}>{tag(r)} · {labels[r.row.outcome]}</option>)}
        </select>
      </label></div>
      <ResponseTraceDetails item={current} label={labels[current.row.outcome]} limit={diagnostics.outputLimit}/>
    </> : <p>{rows.length ? t("没有符合条件的请求。","No matches in this scope.","沒有符合條件的請求。","일치하는 요청이 없습니다.","該当するリクエストはありません。")
      : t("此范围尚未发出请求。","No requests were sent in this scope.","此範圍尚未發出請求。","이 범위에 보낸 요청이 없습니다.","この範囲には送信済みリクエストがありません。")}</p>}
    <details>
      <summary>{t("在旧版中打开","Use an older reader","在舊版中開啟","이전 버전에서 열기","旧版で開く")}</summary>
      <p>{t("v2 副本不含响应诊断。模型摘要和设备配置仍保留，不能搭配原环境文件。对外分享请使用匿名计数。",
        "The v2 copy omits diagnostics but retains model and device metadata. Its bytes no longer match the environment file. Use anonymous counts for sharing.",
        "v2 副本省略診斷，保留模型與裝置摘要，無法沿用原環境檔。對外請分享匿名計數。",
        "v2 사본은 진단을 제외하고 모델과 장치 정보를 유지합니다. 원래 환경 파일과 일치하지 않습니다. 공유에는 익명 집계를 사용하세요.",
        "v2 は診断を除きモデルと端末の情報を保持します。元の環境ファイルは使えません。共有には匿名集計を使います。")}</p>
      <button className={controls.button} data-save-v2="" type="button" onClick={()=>saveCompatible(report)}>
        {t("另存 v2 副本","Save v2 copy","另存 v2 副本","v2 사본 저장","v2 のコピーを保存")}
      </button>
    </details>
  </div>;
}

export function ResponseTrace(props:Props) {
  const t=useInterfaceText();
  const [open,setOpen]=useState(false);
  return <details className={pane.row+" "+css.root} data-observations="" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>{t("响应诊断","Response diagnostics","回應診斷","응답 진단","応答の診断")} · v3</summary>
    {open && <TraceList {...props}/>}
  </details>;
}
