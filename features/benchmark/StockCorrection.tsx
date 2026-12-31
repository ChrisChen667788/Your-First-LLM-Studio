"use client";

import {useMemo,useRef,useState} from "react";
import {useInterfaceText} from "@/components/layout/LocaleProvider";
import {useDualDecisionText} from "./dual-decision-text";
import {usePersonalJsonText} from "./personal-json-text";
import {markRows,preset,type Decision} from "./dual-decision";
import {sides,type StockReport,type StockSide} from "./inventory";
import {stockCorrection,correctionCounts,type Correction} from "./stock-correction";
import type {StockRetry} from "./inventory-retry";
import type {DiagnoseAction} from "./stock-diagnostic";
import {StockDiagnoseButton} from "./StockErrorHistory";
import {useStockFailureLabels} from "./useStockFailureLabels";
import pane from "./DecisionReturn.module.css";
import style from "./DecisionSummary.module.css";

type Props={report:StockReport;retry?:StockRetry;critical:number[];onCritical:(v:number[])=>void;onDiagnose?:DiagnoseAction};
type Finding=Correction["rows"][number]["A"]["before"];
const stages=["before","after"] as const;
type Stage=typeof stages[number];
const keys=["shape","sku","units","extra"] as const;
const slots=(numbers:number[])=>numbers.map(n=>"#"+n).join(" · ");

// Follow the visible question/side order, then the reference field order.
// A format-only record or missing reply has no reliable field to jump to.
function firstField(result:Correction,stage:Stage){
  for(const row of result.rows){
    for(const side of sides){
      const fields=row[side][stage]?.fields;
      const key=fields&&keys.find(k=>fields[k]);
      if(key)return {slot:row.slot,side,key};
    }
  }
}

function focus(node?:HTMLElement|null){
  node?.focus({preventScroll:true});
  node?.scrollIntoView({block:"center",behavior:"instant"});
}

function useLabels(){
  const t=useInterfaceText(),{field,verdict}=usePersonalJsonText();
  return {
    before:t("初测","Initial","初測","초기 검사","初回"),
    after:t("补测后试算","With retest","補測後試算","재검사 반영","再試行後の試算"),
    retry:t("补测","Retest","補測","재검사","再試行"),
    first:t("定位首个错误字段","Go to first field error","定位第一個錯誤欄位","첫 필드 오류로 이동","最初の項目エラーに移動"),
    back:t("返回定位按钮","Back to jump button","返回定位按鈕","이동 버튼으로 돌아가기","移動ボタンに戻る"),
    unchecked:t("未补测的关键题","Required tasks not retested","未補測的關鍵題","재검사에서 빠진 필수 문항","再試行対象外の必須問題"),
    repeated:t("同一字段仍错","Still wrong","同一欄位仍錯","동일 필드 오류 지속","同じ項目が再び不正解"),
    fields:{sku:t("货号","SKU","貨號","품번","品番"),units:t("数量","Quantity","數量","수량","数量")},
    issues:{...field,leading:t("丢失前导零","Lost leading zeros","遺失前導零","앞자리 0 누락","先頭のゼロ欠落")},
    shape:t("最外层类型错误","Wrong root type","最外層型別錯誤","최상위 유형 오류","最上位の型が不正"),
    pass:verdict.pass,
    gap:t("无法核对","Unverified","無法核對","확인 불가","照合不可"),
  };
}

