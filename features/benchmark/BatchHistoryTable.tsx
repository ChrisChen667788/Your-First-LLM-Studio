import { useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { usePersonalJsonText } from "./personal-json-text";
import {
  compareBatchHistory,historyKeys,historyValue,legacySchema,type BatchReference,type History,type HistoryKey,
} from "./batch-history";
import css from "./DecisionSummary.module.css";
import layout from "./PersonalJsonCheck.module.css";
import pane from "./DecisionReturn.module.css";

function useLabels():Record<HistoryKey,string> {
  const t=useInterfaceText(),words=usePersonalJsonText();
  return {
    expected:t("全部期望行","All expected lines","全部預期行","전체 기대 행","期待行の総数"),
    observed:t("全部输出行","All output lines","全部輸出行","전체 출력 행","出力行の総数"),
    matched:t("编号唯一配对","Unique pairs","編號唯一配對","고유 ID 쌍","ID が一意の組"),
    reviewed:t("可核对","Checked","可核對","검사 가능","照合可能"),
    baselinePassed:t("默认通过","Default passes","預設通過","기본 통과","標準で合格"),
    baselineFailed:t("默认失败","Default failures","預設失敗","기본 실패","標準で不合格"),
    trialPassed:t("试算通过","Trial passes","試算通過","시험 통과","試算で合格"),
    trialFailed:t("试算失败","Trial failures","試算失敗","시험 실패","試算で不合格"),
    gained:t("试算转为通过","Fail → pass","試算轉為通過","실패 → 통과","不合格 → 合格"),
    lost:t("试算转为失败","Pass → fail","試算轉為失敗","통과 → 실패","合格 → 不合格"),
    missing:t("缺少输出","Missing reply","缺少輸出","응답 누락","回答なし"),
    partial:t("只有片段","Partial reply","只有片段","부분 응답","一部のみ"),
    error:t("请求失败","Request errors","請求失敗","요청 실패","要求エラー"),
    expectedDuplicate:t("期望行 · 编号冲突","Expected · ID conflict","預期行 · 編號衝突","기대 · ID 충돌","期待値 · ID 競合"),
    expectedInvalid:t("期望行 · 输入无效","Invalid expected lines","預期行 · 輸入無效","잘못된 기대 행","無効な期待行"),
    linkedInvalidExpected:t("其中已配对","Of these, paired","其中已配對","이 중 연결됨","うち対応あり"),
    replyInvalid:t("已配对 · 输出无效","Paired · invalid reply","已配對 · 輸出無效","연결 · 잘못된 출력","対応あり · 無効な出力"),
    extra:t("未配对 · 多余输出","Unpaired · extra","未配對 · 多餘輸出","미연결 · 추가 출력","対応なし · 余分な出力"),
    orphanDuplicate:t("未配对 · 编号冲突","Unpaired · ID conflict","未配對 · 編號衝突","미연결 · ID 충돌","対応なし · ID 競合"),
    orphanInvalid:t("未配对 · 输入无效","Unpaired · invalid","未配對 · 輸入無效","미연결 · 입력 오류","対応なし · 無効な行"),
    duplicate:t("两侧合计 · 编号冲突","ID conflicts on both sides","兩側合計 · 編號衝突","양쪽 ID 충돌 합계","両側の ID 競合合計"),
    invalid:t("两侧合计 · 无效记录","Invalid records on both sides","兩側合計 · 無效記錄","양쪽 오류 합계","両側の無効な記録合計"),
    ...words.policy,
  };
}

export function BatchHistoryTable({current,reference}:{current:History;reference?:BatchReference}) {
  const t=useInterfaceText(),labels=useLabels();
  const [changesOnly,filter]=useState(false);
  const comparison=reference && compareBatchHistory(current,reference);
  const keys=comparison&&changesOnly?comparison.changed:historyKeys;
  const display=(v:boolean|number|undefined)=>v===undefined?"—":typeof v==="number"?v:
    v?t("开","On","開","켜짐","オン"):t("关","Off","關","꺼짐","オフ");
  return <div className={css.preview}>
    {comparison && reference && <>
      <div role="status" className={pane.highlight} data-history-compare="">
        <strong>{t("可比项中的差异","Differences in shared fields","可比項目中的差異","공통 항목 차이","共通項目の差異")} · {comparison.changed.length}</strong>
        {(comparison.differentDenominator||comparison.differentCoverage)&&<div data-history-coverage="">
          {t("期望行数或可核对数不同。请先查看缺答和无效行。","Different batch size or coverage. Check missing and invalid lines first.",
            "預期行數或可核對數不同。請先查看缺答和無效行。","기대 행 수나 검사 수가 다릅니다. 누락과 오류를 먼저 확인하세요.","期待行数または照合可能な件数が異なります。欠落や無効な行を先に確認してください。")}
        </div>}
        {comparison.changedRules===null?<div data-history-legacy="">
          {t("v1 未记录规则和两侧明细，缺项用横线标出，不计为差异。","v1 omits rules and per-side details. Dashes mark unavailable fields, excluded from differences.",
            "v1 未記錄規則和兩側明細，缺項用橫線標示，不計為差異。","v1에는 규칙과 양쪽 세부 정보가 없습니다. 대시는 비교에서 제외됩니다.","v1 にルールと両側の内訳はありません。横線の項目は比較対象外です。")}
        </div>:<div data-history-rule-count="">{t("试算规则差异","Trial rule differences","試算規則差異","시험 규칙 차이","試算ルールの差異")} · {comparison.changedRules.length}</div>}
        <div>{t("计数相同也无法确认题目或模型相同。","Counts cannot establish that tasks or models match.",
          "計數相同也無法確認題目或模型相同。","집계만으로 문항이나 모델이 같은지 확인할 수 없습니다.","件数が同じでも問題やモデルが同じとは限りません。")}</div>
      </div>
      <label className={layout.show}><input type="checkbox" checked={changesOnly} data-history-differences=""
        onChange={e=>filter(e.target.checked)}/>{t("只看不同项","Only differences","只看不同項目","차이만 보기","差異のみ表示")}</label>
    </>}
    {keys.length>0 && <table>
      <caption>{t("本批计数与试算规则","Batch totals and trial rules","本批計數與試算規則","이번 집계와 시험 규칙","今回の集計と試算ルール")}</caption>
      <thead><tr>
        <th scope="col">{t("项目","Field","項目","항목","項目")}</th>
        <th scope="col">{t("本批","Current","本批","현재","今回")} · v2</th>
        {reference&&<th scope="col">{t("参考","Reference","參考","참조","参照")} · {reference.schema===legacySchema?"v1":"v2"}</th>}
      </tr></thead>
      <tbody>{keys.map(k=>{
        const changed=comparison?.changed.includes(k);
        return <tr key={k} data-history-row={k} data-changed={!!changed}>
          <th scope="row">{labels[k]}{changed&&<span className={css.diff}> · {t("不同","Differs","不同","다름","差異")}</span>}</th>
          <td>{display(current[k])}</td>
          {reference&&<td>{display(historyValue(reference,k))}</td>}
        </tr>;
      })}</tbody>
    </table>}
  </div>;
}
