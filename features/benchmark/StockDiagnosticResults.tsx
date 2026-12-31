import {useInterfaceText} from "@/components/layout/LocaleProvider";
import {sides} from "./inventory";
import {usePersonalJsonText} from "./personal-json-text";
import {useStockFailureLabels} from "./useStockFailureLabels";
import {StockReplyDetail} from "./StockReplyDetail";
import type {DiagnosticSummary} from "./stock-diagnostic";
import type {DiagnosticPlan} from "./stock-diagnostic-plan";
import {useDiagnosticText} from "./useDiagnosticText";
import pane from "./DecisionReturn.module.css";

type Outcome=DiagnosticSummary["A"]|DiagnosticPlan["before"]["A"];

export function DiagnosticFinding({item}:{item:Outcome}){
  const t=useInterfaceText(),labels=useStockFailureLabels(),{field}=usePersonalJsonText();
  if(!item)return <span>{t("无可核对答卷","No verified answer","無可核對答卷","확인된 답변 없음","確認済みの回答なし")}</span>;
  if(item.status!=="complete")return <span>{labels[item.status]}</span>;
  if(item.state==="pass")return <strong>{t("通过","Passed","通過","통과","合格")}</strong>;
  const {sku,units,shape,extra}=item.fields;
  const issue={...field,leading:t("丢失前导零","Lost leading zeros","遺失前導零","앞자리 0 누락","先頭のゼロ欠落")};
  const messages=[
    sku&&"sku · "+issue[sku],units&&"units · "+issue[units],extra&&field.extra,
    shape&&t("最外层类型错误","Wrong root type","最外層類型錯誤","최상위 유형 오류","最上位の型が不正"),
  ].filter(Boolean);
  return <span>{messages.join(" / ")||t("无法判分","Unscorable","無法評分","채점 불가","採点不可")}</span>;
}

export function StockDiagnosticResults({plan,result}:{plan:DiagnosticPlan;result:DiagnosticSummary}){
  const t=useInterfaceText(),{stops}=useDiagnosticText();
  return <div className={pane.flow} data-diagnostic-result={result.stop??"done"}>
    <strong role="status">{result.stop?stops[result.stop]:
      t("已完成 2 / 2，复现结束。","2 / 2 complete. Experiment ended.","已完成 2 / 2，重現結束。","2 / 2 완료. 실험이 끝났습니다.","2 / 2 完了。実験を終了しました。")}</strong>
    <div className={pane.matrix}>{sides.map(side=>{
      const item=result[side];
      return <section key={side} data-diagnostic-side={side} data-diagnostic-state={item?.state??"unknown"}
        className={pane.card} aria-label={side+" · #"+plan.slot}>
        <strong>{side} · #{plan.slot}</strong>
        <div>{t("原记录","Original","原紀錄","원본","元の記録")} · <DiagnosticFinding item={plan.before[side]}/></div>
        <div>{t("本次","This run","本次","이번 실행","今回")} · <DiagnosticFinding item={item}/></div>
        {item?.reply&&<StockReplyDetail reply={item.reply}/>}
      </section>;
    })}</div>
    <p>{t("只看本题。原成绩与错误记录保持不变，不会继续跑其他题。",
      "Only this task was selected. Scores and history are unchanged. No other tasks will run.",
      "僅限本題。原成績與錯誤紀錄不變，不會繼續執行其他題。",
      "이 문항만 선택했습니다. 기존 점수와 오류 기록은 그대로 유지되며 다른 문항은 실행하지 않습니다.",
      "対象はこの問題だけです。元の成績と履歴は変わりません。他の問題は実行しません。")}</p>
  </div>;
}
