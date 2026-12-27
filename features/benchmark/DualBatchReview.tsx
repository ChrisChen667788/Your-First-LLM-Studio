import { useMemo, useRef, useState } from "react";
import {useFocusAfterAction} from "./useFocusAfterAction";
import { DualDecision } from "./DualDecision";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { usePersonalJsonText } from "./personal-json-text";
import { switches } from "./personal-json-check";
import { displayLocalPath, type SourceSpan } from "./personal-json-document";
import { changes,compareDual,differences,dualSummary,dualView,filters,initialTrial,restoreTrial,reviseTrial,
  type DualFilter,type DualInput,type DualSide } from "./dual-batch";
import layout from "./PersonalJsonCheck.module.css";
import pane from "./DeviceInsight.module.css";
import css from "./DualBatchReview.module.css";

const arms=["A","B"] as const;
const sides={A:"observed",B:"candidate"} as const;
type Props={pairs:DualInput;locate:(side:DualSide,span:SourceSpan)=>void};

export function DualBatchReview({pairs,locate}:Props) {
  const t=useInterfaceText(),words=usePersonalJsonText();
  const [state,setState]=useState(initialTrial);
  const [paths,reveal]=useState(false);
  const [failed,fail]=useState(false);
  const selectedRow=useRef<HTMLDivElement>(null);
  const focusOutput=useFocusAfterAction(selectedRow);
  const {rule,index,filter}=state;
  const review=useMemo(()=>compareDual(pairs,rule),[pairs,rule]);
  const summary=dualSummary(review);
  const rows=dualView(review,filter),item=rows[index];
  const fields=item?differences(item):[];
  const labels={
    all:t("全部","All","全部","전체","すべて"),
    regression:t("新增失败","Regressed","新增失敗","새 실패","新たに失敗"),
    recovery:t("已恢复","Recovered","已恢復","복구","回復"),
    persistent:t("两次未通过","Failed twice","兩次未通過","두 번 실패","両方不合格"),
    passed:t("两次通过","Passed twice","兩次通過","두 번 통과","両方合格"),
    gap:t("证据不足","Inconclusive","證據不足","근거 부족","判定保留"),
    changed:t("规则影响判定","Rule changed result","規則影響判定","규칙으로 변경","ルールで判定変更"),
  };
  const status={
    pass:words.verdict.pass,fail:words.verdict.fail,
    missing:t("缺答","Missing","缺答","미응답","回答なし"),
    invalid:t("输入无效","Invalid input","輸入無效","입력 오류","入力エラー"),
    duplicate:t("编号冲突","Duplicate ID","編號衝突","ID 중복","ID 重複"),
    partial:t("回答不完整","Partial reply","回答不完整","부분 응답","回答が未完了"),
    error:t("请求失败","Request error","請求失敗","요청 실패","要求エラー"),
    extra:t("多余回答","Extra reply","多餘回答","추가 응답","余分な回答"),
  };
  const faults={...words.issue,
    id:t("请检查编号","Check ID","請檢查編號","ID 확인","ID を確認"),
    envelope:t("请检查字段","Check fields","請檢查欄位","필드 확인","項目を確認"),
    status:t("请检查状态","Check status","請檢查狀態","상태 확인","状態を確認"),
  };
  const rowTitle=t("期望行","Reference row","預期行","기대 행","期待値の行");
  const unpaired=t("未配对的输出","Unpaired outputs","未配對的輸出","연결되지 않은 출력","未対応の出力");
  const selectLine=t("选中原行","Select line","選取原行","원문 행 선택","元の行を選択");
  const comparable=t("可对照","Comparable","可對照","비교 가능","比較可能");
  function move(i:number){setState({...state,index:i});}
  function save() {
    try {
      const url=URL.createObjectURL(new Blob([JSON.stringify(summary)],{type:"application/json"}));
      setTimeout(()=>URL.revokeObjectURL(url),1500);
      const link=document.createElement("a");
      link.href=url;
      link.download="dual-json-counts.json";
      link.click();
      fail(false);
    } catch {fail(true);}
  }
  return <div className={layout.results+" "+css.scope} data-dual-results="">
    <div role="status">
      <div className={layout.scores}>
        <div>{comparable}<strong data-dual-comparable="">{summary.comparable} / {summary.expected}</strong></div>
        {(["regression","recovery","gap"] as const).map(k=>
          <div key={k}>{labels[k]}<strong data-dual-count={k}>{summary.trial[k]}</strong></div>)}
      </div>
      <table className={css.table}>
        <caption>{t("通过数 / 全部期望行","Passed / all reference rows","通過數 / 全部預期行","통과 / 전체 기대 행","合格 / 期待値の全行")}</caption>
        <thead><tr><th scope="col">{words.observed}</th><th scope="col">{words.base}</th><th scope="col">{words.trial}</th></tr></thead>
        <tbody>{arms.map(k=><tr key={k}><th scope="row">{k}</th>
          <td data-dual-base={k}>{summary.base[k]} / {summary.expected}</td>
          <td data-dual-trial={k}>{summary.trial[k]} / {summary.expected}</td></tr>)}</tbody>
      </table>
      <p>{t("按试算规则统计 A 到 B 的变化。任一侧缺少有效回答时，不计为恢复或新增失败。",
        "Changes from A to B use the trial rules. Missing or invalid replies cannot count as a recovery or regression.",
        "按試算規則統計 A 到 B 的變化。任一側缺少有效回答時，不計為恢復或新增失敗。",
        "시험 규칙으로 A와 B의 변화를 집계합니다. 답변 누락과 오류는 복구나 새 실패로 집계하지 않습니다.",
        "試算ルールで A から B への変化を集計します。欠損や無効な回答を回復や新しい失敗に含めません。")}</p>
    </div>
    {arms.some(k=>review.unpaired[k].length>0) && <details className={pane.row} data-dual-unpaired="">
      <summary>{unpaired} · A {review.unpaired.A.length} / B {review.unpaired.B.length}</summary>
      <div className={css.scroll} tabIndex={0} role="group" aria-label={unpaired}>
        {arms.map(k=>review.unpaired[k].map(r=>r.observed && <button type="button" className="analysis-action"
          key={k+r.observed.line} onClick={()=>locate(sides[k],r.observed!)}>
          {selectLine} · {k} #{r.observed.line} · {status[r.status]}
        </button>))}
      </div>
    </details>}
    <fieldset className={layout.rules}>
      <legend>{t("A、B 共用试算规则","Trial rules for both outputs","A、B 共用試算規則","공통 시험 규칙","A・B 共通の試算ルール")}</legend>
      {switches.map(k=><label key={k}>
        <input type="checkbox" data-dual-rule={k} checked={rule[k]} onChange={e=>{
          setState(reviseTrial(state,{...rule,[k]:e.target.checked}));
        }}/>{words.policy[k]}
      </label>)}
      <button type="button" className="analysis-action" data-dual-undo="" disabled={!state.origin}
        onClick={()=>setState(restoreTrial(state))}>
        {t("撤销试算并回到原行","Undo trial and return to row","復原試算並回到原行","시험 취소 후 이전 행으로","試算を取り消し元の行へ")}
      </button>
    </fieldset>
    <div className={pane.box}>
      <label>{t("查看变化","Show","檢視變化","변경 보기","表示")}
        <select data-dual-filter="" value={filter}
          onChange={e=>setState({...state,index:0,filter:e.target.value as DualFilter})}>
          {filters.map(k=><option key={k} value={k}>{labels[k]} · {dualView(review,k).length}</option>)}
        </select>
      </label>
      <label>{rowTitle}
        <select data-dual-jump="" value={index} disabled={!rows.length} onChange={e=>move(Number(e.target.value))}>
          {rows.length?rows.map((r,i)=><option key={r.expected.line} value={i}>#{r.expected.line} · {labels[r.trial]}</option>):<option value={0}>—</option>}
        </select>
      </label>
    </div>
    <div className={layout.review}>
      <div className={pane.flex}>
        <button type="button" className="analysis-action" data-dual-prev="" disabled={!index} onClick={()=>move(index-1)}>
          {t("上一行","Previous","上一行","이전","前へ")}
        </button>
        <span>{rows.length?index+1:0} / {rows.length}</span>
        <button type="button" className="analysis-action" data-dual-next="" disabled={index+1>=rows.length} onClick={()=>move(index+1)}>
          {t("下一行","Next","下一行","다음","次へ")}
        </button>
      </div>
      {!item?<p role="status">{t("没有匹配行。","No matching rows.","沒有相符的行。","일치하는 행이 없습니다.","該当する行はありません。")}</p>:
      <>
        <div role="status" ref={selectedRow} tabIndex={-1} data-dual-status={item.trial}>
          <strong>{rowTitle} #{item.expected.line} · {labels[item.base]} → {labels[item.trial]}</strong>
          {arms.map(k=>{
            const r=item[k];
            return <div data-dual-side={k} key={k}>
              {k} · {r.result?words.verdict[r.result.base]+" → "+words.verdict[r.result.trial]:status[r.status]}
              {r.fault && r.side && " · "+words[r.side]+" · "+faults[r.fault]}
            </div>;
          })}
        </div>
        <div className={pane.flex}>
          <button type="button" className="analysis-action" data-dual-locate="expected" onClick={()=>locate("expected",item.expected)}>
            {selectLine} · {rowTitle} #{item.expected.line}
          </button>
          {arms.map(k=>{
            const line=item[k].observed;
            return line && <button type="button" className="analysis-action" key={k} data-dual-locate={k} onClick={()=>locate(sides[k],line)}>
              {selectLine} · {k} #{line.line}
            </button>;
          })}
        </div>
        {!!fields.length && <>
          <label className={layout.show}>
            <input type="checkbox" data-dual-paths="" checked={paths} onChange={e=>reveal(e.target.checked)}/>
            {t("显示本地字段路径","Show field paths","顯示本機欄位路徑","필드 경로 표시","項目パスを表示")}
          </label>
          <div key={item.expected.line} className={css.scroll} role="group" tabIndex={0} aria-label={words.views.differences}>
            {fields.map(f=><div key={f.index} data-dual-field={f.index}>
              <strong>#{f.index}</strong>{paths && <bdi dir="ltr" className={layout.path}> {displayLocalPath(f.path)}</bdi>}
              {arms.map(k=>{
                const c=f[k];
                return <div key={k}>{k} · {c?words.field[c.issue]:"—"}{c && " · "+words.verdict[c.base?"pass":"fail"]+" → "+words.verdict[c.trial?"pass":"fail"]}</div>;
              })}
            </div>)}
          </div>
        </>}
      </>}
    </div>
    <DualDecision review={review} visible={rows} jump={line=>{
      setState({...state,filter:"all",index:line-1});
      focusOutput();
    }}/>
    <details className={pane.row} data-dual-preview="">
      <summary>{t("预览并下载全批计数","Preview and download full counts","預覽並下載整批計數","전체 집계 미리보기 및 다운로드","全件集計の確認と保存")}</summary>
      <p>{t("仅含汇总计数。小样本仍可能被识别。","Counts only. Small samples may be recognizable.","只含彙總計數。小樣本仍可能被識別。","집계만 포함합니다. 표본이 적으면 식별될 수 있습니다.","集計値のみです。少数のデータは特定される場合があります。")}</p>
      <div>{rowTitle} · {summary.expected}　{comparable} · {summary.comparable}　{labels.changed} · {summary.changed}</div>
      <table className={css.table}>
        <caption>{summary.schema}</caption>
        <thead><tr><th scope="col">{t("计数","Count","計數","집계","件数")}</th><th scope="col">{words.base}</th><th scope="col">{words.trial}</th></tr></thead>
        <tbody>{[...arms,...changes].map(k=><tr key={k}><th scope="row">{k==="A" || k==="B"?k+" · "+status.pass:labels[k]}</th>
          <td>{summary.base[k]}</td><td>{summary.trial[k]}</td></tr>)}</tbody>
      </table>
      <button className="analysis-action" type="button" data-dual-export="" onClick={save}>
        {t("下载计数","Download counts","下載計數","집계 다운로드","集計を保存")}
      </button>
      {failed && <p role="alert">{t("请重试下载。","Retry download.","請重試下載。","다운로드를 다시 시도하세요.","もう一度保存してください。")}</p>}
    </details>
  </div>;
}
