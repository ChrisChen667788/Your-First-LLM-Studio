"use client";

import React,{useState} from "react";
import {interfaceText} from "@/components/layout/workspace-routes";
import {normalizeLocale} from "@/lib/i18n";
import {firstAction,grade} from "./continuation-grade";
import {checkRead,followExample,readExample,type PairedAnswers} from "./continuation-grade-query";
import type {Expected} from "./continuation-types";
import {gradeLabels} from "./continuation-grade-labels";

export function ContinuationGradeQuery({answers,expect,sides}:{answers:PairedAnswers;expect:Expected;sides:[string,string]}){
 const t=interfaceText(normalizeLocale(expect.locale));
 const labels=gradeLabels(expect.locale);
 const [reference,setReference]=useState("");
 const [follow,setFollow]=useState("");
 const [locked,lock]=useState(false);
 const [checked,check]=useState(false);
 if(!answers.some(a=>a?.proposal))return null;
 const comparison=checkRead(answers,reference,checked?follow:undefined);
 const reason={
  write:t("出现写入提议，止于首次决定。","Write proposed. Stop at the first decision.","出現寫入提議，止於首次決定。","쓰기 제안이 있어 첫 결정에서 멈춥니다.","書き込み提案のため、最初の判断で停止します。"),
  stop:t("缺少两侧完整的只读提议。","Two complete read proposals are required.","缺少兩側完整的唯讀提議。","양쪽의 완전한 읽기 제안이 필요합니다.","両方の完全な読み取り提案が必要です。"),
  invalid:t("请核对查询和当时副本，保留原字段类型。","Check the query and original copy, including field types.","請核對查詢和當時副本，保留原欄位型別。","쿼리와 당시 사본의 필드 형식을 확인하세요.","照会と当時のコピーを型も含めて確認してください。"),
  different:t("查询或副本不一致，停止比较。","Queries or copies differ. Comparison stopped.","查詢或副本不一致，停止比較。","쿼리 또는 사본이 달라 비교를 중단했습니다.","照会またはコピーが異なるため比較を中止しました。"),
  ready:t("查询一致，可核对已有后续答卷。","Queries match. Check recorded replies.","查詢一致，可核對已有後續答卷。","쿼리가 일치합니다. 기존 답변을 확인하세요.","照会が一致しました。記録済みの続きの回答を確認できます。"),
  matched:t("查询和副本一致。以下答卷单独核对。","Queries and copies match. Review replies separately.","查詢和副本一致。以下答卷單獨核對。","쿼리와 사본이 일치합니다. 다음 답변은 별도로 확인하세요.","照会とコピーが一致しました。以下の回答は個別に確認してください。"),
 };
 const canCheck=answers.every(a=>a&&!a.truncated&&firstAction(a)==="read");
 return <details data-grade-query="">
  <summary>{t("查询后还有答卷？","Replies after a query?","查詢後還有答卷？","조회 후 답변이 있나요?","照会後の回答はありますか？")}</summary>
  <div className="cc-stack">
   <small>{t("仅核对已有记录。不会发送请求、运行工具或补造回包。","Recorded evidence only. No requests, tools or simulated replies.","僅核對已有記錄。不會傳送請求、執行工具或補造回包。","기존 기록만 확인합니다. 요청, 도구 실행, 응답 생성은 없습니다.","既存記録のみを確認します。要求の送信やツール実行、応答の補完は行いません。")}</small>
   {canCheck&&<>
    <label>{t("预设查询及决定前的副本","Preset query and pre-decision copy","預設查詢及決定前的副本","사전 쿼리 및 결정 전 사본","指定の照会と判断前のコピー")}
     <textarea data-grade-preset="" rows={4} placeholder={readExample} maxLength={65536} value={reference}
      onChange={e=>{setReference(e.target.value);setFollow("");lock(false);check(false)}} />
    </label>
    <button type="button" className="cc-button" disabled={!reference.trim()} onClick={()=>{lock(true);check(false)}} data-grade-match="">
      {t("核对两个提议","Check both proposals","核對兩個提議","제안 두 개 확인","両提案を照合")}
    </button>
   </>}
   {(locked||!canCheck)&&<p role="status" data-grade-gate={comparison.state}>{reason[comparison.state]}</p>}
   {locked&&checkRead(answers,reference).state==="ready"&&<>
    <label>{t("后续答卷，按当前顺序粘贴","Recorded replies in the current order","後續答卷，按目前順序貼上","현재 순서대로 후속 답변 붙여넣기","現在の順に続きの回答を貼り付け")}
     <textarea data-grade-follow="" rows={7} maxLength={65536} value={follow}
      onChange={e=>{setFollow(e.target.value);check(false)}}/>
    </label>
    <details><summary>{t("格式示例","Format example","格式範例","형식 예시","書式例")}</summary><pre dir="auto">{followExample(reference)}</pre></details>
    <button type="button" disabled={!follow.trim()} className="cc-button" data-grade-check-follow="" onClick={()=>check(true)}>
     {t("核对已有答卷","Check recorded replies","核對已有答卷","기존 답변 확인","記録済みの回答を照合")}
    </button>
    {comparison.state==="matched" && comparison.texts.map((text,index)=>{
     const scores=grade({text},{...expect,decision:"reply",knownSuccess:false});
     return <div key={index} data-grade-reviewed={index}>
      <strong>{sides[index]}</strong><pre dir="auto">{text}</pre>
      <p>{expect.criteria.map(c=>labels[c]+" · "+labels[scores[c]]).join(" / ")}</p>
     </div>;
    })}
   </>}
  </div>
 </details>
}
