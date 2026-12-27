"use client";

import { useEffect,useRef,useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { StockReport } from "./inventory";
import { readStockRepeat,type RepeatRead,type StockReadIssue } from "./stock-repeat";
import { StockRepeatReview } from "./StockRepeatReview";
import pane from "./DecisionReturn.module.css";

export function StockRepeat({current}:{current:StockReport}) {
  const t=useInterfaceText();
  const [open,expand]=useState(false);
  return <details className={pane.divider} data-stock-repeat="" onToggle={e=>expand(e.currentTarget.open)}>
    <summary>{t("再选一份库存报告，对照两轮","Compare two inventory runs","再選一份庫存報告，比對兩輪","재고 보고서 두 건 비교","在庫レポートをもう 1 件選んで比較")}</summary>
    {open&&<ReadRepeat current={current}/>}
  </details>;
}

function ReadRepeat({current}:{current:StockReport}) {
  const t=useInterfaceText(),picker=useRef<HTMLInputElement>(null),trigger=useRef<HTMLButtonElement>(null);
  const ticket=useRef(0);
  const [state,setState]=useState<{origin:StockReport;result?:RepeatRead}>();
  useEffect(()=>()=>{ticket.current++;},[current]);
  const result=state?.origin===current?state.result:undefined;
  const reading=!!state && state.origin===current && !result;
  const errors:Record<StockReadIssue,string>={
    size:t("请选择非空且不超过 96 KiB 的报告。","Choose a nonempty report up to 96 KiB.","請選擇非空且不超過 96 KiB 的報告。","비어 있지 않은 96 KiB 이하의 보고서를 선택하세요.","空ではない 96 KiB 以下のレポートを選択してください。"),
    format:t("无法读取，请使用原始库存报告。","Cannot read this file. Choose an original inventory report.","無法讀取，請使用原始庫存報告。","재고 보고서 원본을 선택하세요.","読み取れません。元の在庫レポートを選択してください。"),
    same:t("两份记录完全相同。请另选一次测试。","Identical records. Choose a different run.","兩份記錄完全相同。請另選一次測試。","기록이 같습니다. 다른 실행을 선택하세요.","記録が同一です。別の実行を選択してください。"),
    identity:t("模型身份冲突，不能对照。","Conflicting model identity. Comparison blocked.","模型身分衝突，無法比對。","모델 정보가 충돌해 비교할 수 없습니다.","モデルの識別情報が矛盾しているため比較できません。"),
    serviceA:t("A 的服务不同。","Different service for A.","A 的服務不同。","A 서비스가 다릅니다.","A のサービスが異なります。"),
    serviceB:t("B 的服务不同。","Different service for B.","B 的服務不同。","B 서비스가 다릅니다.","B のサービスが異なります。"),
    mode:t("输出约束不同。","Different output constraints.","輸出限制不同。","출력 제약이 다릅니다.","出力制約が異なります。"),
    timeout:t("单次时限不同。","Different request timeouts.","單次時限不同。","개별 제한 시간이 다릅니다.","リクエスト制限時間が異なります。"),
    budget:t("总预算不同。","Different run budgets.","總預算不同。","전체 시간 한도가 다릅니다.","全体の制限時間が異なります。"),
  };
  function clear() {
    ticket.current++;
    setState(undefined);
    trigger.current?.focus();
  }
  async function read(file:File) {
    const id=++ticket.current;
    setState({origin:current});
    const result=await readStockRepeat(current,file);
    if(ticket.current===id)setState({origin:current,result});
  }
  const label=t("选择第二份报告","Choose second report","選擇第二份報告","두 번째 보고서 선택","2 件目を選択");
  return <div className={pane.flow}>
    <p>{t("上方为第一轮，新选文件为第二轮。请确认两轮 A、B 各自使用相同模型、量化与设备。报告无法验证这些条件或制品身份。",
      "The report above is run 1. Choose run 2 below. Check that each side kept its model, quantization and device. These reports cannot verify the setup or artifacts.",
      "上方為第一輪，新選檔案為第二輪。請確認兩輪 A、B 各自使用相同模型、量化與裝置。報告無法驗證這些條件或模型檔案身分。",
      "위 보고서가 1차, 새 파일이 2차입니다. 각 측의 모델, 양자화, 장치가 같은지 확인하세요. 보고서로는 설정이나 모델 파일의 동일성을 확인할 수 없습니다.",
      "上が 1 回目、次に選ぶファイルが 2 回目です。各側でモデル、量子化、端末が同じかご確認ください。レポートだけでは条件やモデルファイルの同一性を検証できません。")}</p>
    <div className={pane.bar}>
      <button type="button" className="analysis-action" data-repeat-open="" ref={trigger} onClick={()=>picker.current?.click()}>{label}</button>
      <input hidden type="file" ref={picker} data-repeat-file="" accept=".json,application/json" aria-label={label} onChange={e=>{
        const file=e.currentTarget.files?.[0];
        e.currentTarget.value="";
        if(file)void read(file);
      }}/>
      {(reading||result)&&<button type="button" className="analysis-action" data-repeat-clear="" onClick={clear}>
        {reading?t("取消","Cancel","取消","취소","キャンセル"):t("移除第二份","Remove second report","移除第二份","두 번째 제거","2 件目を外す")}
      </button>}
    </div>
    {reading&&<p role="status">{t("正在本机读取…","Reading locally…","正在本機讀取…","로컬에서 읽는 중…","端末で読み込み中…")}</p>}
    {result?.issues&&<div role="alert">{result.issues.map(k=><div key={k} data-repeat-error={k}>{errors[k]}</div>)}</div>}
    {result?.review&&<StockRepeatReview data={result.review}/>}
  </div>;
}
