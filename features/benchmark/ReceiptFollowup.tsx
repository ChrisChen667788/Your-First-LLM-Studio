"use client";

import { useMemo,useReducer,useRef,useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { ExtractionPolicy } from "./extraction-probe";
import type { ReceiptComparison } from "./receipt-comparison";
import {
  followupCandidates,followupGroups,initialPlan,inspectStep,previewSteps,readReceiptPlan,receiptFollowupBytes,
  receiptPlan,stepKey,updateFollowup,type ReceiptStep,
} from "./receipt-followup";
import { useWords } from "./ReceiptLabels";
import pane from "./DeviceInsight.module.css";
import css from "./ProbeChecklist.module.css";
import layout from "./receipt-followup.module.css";

type Props={data:ReceiptComparison;policy:ExtractionPolicy;locate:(slot:number)=>void};
type Filter="all"|"plan"|typeof followupGroups[number];
function useLabels() {
  const t=useInterfaceText();
  return {
    complete:t("收到完整回复","Complete reply","收到完整回覆","완전한 응답","完全な応答"),
    object:t("对象无重复键","Object with unique keys","物件無重複鍵","중복 키 없는 객체","キー重複のないオブジェクト"),
    extra:t("无多余字段","No extra fields","無額外欄位","추가 필드 없음","余分な項目なし"),
    field:t("字段","Field","欄位","필드","項目"),
    unknown:t("证据不足","Uncertain","證據不足","근거 부족","証拠不足"),
    both:t("两次均通过","Passed twice","兩次皆通過","두 번 통과","2回とも合格"),
    persistent:t("两次均失败","Failed twice","兩次皆失敗","두 번 실패","2回とも不合格"),
    fixed:t("B 已恢复","Recovered in B","B 已恢復","B에서 복구","Bで回復"),
    returned:t("B 复发","Regressed in B","B 再度失敗","B에서 재발","Bで再発"),
    pass:t("通过","Pass","通過","통과","合格"),
    fail:t("失败","Fail","失敗","실패","不合格"),
    all:t("候选和已选","Candidates and selected","候選與已選","후보와 선택 항목","候補と選択済み"),
    plan:t("只看已选","Selected only","只看已選","선택 항목만","選択済みのみ"),
  };
}

export function ReceiptFollowup({data,policy,locate}:Props) {
  const t=useInterfaceText(),w=useWords(),labels=useLabels();
  const [state,dispatch]=useReducer(updateFollowup,initialPlan);
  const [savedError,markError]=useState(false);
  const [filter,choose]=useState<Filter>("all");
  const {steps,pending,undo}=state;
  const seq=useRef(0);
  const input=useRef<HTMLInputElement>(null);
  const rounds=data.slots.length/8;
  const candidates=useMemo(()=>followupCandidates(data,policy),[data,policy]);
  const queue=new Set(steps.map(stepKey));
  const known=new Set(candidates.map(stepKey));
  const available=[...candidates,...steps.filter(s=>!known.has(stepKey(s)))];
  const {newItems,overlap}=previewSteps(state);
  const count=(f:Filter)=>f==="all"?available:f==="plan"?steps:steps.filter(s=>inspectStep(data,s).group===f);
  const items=count(filter);
  const checkLabel=(item:ReceiptStep)=>typeof item.check==="number"?labels.field+" #"+item.check:labels[item.check];
  function title(item:ReceiptStep) {
    const row=data.slots[item.slot-1];
    return w.round+" "+row.round+" · "+w.task+" #"+row.task+" · "+w[row.arm]+" · "+checkLabel(item);
  }
  function detail(item:ReceiptStep) {
    const {A,B,group}=inspectStep(data,item);
    return <span className="block" data-step-status={group}>A {labels[A]} → B {labels[B]} · {labels[group]}</span>;
  }
  async function read(file:File) {
    const ticket=++seq.current;
    dispatch({type:"start",ticket});
    markError(false);
    try {
      if(!file.size || file.size>receiptFollowupBytes) throw Error();
      const text=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
      dispatch({type:"read",ticket,steps:readReceiptPlan(text,rounds,policy)});
    } catch {dispatch({type:"read",ticket});}
  }
  function finish(type:"merge"|"cancel"|"undo"|"clear") {
    dispatch({type});markError(false);
    if(type!=="cancel") choose(type==="merge"?"plan":"all");
    input.current?.focus();
  }
  function save(){
    try {
      const text=JSON.stringify(receiptPlan(rounds,policy,steps));
      const url=URL.createObjectURL(new Blob([text],{type:"application/json"}));
      setTimeout(()=>URL.revokeObjectURL(url),2000);
      const link=document.createElement("a");
      link.download="receipt-followup-"+policy+"-"+rounds+".json";
      link.href=url;link.click();markError(false);
    } catch {markError(true);}
  }
  return <details className={pane.row+" "+css.root} data-receipt-followup="">
    <summary>{t("下次复查哪些问题","Checks for the next run","下次要複查哪些問題","다음 실행에서 재검사","次回確認する問題")} · {w[policy]} · {steps.length}</summary>
    <p>{t("手动勾选这次失败的检查项。下次用同轮数、同规则的一对报告读取计划。只保存位置与判据，不保存答案、模型或得分。更换报告或规则前请先保存。",
      "Select checks that failed. Load the plan next time with two reports using the same rounds and policy. Only positions and rules are saved. Save before changing reports or policy.",
      "手動勾選本次失敗的項目。下次用相同輪數、相同規則的一對報告讀取計畫。只儲存位置與判準，不儲存答案、模型或分數。更換報告或規則前請先儲存。",
      "실패한 항목을 선택하세요. 다음에 같은 회차와 규칙의 두 보고서로 계획을 엽니다. 위치와 기준만 저장합니다. 보고서나 규칙을 바꾸기 전에 저장하세요.",
      "失敗した検査を選び、次回は同じ周回数・規則のレポート2件で計画を読み込みます。位置と判定基準だけを保存します。レポートや規則の変更前に保存してください。")}</p>
    <div className={pane.flex}>
      <label className={"analysis-action "+css.import}>
        {t("读取复测计划","Load retest plan","讀取複測計畫","재검사 계획 열기","再テスト計画を読込")}
        <input data-plan-input="" type="file" ref={input} className="sr-only" accept=".json,application/json" onChange={e=>{
          const selected=e.target.files?.[0];e.target.value="";if(selected) void read(selected);
        }}/>
      </label>
      <button type="button" className="analysis-action" data-plan-save="" disabled={!steps.length} onClick={save}>
        {t("保存所选","Save selected","儲存所選","선택 저장","選択を保存")} · {steps.length}</button>
      {!!undo.length && <button type="button" className="analysis-action" data-plan-undo="" onClick={()=>finish("undo")}>
        {t("撤销上次合并","Undo last merge","復原上次合併","마지막 병합 취소","前回の統合を戻す")} · {undo.length}</button>}
      {(!!steps.length||pending) && <button type="button" className="analysis-action" data-plan-clear="" onClick={()=>finish("clear")}>
        {t("清空计划","Clear plan","清空計畫","계획 지우기","計画を消去")}</button>}
    </div>
    {savedError && <p role="alert">{t("无法保存计划。","Could not save the plan.","無法儲存計畫。","계획 저장 실패.","計画を保存できません。")}</p>}
    {pending && <div className={css.preview} data-plan-preview="">
      {pending.error?<span role="alert">{t("请检查文件版本、轮数和严格或宽松规则。计划仅限 8 KiB 以内的原始 JSON。",
        "Check the version, rounds and strict or relaxed policy. Choose an original JSON plan up to 8 KiB.",
        "請確認檔案版本、輪數及嚴格或寬鬆規則。請用 8 KiB 以內的原始 JSON 計畫。",
        "버전, 회차와 규칙을 확인하고 8 KiB 이하의 원본 JSON 계획을 선택하세요.",
        "版・周回数・厳格または緩和規則を確認し、8 KiB 以下の元の JSON 計画を選んでください。")}</span> :
        pending.steps ? <>
          <strong role="status">{t("新增 / 重复","New / Already selected","新增 / 重複","추가 / 중복","新規 / 選択済み")} · {newItems.length} / {overlap.length}</strong>
          <div className={layout.preview} tabIndex={0} role="region"
            aria-label={t("导入预览","Import preview","匯入預覽","가져오기 미리보기","読込プレビュー")}>
            {pending.steps.map(item=><div key={stepKey(item)} data-plan-incoming={stepKey(item)}>
              <strong>{queue.has(stepKey(item))?"✓ ":"+ "}{title(item)}</strong>
              {detail(item)}
            </div>)}
          </div>
          {!!newItems.length && <button type="button" className="analysis-action" data-plan-merge="" onClick={()=>finish("merge")}>
            {t("确认合并新增项","Confirm additions","確認合併新增項","추가 확인","追加を確定")} · {newItems.length}</button>}
        </> : <span role="status">{t("正在核对…","Checking…","正在核對…","확인 중…","照合中…")}</span>}
      <button type="button" className="analysis-action" data-plan-cancel="" onClick={()=>finish("cancel")}>
        {t("取消","Cancel","取消","취소","キャンセル")}</button>
    </div>}
    <p className={css.note}>{t("每项单独判断。完整回复仍可能不是有效对象。可选字段一旦省略，或无法核对某字段，就不认定该字段已修复。结果只来自当前 A、B。",
      "Checks are independent. A complete reply may be invalid. Omitted or unreadable fields cannot show recovery. Results use the current A and B only.",
      "各項獨立判斷。完整回覆仍可能無效。省略選填欄位或無法核對時，不認定該欄已修復。僅取目前 A、B 結果。",
      "항목은 독립적으로 판정합니다. 완전한 응답도 무효일 수 있습니다. 생략 또는 확인 불가 필드는 복구로 보지 않습니다. 현재 A와 B만 사용합니다.",
      "各検査を独立に判定します。完全な応答でも無効な場合があります。省略・確認不能な項目は回復に含めません。現在の A と B の結果のみです。")}</p>
    <div className={pane.box}>
      <label>{t("候选项与已选项复查","Candidates and plan review","候選與已選項複核","후보 및 계획 검토","候補と選択項目の確認")}
        <select data-plan-filter="" value={filter} onChange={e=>choose(e.target.value as Filter)}>
          {(["all","plan",...followupGroups] as const).map(k=><option key={k} value={k}>{k!=="all"&&k!=="plan"&&"✓ "}{labels[k]} · {count(k).length}</option>)}
        </select>
      </label>
      <span role="status">{labels[filter]} · {items.length}</span>
    </div>
    {!items.length && <p>{t("没有匹配项。可读取旧计划，或切换筛选。","No matches. Load an earlier plan or change the filter.",
      "沒有相符項目，請讀取舊計畫或切換篩選。","해당 항목이 없습니다. 기존 계획을 열거나 필터를 바꾸세요.","該当なし。以前の計画を読み込むか絞り込みを変更してください。")}</p>}
    <div className={css.rows}>
      {items.map(item=>{
        const id=stepKey(item),selected=queue.has(id);
        return <div className={css.line} key={id} data-plan-step={id}>
          <label className={layout.item}>
            <input type="checkbox" checked={selected} onChange={()=>{
              dispatch({type:"toggle",item});markError(false);
              if(selected && (filter!=="all" || !known.has(id))) input.current?.focus();
            }}/>
            <span><strong>{title(item)}</strong>{detail(item)}</span>
          </label>
          <button type="button" className="analysis-action" data-plan-locate="" onClick={()=>locate(item.slot)}>
            {t("查看请求","View request","查看請求","요청 보기","要求を表示")} #{item.slot}</button>
        </div>;
      })}
    </div>
  </details>;
}