function Portable({result}:{result:Correction}){
  const [failed,fail]=useState(false);
  const w=useDualDecisionText(),labels=useLabels();
  const counts=correctionCounts(result);
  function save(){
    try{
      const url=URL.createObjectURL(new Blob([JSON.stringify(counts)],{type:"application/json"}));
      setTimeout(()=>URL.revokeObjectURL(url),1500);
      const link=document.createElement("a");
      link.href=url;link.download="stock-correction-counts.json";link.click();
      fail(false);
    }catch{fail(true);}
  }
  return <details className={pane.divider} data-correction-preview="">
    <summary>{w.preview}</summary>
    <div className={pane.flow}>
      <p>{w.privacy}</p>
      <div>{w.count} · {counts.count}　{w.required} · {counts.required}
        {counts.unchecked!==null && <div>{labels.unchecked} · {counts.unchecked}</div>}</div>
      <div className={pane.matrix}>{stages.map(k=>{
        const item=counts[k];
        return item && <div className={pane.card} key={k}>
          <strong>{labels[k]} · {w.verdicts[item.verdict]}</strong>
          <dl className={pane.list}>
            <div><dt>{w.comparable}</dt><dd>{item.comparable}</dd></div>
            {(["A","B","vetoes","keyGaps"] as const).map(key=>
              <div key={key}><dt>{w.entries[key]}</dt><dd>{item[key]}</dd></div>)}
          </dl>
        </div>;
      })}</div>
      <div><button className="analysis-action" type="button" data-correction-download="" onClick={save}>{w.download}</button></div>
      {failed && <p role="alert">{w.retry}</p>}
    </div>
  </details>;
}

