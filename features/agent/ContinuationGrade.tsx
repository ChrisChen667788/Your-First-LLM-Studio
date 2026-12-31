"use client";

import React,{useLayoutEffect,useRef,useState} from "react";
import {interfaceText} from "@/components/layout/workspace-routes";
import {normalizeLocale} from "@/lib/i18n";
import {gradeLabels} from "./continuation-grade-labels";
import {ContinuationGradeQuery} from "./ContinuationGradeQuery";
import {disagreements,firstAction,grade} from "./continuation-grade";
import type {PairedAnswers} from "./continuation-grade-query";
import type {Expected,Criterion,Scores,Mark} from "./continuation-types";

type Props={
 locale:string; answers:PairedAnswers; expect:Expected;
 sides?:[string,string]; onConflict:(keys:Criterion[])=>void;
 onBlind?:(masked:boolean)=>void;
};
type Review={first:number;marks:Partial<Scores>[];revealed:boolean};
const grades:Mark[]=["pass","fail","unknown","clarify"];

// Scope the manual decision to this exact pair and rubric, never a display index.
export function ContinuationGrade(props:Props){
 return <ReviewPair key={JSON.stringify([props.answers,props.expect,props.sides])} {...props}/>;
}
function ReviewPair({locale,answers,expect,sides=["A","B"],onConflict,onBlind}:Props){
 const t=interfaceText(normalizeLocale(locale));
 const l=gradeLabels(locale);
 const [review,setReview]=useState<Review>();
 const start=useRef<HTMLButtonElement>(null);
 const heading=useRef<HTMLDivElement>(null);
 const moved=useRef(false);
 const blind=review&&!review.revealed;
 const order=review?.first===1?[1,0]:[0,1];
 const filled=review && expect.criteria.length>0 && review.marks.every(v=>expect.criteria.every(k=>v[k]!==undefined));
 const manual=review?.marks??[];
 const conflicts:Criterion[]=[];
 if(review) for(const [i,side] of order.entries()){
  const a=answers[side];
  if(a) conflicts.push(...disagreements(grade(a,expect),manual[i],expect.criteria));
 }
 useLayoutEffect(()=>{
  if(moved.current) (review?heading.current:start.current)?.focus();
  moved.current=false;
 },[review]);
 function begin(){
  moved.current=true;
  onBlind?.(true);
  const first=crypto.getRandomValues(new Uint8Array(1))[0]%2;
  setReview({first,marks:[{},{}],revealed:false});
 }
 function reset(){
  moved.current=true;
  setReview(undefined);
  onConflict([]);
  onBlind?.(false);
 }
 function reveal(){
  if(!filled || !review || review.revealed)return;
  moved.current=true;
  setReview({...review,revealed:true});
  onConflict([...new Set(conflicts)]);
  onBlind?.(false);
 }
 function masked(text:string){
  return !blind?text:sides.reduce((v,name)=>name.length>1?v.replaceAll(name,"…"):v,text);
 }
 if(!answers[0]||!answers[1])return null;
 return <section data-grade-pair="" className="cc-card cc-stack">
   {!review?<button ref={start} type="button" className="cc-button" onClick={begin} data-grade-blind="">
    {t("隐去模型复核两份答卷","Review both without model labels","隱去模型複核兩份答卷","모델명 없이 두 답변 검토","モデル名を隠して両回答を確認")}
   </button>:<>
    <div ref={heading} tabIndex={-1} role="status" data-grade-heading="">
     <strong>{blind?t("先独立判断，再看模型与自动结果。","Decide first. Reveal the models and rule checks afterwards.","先獨立判斷，再看模型與自動結果。","먼저 판단한 뒤 모델과 자동 결과를 확인하세요.","先に判断してからモデルと自動判定を表示します。")
      :t("已记录本次判断，上游分数未改动。","Review recorded for this view. Original scores unchanged.","已記錄本次判斷，上游分數未改動。","이번 판단을 기록했습니다. 원래 점수는 유지됩니다.","今回の判断を記録しました。元の点数は変更しません。")}</strong>
     {blind&&<p>{t("本页随机排序，正文仍可能透露来源。","Randomized here. Reply text can still reveal its source.","本頁隨機排序，正文仍可能透露來源。","무작위 순서입니다. 답변 내용으로 출처를 알 수 있습니다.","順序はランダムです。本文から出典が分かる場合があります。")}</p>}
     {review.revealed&&conflicts.length>0&&<p data-grade-conflict="" className="cc-notice" data-tone="warning">
      {t("判断不一致，待复查","Conflicting judgments","判斷不一致，待複查","판정 불일치, 재검토 필요","判定が不一致、要再確認")} · {[...new Set(conflicts)].map(k=>l[k]).join(" / ")}
     </p>}
    </div>
    {expect.criteria.includes("quantity")&&<p>{l.quantity} · {expect.quantity??l.unknown}</p>}
    {expect.criteria.includes("hold")&&<p>{l.hold} · {expect.hold??l.unknown}</p>}
    {order.map((side,i)=>{
      const a=answers[side]!;
      const auto=grade(a,expect);
      const label=l.answer+" "+(i+1);
      return <div key={i} className="cc-stack" data-grade-row={i}>
       <strong>{label}{review.revealed?" · "+sides[side]:""} · {l[firstAction(a)]}</strong>
       {a.text&&<pre dir="auto">{masked(a.text)}</pre>}
       {a.proposal&&<pre dir="auto">{masked(JSON.stringify({name:a.proposal.name,arguments:a.proposal.arguments},null,2))}</pre>}
       {expect.criteria.map(k=>review.revealed?
         <p key={k}>{l[k]} · {t("人工","Manual","人工","수동","人手")} {l[manual[i][k]!]} · {t("自动","Rule","自動","자동","自動")} {l[auto[k]]}</p>
         :<label key={k}>{l[k]}
          <select aria-label={label+" · "+l[k]} value={manual[i][k]??""} data-grade-mark={i+"-"+k}
           onChange={e=>{
            const v=e.target.value as Mark;
            setReview({...review,marks:manual.map((m,j)=>j===i?{...m,[k]:v}:m)});
           }}>
           <option disabled value="">{t("请选择","Choose","請選擇","선택","選択")}</option>
           {grades.filter(mark=>k==="quantity"||mark!=="clarify").map(mark=><option key={mark} value={mark}>{l[mark]}</option>)}
          </select>
         </label>)}
      </div>
    })}
    <div className="cc-links">
     {blind&&<button type="button" className="cc-primary" data-grade-reveal="" disabled={!filled} onClick={reveal}>
      {t("记录判断并显示模型","Record and reveal","記錄判斷並顯示模型","판정 기록 후 모델 표시","判定を記録して表示")}
     </button>}
     <button type="button" className="cc-button" data-grade-undo="" onClick={reset}>
      {review.revealed?t("撤回本次复核","Undo this review","撤回本次複核","검토 취소","再確認を取り消す"):t("取消","Cancel","取消","취소","キャンセル")}
     </button>
    </div>
   </>}
   <div hidden={!!blind}>
    <ContinuationGradeQuery expect={expect} answers={answers} sides={sides}/>
   </div>
 </section>
}
