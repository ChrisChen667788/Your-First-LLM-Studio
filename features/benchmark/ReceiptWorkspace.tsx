"use client";

import { useMemo,useReducer,useRef,type ReactNode } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { extractionBytes,type ExtractionReport } from "./extraction-probe";
import { blankReceipts, receiptReducer } from "./receipt-workspace";
import { compareReceipts,type ReceiptSide,type ReceiptBlock } from "./receipt-comparison";
import { metaDifferences,parseReceiptFile } from "./structured-report";
import { StructuredContext } from "./StructuredContext";
import { ReceiptComparisonPanel } from "./ReceiptComparisonPanel";
import styles from "./ProbeStability.module.css";
import pane from "./DeviceInsight.module.css";

export function ReceiptWorkspace({render}:{render:(data:ExtractionReport)=>ReactNode}) {
  const t=useInterfaceText();
  const [state,dispatch]=useReducer(receiptReducer,blankReceipts);
  const seq=useRef(0);
  const picker=useRef<Record<ReceiptSide,HTMLInputElement|null>>({A:null,B:null});
  const {file:a}=state.A,{file:b}=state.B;
  const view=useMemo(()=>a&&b?compareReceipts(a.report,b.report,metaDifferences(a.meta,b.meta).length>0):null,[a,b]);
  const initial=a??b;
  const slots=["A","B"] as const;
  const reasons:Record<ReceiptBlock,string>={
    duplicate:t("两份记录的结果和耗时相同。请选另一次测试。","Outcomes and timings match. Choose another run.","兩份記錄結果與耗時相同。請選另一次測試。","결과와 소요 시간이 같습니다. 다른 실행을 선택하세요.","結果と所要時間が同じです。別の実行を選択してください。"),
    schema:t("题面或输出上限不同","Task or output limit differs","題目或輸出上限不同","문항 또는 출력 한도 불일치","設問または出力上限が異なります"),
    schedule:t("轮数或顺序不同","Different schedule","輪數或順序不同","회차 또는 순서가 다름","ラウンド数または順序が異なります"),
    budget:t("总时限不同","Different total budgets","總時限不同","전체 시간 제한이 다름","全体の時間上限が異なります"),
    timeout:t("单次时限不同","Timeouts differ","單次時限不同","요청 제한 시간이 다름","各回の時間上限が異なります"),
    identity:t("模型身份未确认或已改变","Model unavailable or changed","模型身分未確認或已變更","모델 확인 불가 또는 변경","モデル未確認または変更"),
    context:t("报告版本或运行条件不一致","Report versions or run conditions differ","報告版本或執行條件不符","버전 또는 실행 조건 불일치","版または実行条件が異なります"),
  };
  async function read(side:ReceiptSide,file:File) {
    const ticket=++seq.current;
    dispatch({type:"start",side,ticket});
    try {
      if(!file.size || file.size>extractionBytes) throw Error();
      const text=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
      dispatch({type:"settle",side,ticket,file:parseReceiptFile(text)});
    } catch {dispatch({type:"settle",side,ticket});}
  }
  const label=t("抽取报告","Receipt report","擷取報告","추출 보고서","抽出レポート");
  return <div data-receipt-workspace="" className={styles.workspace}>
    <div className={styles.heading}>
      <strong>{t("比较两次抽取","Compare receipt runs","比較兩次擷取","두 추출 결과 비교","2回の抽出を比較")}</strong>
      <span>Chat Completions · JSON ≤ {extractionBytes/1024} KiB</span>
    </div>
    <div className={styles.files}>{slots.map(side=>{
      const s=state[side],report=s.file?.report;
      return <div className={styles.file} key={side}>
        <div className={styles.heading}>
          <strong>{side} · {side==="A"?t("先前","Earlier","上次","이전","前回"):t("复测","Retest","複測","재측정","再測定")}</strong>
          <label className={"analysis-action "+styles.picker}>
            {report?t("替换","Replace","替換","교체","差し替え"):t("导入","Load","匯入","가져오기","読込")} {side}
            <input type="file" accept=".json,application/json" aria-label={label+" "+side}
              ref={node=>{picker.current[side]=node;}} data-receipt-slot={side}
              onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f) void read(side,f);}}/>
          </label>
        </div>
        {s.pending ? <span role="status">{t("正在核对…","Checking…","正在核對…","확인 중…","照合中…")}</span> : s.failed ?
          <span role="alert">{t("文件无效。请选原始票据报告。","Invalid file. Choose an original receipt report.","檔案無效。請選原始單據報告。","유효한 원본 영수증 보고서를 선택하세요.","無効なファイルです。元の伝票レポートを選択してください。")}</span> :
          report ? <span data-receipt-ready={side}>{report.rounds} × 4 × 2 · {report.timeoutMs} / {report.budgetMs} ms
            <br/>{t("已返回","Replies","已傳回","응답","応答")} · {report.rows.filter(r=>r.grade).length} / {report.rounds*8}</span> :
          <span>{t("可单独查看","Can be opened alone","可單獨檢視","개별 확인 가능","単独でも確認可能")}</span>}
        {(report||s.failed||s.pending) && <div className={pane.flex}>
          {s.previous && <button type="button" className="analysis-action" data-receipt-undo={side}
            onClick={()=>{dispatch({type:"undo",side});picker.current[side]?.focus();}}>
            {t("还原","Restore","還原","복구","復元")} {side}
          </button>}
          <button type="button" className="analysis-action" data-receipt-clear={side}
            onClick={()=>{dispatch({type:"clear",side});picker.current[side]?.focus();}}>
            {t("清空","Clear","清空","지우기","消去")} {side}
          </button>
        </div>}
      </div>;
    })}</div>
    {!!(a||b||state.A.pending||state.B.pending||state.A.failed||state.B.failed) && <div className={pane.flex}>
      {a&&b && <button type="button" className="analysis-action" data-receipt-swap="" onClick={()=>dispatch({type:"swap"})}>
        {t("交换 A、B","Swap A and B","交換 A、B","A와 B 바꾸기","AとBを入れ替え")}</button>}
      <button type="button" className="analysis-action" data-receipt-reset="" onClick={()=>{
        dispatch({type:"reset"});picker.current.A?.focus();
      }}>{t("全部清空","Clear all","全部清空","모두 지우기","すべて消去")}</button>
    </div>}
    {initial && <div className={styles.main} key={state.revision}>
      <StructuredContext first={initial.meta} second={a&&b?b.meta:undefined}/>
      {view && !view.comparison && <div className={styles.issue} role="status">
        <strong>{t("请分别查看两份报告","Review the reports separately","請分別檢視兩份報告","각 보고서를 따로 확인하세요","個別に確認してください")}</strong>
        <ul>{view.reasons.map(k=><li key={k} data-receipt-conflict={k}>{reasons[k]}</li>)}</ul>
      </div>}
      {view?.comparison && <ReceiptComparisonPanel data={view.comparison}/>}
      {a&&b ? slots.map(k=><details className={pane.row} key={k} data-receipt-run={k}>
        <summary>{label} {k}</summary>{render(k==="A"?a.report:b.report)}
      </details>):render(initial.report)}
    </div>}
  </div>;
}