export function StockCorrection({report,retry,critical,onCritical,onDiagnose}:Props){
  const t=useInterfaceText(),w=useDualDecisionText(),labels=useLabels();
  const failures=useStockFailureLabels();
  const result=useMemo(()=>stockCorrection(report,critical,retry),[report,critical,retry]);
  const jump=useRef<Partial<Record<Stage,HTMLButtonElement|null>>>({});
  const target=useRef<Partial<Record<Stage,HTMLSpanElement|null>>>({});
  if(!result)return null;
  const first={before:firstField(result,"before"),after:firstField(result,"after")};
  const names={before:labels.before,after:labels.retry};
  const gate=t("关键题要求","Required check","關鍵題要求","필수 조건","必須条件");
  const veto=t("未满足","Unmet","未符合","미충족","未達");
  function condition(d:Decision,slot:number){
    return d.base.keyGaps.includes(slot)?labels.gap:d.base.vetoes.includes(slot)?veto:labels.pass;
  }
  function describe(item:Finding,stage:Stage,slot:number,side:StockSide){
    if(item.state!=="fail")return labels[item.state];
    const start=first[stage];
    return keys.map(key=>{
      const issue=item.fields[key];
      if(!issue)return null;
      const message=key==="shape"?labels.shape:key==="extra"?labels.issues.extra:
        labels.fields[key]+" · "+labels.issues[item.fields[key]!];
      const active=start?.slot===slot&&start.side===side&&start.key===key;
      const context=names[stage]+" · #"+slot+" · "+side;
      return <span className={pane.bar} key={key}>
        <span role="group" aria-label={context+" · "+message} data-correction-field={[stage,slot,side,key].join("-")}
          tabIndex={active?-1:undefined} className={active?style.diff:undefined}
          ref={active?node=>{target.current[stage]=node;}:undefined}>{message}</span>
        {active&&<button type="button" className="analysis-action" data-correction-back={stage}
          aria-label={labels.back+" · "+context} onClick={()=>focus(jump.current[stage])}>{labels.back}</button>}
      </span>;
    });
  }
  return <details className={pane.divider+" "+pane.panel} data-stock-correction="">
    <summary>{t("复查字段和关键题","Review fields and required tasks","複查欄位與關鍵題","필드 및 필수 문항 검토","項目と必須問題の確認")} · {critical.length}</summary>
    <div className={pane.flow}>
      <p>{t("勾选 B 必须答对的题。初测与补测采用同一组关键题。","Mark tasks B must pass. The same selection applies to both results.",
        "勾選 B 必須答對的題目。初測與補測採用同一組關鍵題。","B가 통과해야 할 문항을 선택하세요. 두 결과에 똑같이 적용됩니다.","B が正解すべき問題を選びます。両方の判定に適用されます。")}</p>
      {retry && <p>{t("仅替换本次补测的题，双侧一起替换。缺答按缺证处理，其他题沿用初测。","Replace both sides of each retested task, including gaps. Other tasks keep their initial results.",
        "只替換本次補測的題，兩側一併替換。缺答視為缺證，其餘沿用初測。","재검사 문항은 양쪽 결과를 함께 바꿉니다. 미응답은 근거 부족이며 나머지는 초기 결과를 씁니다.","再試行した問題は両側とも差し替えます。未回答は根拠不足とし、他は初回の結果を使います。")}</p>}
      {(first.before||first.after)&&<div className={pane.bar}>{stages.map(stage=>{
        const item=first[stage];
        return item&&<button type="button" key={stage} className="analysis-action" data-correction-jump={stage}
          ref={node=>{jump.current[stage]=node;}} onClick={()=>focus(target.current[stage])}>
          {names[stage]} · {labels.first} · #{item.slot} {item.side}
        </button>;
      })}</div>}
      <div className={pane.matrix}>{result.rows.map(({slot,A,B})=>
        <div key={slot} className={pane.card} data-correction-slot={slot}>
          <div className={pane.bar}>
            <label><input type="checkbox" data-correction-critical={slot} checked={critical.includes(slot)}
              onChange={()=>onCritical(markRows({selected:critical},[slot],"toggle").selected)}/>
              {w.required} #{slot}</label>
          </div>
          {sides.map(k=>{
            const side=k==="A"?A:B;
            return <div key={k} className={pane.cell} data-correction-side={k}>
              {stages.map(stage=>{
                const item=side[stage];
                const source=stage==="before"?report:retry;
                const status=source?.[k].rows.find(row=>row.slot===slot)?.status;
                return item&&<div key={stage} data-correction-stage={stage} className={pane.bar}>
                  <strong>{k}{side.after&&" · "+names[stage]}</strong>
                  {status&&status!=="complete"?failures[status]:describe(item,stage,slot,k)}
                  {item.state!=="pass"&&status&&source&&<StockDiagnoseButton from="correction"
                    onDiagnose={onDiagnose} report={source} side={k} slot={slot}/>}
                </div>;
              })}
              {!!side.repeated.length && <div className={style.diff} data-correction-repeated={side.repeated.join(",")}>
                {labels.repeated} · {side.repeated.map(key=>labels.fields[key]).join(" / ")}
              </div>}
            </div>;
          })}
          {critical.includes(slot) && <div className={style.diff} data-correction-gate={slot}>
            {gate} · {condition(result.before,slot)}
            {A.after && result.after && <> → {condition(result.after,slot)}</>}
          </div>}
        </div>
      )}</div>
      <div role="status" className={pane.flow}>
        {result.unchecked.length>0 && <strong data-correction-unchecked="">{labels.unchecked} · {slots(result.unchecked)}</strong>}
        <div className={pane.matrix}>{stages.map(k=>{
          const d=result[k];
          if(!d)return null;
          const {base}=d;
          return <div key={k} className={pane.highlight} data-correction-verdict={k} data-verdict={base.verdict}>
            <strong>{labels[k]} · {w.verdicts[base.verdict]}</strong>
            <div>{w.comparable} · {d.comparable} / {d.count}　A {base.A} · B {base.B}</div>
            {!!base.vetoes.length && <div>{w.entries.vetoes} · {slots(base.vetoes)}</div>}
            {!!base.keyGaps.length && <div>{w.entries.keyGaps} · {slots(base.keyGaps)}</div>}
            {base.reasons.map(r=><div key={r}>{w.reasons[r]}</div>)}
          </div>;
        })}</div>
      </div>
      <p>{w.settings.floor} · {preset.floor}　{w.settings.improvement} · {preset.improvement}　{w.settings.minimum} · {preset.minimum}</p>
      <p>{w.note}</p>
      <Portable result={result}/>
    </div>
  </details>;
}
