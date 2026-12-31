"use client";

import {useInterfaceText} from "@/components/layout/LocaleProvider";
import {usePersonalJsonText} from "./personal-json-text";
import {useStockFailureLabels} from "./useStockFailureLabels";
import {groupStockErrors,type ErrorRun} from "./stock-error-history";
import {canDiagnose,type DiagnoseAction} from "./stock-diagnostic";
import type {StockSide} from "./inventory";
import {StockReplyDetail} from "./StockReplyDetail";
import pane from "./DecisionReturn.module.css";
import css from "./InventorySetup.module.css";

type ActionProps={
  onDiagnose?:DiagnoseAction;
  report:ErrorRun["report"];side:StockSide;slot:number;
  observation?:ErrorRun["observation"];
  from:"history"|"correction"|"observation";round?:string;
};

export function StockDiagnoseButton({onDiagnose,report,side,slot,from,round,observation}:ActionProps){
  const t=useInterfaceText();
  if(!onDiagnose||!canDiagnose(report,side,slot))return null;
  const label=t("单题复现","Reproduce task","單題重現","한 문항 재현","1 問を再現");
  const stage=round??("slots" in report?t("补测","Retry","補測","재검사","再試行"):t("初测","Initial","初測","초기 검사","初回"));
  const order=report.order==="AB"?"A → B":"B → A";
  const context=stage+" · "+order;
  return <button type="button" className="analysis-action" data-diagnose-from={from}
    data-diagnose-task={side+"-"+slot} data-diagnose-order={report.order}
    aria-label={label+" · "+context+" · #"+slot+" · "+side}
    aria-haspopup="dialog" onClick={e=>onDiagnose(report,side,slot,e.currentTarget,observation?.[side].rows.find(r=>r.slot===slot))}>
    {label}{round&&" · "+context}
  </button>;
}

export function StockErrorHistory({runs,pending,onDiagnose}:{runs:ErrorRun[];pending?:boolean;onDiagnose?:DiagnoseAction}){
  const t=useInterfaceText(),statuses=useStockFailureLabels(),{field}=usePersonalJsonText();
  const labels={
    ...statuses,
    sku:t("货号","SKU","貨號","품번","品番"),
    units:t("数量","Quantity","數量","수량","数量"),
    extra:field.extra,
    shape:t("最外层类型错误","Unexpected root type","最外層類型錯誤","최상위 유형 오류","最上位の型が不正"),
    gap:t("无法判分","Unscorable","無法評分","채점 불가","採点不可"),
  };
  const issues={...field,leading:t("丢失前导零","Lost leading zeros","遺失前導零","앞자리 0 누락","先頭のゼロ欠落")};
  if(runs.length<2)return null;
  const groups=groupStockErrors(runs);
  if(!groups.length)return null;
  const retry=runs.some(v=>"slots" in v.report);
  const names=runs.map(({attempt},i)=>retry?i===0?t("初测","Initial","初測","초기 검사","初回"):
    t("补测","Retry","補測","재검사","再試行")+" "+(attempt??i):
    t("第","Run","第","실행","第")+" "+(i+1)+t(" 轮",""," 輪",""," 回"));
  const list=(a:number[])=>a.map(i=>names[i]).join(" · ");
  // Several field errors can share the same failing answer. Offer one
  // reproduction for that answer and preserve its own run's request order.
  const offered=new Set<string>();
  return <details hidden={pending} className={css.cross+" "+pane.panel} data-error-history={retry?"retry":"full"}>
    <summary>{t("按题查看重复错误与通过记录","Recurring errors and passes by task","依題查看重複錯誤與通過紀錄",
      "문항별 반복 오류 및 통과 기록","問題ごとの再発と合格の記録")} · {groups.length}</summary>
    <div className={pane.flow}>
      <p>{t("按导入顺序列出相同侧别、题号和错误类型。未测题不计入。通过记录仅指该侧该题，不能证明问题已经修复。",
        "Grouped by side, task and issue in import order. Untested tasks are excluded. A pass on one side does not prove a lasting fix.",
        "依匯入順序列出同側、同題和同類錯誤。未測題不計入。通過僅指該側該題，無法證明問題已修復。",
        "가져온 순서대로 같은 쪽과 문항의 오류를 유형별로 묶습니다. 미검사 항목은 제외합니다. 한쪽의 통과만으로 해결을 확정할 수 없습니다.",
        "読込順に同じ側・問題・エラーの種類で集計します。未実施は除外し、片側の合格だけでは修正を確定できません。")}</p>
      {retry&&<p>{t("补测沿用初测题目，仅供复查，不增加独立轮次或分数。请另行核对配置。",
        "Retries reuse the initial tasks. They add no independent runs or points. Verify settings separately.",
        "補測沿用初測題目，僅供複查，不增加獨立輪次或分數。請另行核對設定。",
        "재검사는 같은 문항을 사용하므로 독립 실행이나 점수에 더하지 않습니다. 설정은 별도로 확인하세요.",
        "再試行は同じ問題を使用します。独立した実行や得点には加えません。設定は別途確認してください。")}</p>}
      {groups.map(({side,slot,category,fieldIssue,reply,rounds,passes})=>{
        const first=rounds[0],target=[first,side,slot].join("-");
        const offer=!offered.has(target);
        offered.add(target);
        return <div key={[target,category,fieldIssue,reply?.finish,reply?.body,reply?.format].join(":")}
          className={pane.card} data-error-group={side+"-"+slot} data-error-category={category}
          data-error-format={reply?.format} data-error-rounds={rounds.length}>
          <div className={pane.bar}>
            <strong>{side} · #{slot} · {labels[category]}{fieldIssue&&" · "+issues[fieldIssue]}</strong>
            <span>{t("出现次数","Occurrences","出現次數","발생 횟수","発生回数")} {rounds.length}</span>
          </div>
          {reply?<StockReplyDetail reply={reply}/>:category==="format"&&
            <p>{t("缺少详细记录，无法确认具体原因。","No detailed record. The cause is unknown.",
              "缺少詳細紀錄，無法確認具體原因。","세부 기록이 없어 원인을 알 수 없습니다.","詳細な記録がなく、原因は不明です。")}</p>}
          <div className={pane.bar}>
            <span>{list(rounds)}</span>
            {offer&&!pending&&<StockDiagnoseButton from="history" onDiagnose={onDiagnose} report={runs[first].report}
              side={side} slot={slot} round={names[first]} observation={runs[first].observation}/>}
          </div>
          {!!passes.length&&<div data-error-passes={side+"-"+slot}>
            <strong>{t("该题通过","Task passed","該題通過","문항 통과","この問題に合格")}</strong> · {list(passes)}
          </div>}
        </div>;
      })}
    </div>
  </details>;
}
