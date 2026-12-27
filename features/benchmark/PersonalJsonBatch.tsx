"use client";

import { useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { PersonalJsonBatchReview } from "./PersonalJsonBatchReview";
import { usePersonalJsonText } from "./personal-json-text";
import {
  batchBytes, BatchError, checkBatchText, pairBatch, readBatchFile,
  type BatchPair, type BatchProblem, type BatchSide,
} from "./personal-json-batch";
import type { SourceSpan } from "./personal-json-document";
import pane from "./DeviceInsight.module.css";
import layout from "./PersonalJsonCheck.module.css";
import css from "./PersonalJsonBatch.module.css";

type Draft={text:string;pending?:boolean;issue?:BatchProblem};
const sides=["expected","observed"] as const;
const empty={expected:{text:""},observed:{text:""}};
const example={
  expected:{text:'{"custom_id":"A","expected":{"cost":2.50}}\n{"custom_id":"B","expected":[1,2]}\n{"custom_id":"C","expected":{"name":"Kai"}}'},
  observed:{text:'{"custom_id":"B","status":"complete","output":[2,1]}\n{"custom_id":"A","status":"complete","output":{"cost":2.5}}\n{"custom_id":"C","status":"partial"}'},
};
function problem(e:unknown):BatchProblem { return e instanceof BatchError?e.code:"read"; }

export function PersonalJsonBatch() {
  const t=useInterfaceText(), words=usePersonalJsonText();
  const [draft,setDraft]=useState<Record<BatchSide,Draft>>(empty);
  const [pairs,setPairs]=useState<BatchPair[]>();
  const [dense,tooMany]=useState(false);
  const [revision,refresh]=useState(0);
  const fields=useRef<Record<BatchSide,HTMLTextAreaElement|null>>({expected:null,observed:null});
  const tickets=useRef({expected:0,observed:0});
  const result=useRef<HTMLDivElement>(null);
  const notices:Record<BatchProblem,string>={
    empty:t("没有可读的行。","No rows found.","沒有可讀的行。","읽을 행이 없습니다.","読み取れる行がありません。"),
    oversize:t("超出 256 KiB，请缩小文件。","Over 256 KiB. Use a smaller file.","超過 256 KiB，請縮小檔案。","256 KiB 이하로 줄이세요.","256 KiB 以下にしてください。"),
    many:t("每侧最多 128 行。","Up to 128 lines per side.","每側最多 128 行。","각각 최대 128행입니다.","各欄128行までです。"),
    encoding:t("请选择 UTF-8 文件。","Choose a UTF-8 file.","請選擇 UTF-8 檔案。","UTF-8 파일을 선택하세요.","UTF-8 のファイルを選んでください。"),
    read:t("读取失败。请重新选择文件。","Cannot read file. Choose it again.","讀取失敗，請重新選擇檔案。","파일을 다시 선택하세요.","ファイルを再選択してください。"),
    dense:t("检查项超过 16,384。请分批核对。","More than 16,384 checks. Split into batches.","檢查項目超過 16,384。請分批核對。","검사 항목이 16,384개를 초과했습니다. 나누어 검사하세요.","検査項目が16,384件を超えています。分割してください。"),
  };
  function resetOutput() { setPairs(undefined);tooMany(false); }
  function update(side:BatchSide,change:Partial<Draft>) {
    setDraft(prior=>({...prior,[side]:{text:prior[side].text,...change}}));
  }
  function edit(side:BatchSide,text:string) {
    ++tickets.current[side];
    resetOutput();
    if (text.length>batchBytes || new TextEncoder().encode(text).length>batchBytes)
      update(side,{issue:"oversize"});
    else update(side,{text});
  }
  async function load(side:BatchSide,file:File) {
    const id=++tickets.current[side];
    resetOutput();
    update(side,{pending:true});
    try {
      const text=await readBatchFile(file);
      if (id===tickets.current[side]) update(side,{text});
    } catch (e) {
      if (id===tickets.current[side]) update(side,{issue:problem(e)});
    }
  }
  function locate(side:BatchSide,span?:SourceSpan) {
    const field=fields.current[side];
    field?.focus();
    if (span) field?.setSelectionRange(span.start,span.end);
  }
  function clear() {
    tickets.current.expected++;tickets.current.observed++;
    setDraft(empty);
    resetOutput();
    locate("expected");
  }
  const pending=sides.some(side=>draft[side].pending);
  function inspect() {
    resetOutput();
    if (pending) return;
    for (const side of sides) {
      if (draft[side].issue) { locate(side); return; }
      try { checkBatchText(draft[side].text); }
      catch(e) { update(side,{issue:problem(e)}); locate(side); return; }
    }
    try {
      setPairs(pairBatch(draft.expected.text,draft.observed.text));
      refresh(i=>i+1);
      requestAnimationFrame(()=>result.current?.focus());
    } catch { tooMany(true); }
  }

  return <details className={pane.row+" "+css.root} data-personal-json-batch="">
    <summary>{t("批量核对本地 JSONL","Compare local JSONL files","批次核對本機 JSONL","로컬 JSONL 일괄 비교","ローカル JSONL を一括照合")}</summary>
    <p>{t(
      "两侧各选一份文件或粘贴内容。按 custom_id 配对，不要求同序。这里只读取本页格式，不能直接导入 API 批处理文件。",
      "Choose a file or paste text on each side. Rows pair by custom_id in any order. Use the format below. Raw batch API files are unsupported.",
      "兩側各選一份檔案或貼上內容。依 custom_id 配對，不限順序。僅接受下方格式，無法直接匯入 API 批次檔案。",
      "파일을 선택하거나 붙여 넣으세요. 순서와 관계없이 custom_id로 연결합니다. 아래 형식만 지원하며 API 일괄 처리 원본은 지원하지 않습니다.",
      "両側にファイルを選ぶか貼り付けてください。順序を問わず custom_id で照合します。下記形式のみ対応し、API バッチの原本は読み込めません。")}</p>
    <div className={css.guide}>
      <code>{example.expected.text.split("\n")[0]}</code>
      <code>{example.observed.text.split("\n")[1]}</code>
      <code>{'{"custom_id":"B","status":"partial"}'}</code>
      <span>{t(
        "每行一个对象。状态可用 complete、partial 或 error。仅在本页处理，不自动保存。",
        "One object per line. Use complete, partial or error. Processed on this page without autosave.",
        "每行一個物件。狀態可填 complete、partial 或 error。僅在本頁處理，不自動儲存。",
        "한 줄에 객체 하나를 넣고 complete, partial 또는 error를 사용하세요. 이 페이지에서 처리하며 자동 저장하지 않습니다.",
        "1行1オブジェクト、状態は complete、partial、error のいずれかです。このページ内で処理し、自動保存しません。")}</span>
    </div>
    <div className={pane.flex}>
      {!pending && !draft.expected.text && !draft.observed.text && <button type="button" data-jsonl-example="" className="analysis-action"
        onClick={()=>{setDraft(example);locate("expected");}}>
        {t("试用乱序样例","Try shuffled rows","試用亂序範例","순서가 바뀐 예시","並び替えの例")}
      </button>}
      <span>UTF-8 · 256 KiB · {t("每侧 128 行，每行 12,000 字符","128 lines per side, 12,000 characters per line","每側 128 行，每行 12,000 字元","각각 128행, 행당 12,000자","各欄128行、1行12,000文字")}</span>
    </div>
    <div className={layout.editors}>{sides.map(side=>{
      const item=draft[side];
      return <div key={side}>
        <label className={"analysis-action "+css.picker}>{t("读取","Load","讀取","열기","読込")} · {words[side]}
          <input type="file" data-jsonl-file={side} className="sr-only" accept=".jsonl,.ndjson,application/x-ndjson" onChange={e=>{
            const file=e.target.files?.[0]; e.target.value=""; if (file) void load(side,file);
          }}/>
        </label>
        <label className={css.label}>{words[side]} · JSONL
          <textarea ref={node=>{fields.current[side]=node;}} data-jsonl-side={side} rows={5} dir="ltr"
            spellCheck={false} autoComplete="off" autoCorrect="off" autoCapitalize="off" aria-invalid={!!item.issue}
            value={item.text} onChange={e=>edit(side,e.target.value)}/>
        </label>
        {item.pending && <span role="status">{t("读取中…","Reading…","讀取中…","읽는 중…","読込中…")}</span>}
        {item.issue && <div role="alert" data-jsonl-error={item.issue} className={layout.fault}>
          {notices[item.issue]} {t("请修改或重选。","Edit or reload.","請修改或重選。","수정하거나 다시 선택하세요.","編集または再読込してください。")}
        </div>}
      </div>;
    })}</div>
    <div className={pane.flex}>
      <button type="button" className="analysis-action" data-jsonl-inspect="" disabled={pending} onClick={inspect}>
        {t("按编号核对","Compare by ID","依編號核對","ID로 비교","ID で照合")}
      </button>
      <button type="button" className="analysis-action" data-jsonl-clear="" onClick={clear}>
        {t("清空本批","Clear batch","清空本批","일괄 입력 지우기","一括入力を消去")}
      </button>
    </div>
    {dense && <p role="alert">{notices.dense}</p>}
    {pairs && <div ref={result} tabIndex={-1} data-jsonl-results="">
      <PersonalJsonBatchReview key={revision} pairs={pairs} locate={locate}/>
    </div>}
  </details>;
}
