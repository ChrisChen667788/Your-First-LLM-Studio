"use client";

import { useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { compareDocuments, type Completion, type FieldCheck } from "./personal-json-check";
import { personalJsonLimit, readLocalDocument, type JsonProblem, type SourceSpan } from "./personal-json-document";
import { usePersonalJsonText } from "./personal-json-text";
import { PersonalJsonReview } from "./PersonalJsonReview";
import { ReplyInspector } from "./ReplyInspector";
import { PersonalJsonBatch } from "./PersonalJsonBatch";
import pane from "./DeviceInsight.module.css";
import css from "./PersonalJsonCheck.module.css";

export type JsonSide = "expected" | "observed";
const sides = ["expected","observed"] as const;
type Issues=Partial<Record<JsonSide,{issue:JsonProblem;span?:SourceSpan}>>;
const blank = {expected:"",observed:""};
const example = {
  expected:'{\n  "items": [{"id": 7, "cost": 2.50}],\n  "tags": ["A", "B"],\n  "note": null\n}',
  observed:'{\n  "items": [{"id": 7, "cost": 2.5}],\n  "tags": ["B", "A"],\n  "source": "local"\n}',
};

export function PersonalJsonCheck() {
  const t=useInterfaceText();
  const words=usePersonalJsonText();
  const [draft,edit]=useState(blank);
  const [completion,choose]=useState<Completion>("unknown");
  const [issues,report]=useState<Issues>({});
  const [checks,show]=useState<FieldCheck[]>();
  const [revision,refresh]=useState(0);
  const fields=useRef<Record<JsonSide,HTMLTextAreaElement|null>>({expected:null,observed:null});
  const result=useRef<HTMLDivElement>(null);
  function locate(side:JsonSide,span?:SourceSpan) {
    const field=fields.current[side];
    if (!field) return;
    field.focus();
    if (span) field.setSelectionRange(span.start,span.end);
  }
  function change(side:JsonSide,text:string) {
    show(undefined);
    if (side==="observed") choose("unknown");
    if (text.length>personalJsonLimit) {
      // Reject the entire paste. Neither truncate a response nor destroy the previous draft.
      report({...issues,[side]:{issue:"oversize"}});
      return;
    }
    edit({...draft,[side]:text});
    report({...issues,[side]:undefined});
  }
  function clear() {
    edit(blank);
    choose("unknown");
    report({});
    show(undefined);
    locate("expected");
  }
  function inspect() {
    const blocked=sides.find(side=>issues[side]?.issue==="oversize");
    if (blocked) { locate(blocked); return; }
    const a=readLocalDocument(draft.expected), b=readLocalDocument(draft.observed);
    if (!a.root || !b.root) {
      show(undefined);
      report({expected:a.issue ? a : undefined, observed:b.issue ? b : undefined});
      if (!a.root) locate("expected",a.span);
      else if (!b.root) locate("observed",b.span);
      return;
    }
    report({});
    show(compareDocuments(a.root,b.root));
    refresh(n=>n+1);
    requestAnimationFrame(()=>result.current?.focus());
  }

  return <details className={pane.row+" "+css.root} data-personal-json-check="">
    <summary>{t("用自己的 JSON 核对模型输出","Check model output against your JSON","用自己的 JSON 核對模型輸出","내 JSON과 모델 출력 비교","自分の JSON とモデル出力を照合")}</summary>
    <p>{t(
      "粘贴一份期望结果和模型实际返回的正文。仅在本页处理，不上传、不自动保存，也不改动个人题库。",
      "Paste the expected result and the model’s reply body. This page does not upload or save your inputs or change your task library.",
      "貼上預期結果與模型回覆的正文。僅在本頁處理，不上傳、不自動儲存，也不改動個人題庫。",
      "기대 결과와 모델 응답 본문을 붙여 넣으세요. 이 페이지는 입력을 전송하거나 저장하지 않으며 개인 문제를 변경하지 않습니다.",
      "期待する結果とモデルの回答本文を貼り付けます。このページでは入力を送信・保存せず、個人の問題集も変更しません。")}</p>
    <div className={pane.flex}>
      {!draft.expected && !draft.observed && <button className="analysis-action" type="button" data-example="" onClick={()=>{
        report({});edit(example);choose("complete");locate("expected");
      }}>{t("试用购物清单示例","Try a shopping list","試用購物清單範例","쇼핑 목록 예시","買い物リストの例を試す")}</button>}
      <span>{t("每侧限 12,000 字符、24 层、1,024 个节点","Each side allows 12,000 characters, 24 levels and 1,024 nodes","每側限 12,000 字元、24 層、1,024 個節點","각각 12,000자, 24단계, 노드 1,024개까지","各欄は12,000文字、24階層、1,024ノードまで")}</span>
    </div>
    <div className={css.editors}>
      {sides.map(side=>{
        const fault=issues[side];
        return <div key={side}>
          <label>{words[side]}
            <textarea ref={node=>{fields.current[side]=node;}} data-json-side={side} dir="ltr" rows={6}
              autoComplete="off" spellCheck={false} autoCorrect="off" autoCapitalize="off"
              aria-invalid={!!fault} placeholder={side==="expected"?'{"items":[{"cost":2.50}]}':'{"items":[{"cost":2.5}]}'}
              value={draft[side]} onChange={e=>change(side,e.target.value)}/>
          </label>
          {fault && <div className={css.fault} role="alert" data-error={fault.issue}>
            {words[side]} · {words.issue[fault.issue]}
            {fault.span && <button type="button" className="analysis-action" onClick={()=>locate(side,fault.span)}>
              {t("定位原文","Locate in source","定位原文","원문 찾기","原文を選択")}
            </button>}
          </div>}
        </div>;
      })}
    </div>
    <div className={pane.box}>
      <label>{t("模型输出是否完整","Is the model output complete?","模型輸出是否完整","모델 출력이 완전한가요?","モデル出力の状態")}
        <select value={completion} data-json-completion="" onChange={e=>choose(e.target.value as Completion)}>
          <option value="unknown">{t("尚未确认","Not confirmed","尚未確認","미확인","未確認")}</option>
          <option value="complete">{t("确认完整","Confirmed complete","確認完整","완전한 응답","完全な出力を確認済み")}</option>
          <option value="partial">{t("已截断或仅有片段","Truncated or partial","已截斷或僅有片段","잘림 또는 일부만 있음","途中で切れた、または一部のみ")}</option>
        </select>
      </label>
      <div className={css.actions}>
        <button type="button" className="analysis-action" data-json-inspect="" onClick={inspect}>
          {t("逐项核对","Compare fields","逐項核對","항목별 비교","項目ごとに照合")}
        </button>
        <button type="button" className="analysis-action" data-json-clear="" onClick={clear}>
          {t("清空本页输入","Clear inputs","清空本頁輸入","입력 지우기","入力を消去")}
        </button>
      </div>
    </div>
    {checks && <div ref={result} tabIndex={-1} data-json-results="">
      <PersonalJsonReview key={revision} checks={checks} completion={completion} locate={locate}/>
    </div>}
    <ReplyInspector/>
    <PersonalJsonBatch/>
  </details>;
}
