"use client";

import { useRef, useState } from "react";
import {useFocusAfterAction} from "./useFocusAfterAction";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { personalJsonLimit, type JsonProblem } from "./personal-json-document";
import { usePersonalJsonText } from "./personal-json-text";
import { inspectReply, readReplyFile, type ReplyIssue, type ReplyReview } from "./reply-inspector";
import { ToolExpectation } from "./ToolExpectation";
import { ReplyResult } from "./ReplyResult";
import pane from "./DeviceInsight.module.css";
import layout from "./PersonalJsonCheck.module.css";
import css from "./PersonalJsonBatch.module.css";

const example=JSON.stringify({object:"chat.completion",choices:[
  {index:0,message:{role:"assistant",content:'```json\n{"stock": 7, "cost": 2.5}\n```'},finish_reason:"stop"},
]});

export function ReplyInspector() {
  const t=useInterfaceText(), words=usePersonalJsonText();
  const [indexes,setIndexes]=useState<number[]>([]);
  const [index,choose]=useState<number>();
  const [expected,edit]=useState("");
  const [pending,loading]=useState(false);
  const [error,report]=useState<ReplyIssue>();
  const [fault,warn]=useState<JsonProblem>();
  const [required,requireCall]=useState(false);
  const [result,show]=useState<ReplyReview>();
  const source=useRef("");
  const ticket=useRef(0);
  const picker=useRef<HTMLInputElement>(null);
  const editor=useRef<HTMLTextAreaElement>(null);
  const view=useRef<HTMLDivElement>(null);
  const focusOutput=useFocusAfterAction(view);
  const errors:Record<ReplyIssue,string>={
    ...words.issue,
    blank:t("文件为空。","Empty file.","檔案是空的。","빈 파일입니다.","ファイルは空です。"),
    index:t("候选编号缺失、重复或无效。","Missing, duplicate or invalid choice index.","候選編號遺失、重複或無效。","후보 번호가 없거나 중복 또는 잘못되었습니다.","候補番号がない、重複、または無効です。"),
    envelope:t("请选单份非流式 Chat Completion 回包。无法读取请求、片段或批处理文件。","Choose a single non-streaming Chat Completion response. Requests, chunks and batches are unsupported.","請選單份非串流 Chat Completion 回應。無法讀取請求、片段或批次檔案。","스트리밍이 아닌 Chat Completion 응답 하나를 선택하세요. 요청이나 조각, 일괄 파일은 지원하지 않습니다.","非ストリーミングの Chat Completion 応答を1件選択してください。リクエスト、断片、バッチは非対応です。"),
    encoding:t("请选择 UTF-8 文件。","Choose a UTF-8 file.","請選擇 UTF-8 檔案。","UTF-8 파일을 선택하세요.","UTF-8 ファイルを選択してください。"),
    read:t("读取失败，请重选文件。","Read failed. Select the file again.","讀取失敗，請重選檔案。","파일을 다시 선택하세요.","読み取れません。ファイルを選び直してください。"),
  };
  function resetSource(){
    source.current="";
    loading(false);setIndexes([]);choose(undefined);report(undefined);show(undefined);
    return ++ticket.current;
  }
  function accept(raw:string){
    const data=inspectReply(raw);
    if(data.issue){report(data.issue);return;}
    source.current=raw;
    setIndexes(data.indexes);
    choose(data.selected?.index);
  }
  async function load(file:File){
    const active=resetSource();
    loading(true);
    const data=await readReplyFile(file);
    if(ticket.current!==active)return;
    loading(false);
    if(data.issue)report(data.issue);
    else accept(data.text);
  }
  function clear(focus=true){
    resetSource();
    edit("");warn(undefined);requireCall(false);
    if(focus)picker.current?.focus();
  }
  function check(unwrap=false,mandatory=required){
    if(index===undefined || pending || fault==="oversize")return;
    const data=inspectReply(source.current,{index,expected,required:mandatory,unwrap});
    show(data.selected);report(data.issue);warn(data.expectedIssue);
    if(data.expectedIssue)editor.current?.focus();
    return !!data.selected && !data.expectedIssue;
  }
  return <details className={pane.row+" "+css.root} data-reply-inspector=""
      onToggle={e=>{if(!e.currentTarget.open)clear(false);}}>
    <summary>{t("检查 Chat Completions 回包","Inspect a Chat Completions response","檢查 Chat Completions 回應","Chat Completions 응답 검사","Chat Completions 応答の検査")}</summary>
    <p>{t(
      "选一份非流式响应。本页只显示状态与位置，不展示回复或推理，不执行工具。内容仅在内存中处理，折叠此栏即清空。",
      "Choose a non-streaming response. Only status and offsets are shown. No reply or reasoning text is displayed, no tools run. Collapse to clear local inputs.",
      "選一份非串流回應。本頁只顯示狀態與位置，不展示回覆或推理，不執行工具。資料僅在記憶體中處理，收合本欄即清空。",
      "스트리밍이 아닌 응답 하나를 선택하세요. 상태와 위치만 표시하며 응답과 추론 내용은 숨깁니다. 도구를 실행하지 않습니다. 이 영역을 접으면 입력이 지워집니다.",
      "非ストリーミングの応答を1件選択。状態と位置のみを表示し、回答と推論の本文は表示しません。ツールは実行しません。この欄を閉じると入力を消去します。")}</p>
    <div className={pane.flex}>
      <label className={css.picker+" analysis-action"}>
        {t("选择回包","Choose response","選擇回應","응답 선택","応答を選択")}
        <input type="file" data-reply-file="" ref={picker} className="sr-only" accept=".json,application/json" onChange={e=>{
          const file=e.target.files?.[0];
          e.target.value="";
          if(file)void load(file);
        }}/>
      </label>
      {!expected && !pending && !indexes.length && <button className="analysis-action" type="button" data-reply-example="" onClick={()=>{
        clear(false);edit('{"stock": 8, "cost": 2.50}');accept(example);
        editor.current?.focus();
      }}>{t("试用库存示例","Try an inventory example","試用庫存範例","재고 예시","在庫例を試す")}</button>}
      <span role="status">{pending?t("读取中…","Reading…","讀取中…","읽는 중…","読込中…"):
        indexes.length===1?t("已读取候选","Choice loaded","已讀取候選","후보 불러옴","読込済みの候補")+" #"+index:
        t("UTF-8 · 48 KiB · 最多 12,000 字符","UTF-8 · 48 KiB · 12,000 characters max","UTF-8 · 48 KiB · 最多 12,000 字元","UTF-8 · 48 KiB · 최대 12,000자","UTF-8 · 48 KiB · 最大12,000文字")}</span>
    </div>
    {error && <p className={layout.fault} role="alert" data-reply-error={error}>{errors[error]}</p>}
    {indexes.length>1 && <div className={pane.box}>
      <label>{t("按编号选择一条候选","Choose a response by index","依編號選擇候選","번호로 응답 선택","番号で候補を選択")}
        <select data-reply-index="" value={index??""} onChange={e=>{
          choose(e.target.value===""?undefined:Number(e.target.value));show(undefined);
        }}>
          <option value="">{t("请选择","Select","請選擇","선택","選択")}</option>
          {indexes.map(n=><option value={n} key={n}>#{n}</option>)}
        </select>
      </label>
    </div>}
    <div className={layout.editors}>
      <label>{words.expected} · {t("可选，留空只查格式和调用","Optional. Leave blank to check only format and calls.","選填，留空僅查格式和呼叫","선택 사항입니다. 비우면 형식과 호출만 검사합니다.","任意。空欄なら形式と呼び出しのみ検査")}
        <textarea data-reply-expected="" ref={editor} rows={4} dir="ltr" autoComplete="off" spellCheck={false} autoCorrect="off" autoCapitalize="off"
          aria-invalid={!!fault} placeholder='{"stock": 8, "cost": 2.50}' value={expected} onChange={e=>{
            show(undefined);
            if(e.target.value.length>personalJsonLimit){warn("oversize");return;}
            edit(e.target.value);warn(undefined);
          }}/>
      </label>
    </div>
    {fault && <p role="alert" className={layout.fault} data-reply-expected-error={fault}>{words.issue[fault]}</p>}
    <div className={pane.flex}>
      <label className={layout.show}><input type="checkbox" data-reply-required="" checked={required} onChange={e=>{
        requireCall(e.target.checked);
        if(result)check(!!result.preview,e.target.checked);
      }}/>{t("本题必须调用工具","Tool call required","本題須呼叫工具","도구 호출 필수","ツール呼び出し必須")}</label>
      <button type="button" className="analysis-action" disabled={pending || index===undefined || fault==="oversize"} data-reply-inspect="" onClick={()=>{
        if(check())focusOutput();
      }}>{t("检查回包","Inspect response","檢查回應","응답 검사","応答を検査")}</button>
      <button type="button" className="analysis-action" data-reply-clear="" onClick={()=>clear()}>
        {t("清空此栏","Clear section","清空本欄","이 영역 지우기","この欄を消去")}
      </button>
    </div>
    {result && <div ref={view} tabIndex={-1} data-reply-result="">
      <ReplyResult result={result} unwrap={()=>check(!result.preview)}/>
      <ToolExpectation reply={result} evaluate={toolPlan=>
        inspectReply(source.current,{index,required,toolPlan}).selected?.toolPlan}/>
    </div>}
  </details>;
}
