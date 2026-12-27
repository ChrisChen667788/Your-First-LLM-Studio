"use client";

import { useRef, useState } from "react";
import {useFocusAfterAction} from "./useFocusAfterAction";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { usePersonalJsonText } from "./personal-json-text";
import { personalJsonLimit, type SourceSpan } from "./personal-json-document";
import type { ReplyReview } from "./reply-inspector";
import type { PlanReview } from "./reply-tool-plan";
import layout from "./PersonalJsonCheck.module.css";
import pane from "./DeviceInsight.module.css";
import css from "./PersonalJsonBatch.module.css";

const example='[\n  {"name":"stock","arguments":{"sku":"0032","qty":9}},\n  {"name":"stock","arguments":{"sku":"0136","qty":21},"optional":true}\n]';
type Props={reply:ReplyReview; evaluate:(plan:string)=>PlanReview|undefined};

export function ToolExpectation({reply,evaluate}:Props){
  const t=useInterfaceText(),words=usePersonalJsonText();
  const [text,edit]=useState("");
  const [last,setLast]=useState<{reply:ReplyReview;plan:PlanReview}>();
  const [revision,refresh]=useState(0);
  const input=useRef<HTMLTextAreaElement>(null);
  const summary=useRef<HTMLDivElement>(null);
  const focusOutput=useFocusAfterAction(summary);
  const plan=last?.reply===reply ? last.plan : undefined;
  const invalid=plan?.issue;
  function locate(source?:SourceSpan){
    const field=input.current;
    field?.focus();
    if(source)field?.setSelectionRange(source.start,source.end);
  }
  function change(raw:string){
    setLast(undefined);
    if(raw.length>personalJsonLimit)setLast({reply,plan:{issue:"oversize"}});
    else edit(raw);
  }
  function check(){
    const current=evaluate(text);
    if(!current)return;
    setLast({reply,plan:current});
    refresh(n=>n+1);
    if(current.issue)locate(current.source);
    else focusOutput();
  }
  const errors={
    ...words.issue,
    array:t("外层须为调用数组。","Use an array of calls.","最外層須為呼叫陣列。","호출 배열을 입력하세요.","呼び出しの配列を入力してください。"),
    count:t("最多 32 次调用。","Use at most 32 calls.","最多 32 次呼叫。","최대 32회까지 입력하세요.","呼び出しは32件以内です。"),
    entry:t("每项仅支持 name、arguments、optional。","Each item accepts only name, arguments and optional.","每項僅支援 name、arguments、optional。","항목에는 name, arguments, optional만 사용할 수 있습니다.","各項目で使えるのは name、arguments、optional のみです。"),
    name:t("名称限 1–128 个英文字母、数字、点、连字符或下划线。","Names allow 1–128 ASCII letters, digits, dots, hyphens or underscores.","名稱限 1–128 個英文字母、數字、點、連字號或底線。","이름은 영문, 숫자, 마침표, 하이픈, 밑줄로 1~128자입니다.","名前は半角英数字、ドット、ハイフン、下線の1～128文字です。"),
    optional:t("optional 只接受 true 或 false。","Set optional to true or false.","optional 僅接受 true 或 false。","optional은 true 또는 false만 가능합니다.","optional は true または false を指定してください。"),
    arguments:t("期望参数请填写 JSON 对象。","Use an object for expected arguments.","預期參數請填 JSON 物件。","기대 인수는 JSON 객체여야 합니다.","期待引数には JSON オブジェクトを指定してください。"),
  };
  const labels={
    matched:t("参数相符","Arguments match","參數相符","인수 일치","引数一致"),
    mismatch:t("参数不符","Arguments differ","參數不符","인수 불일치","引数不一致"),
    missing:t("漏调","Missing call","缺少呼叫","호출 누락","呼び出し不足"),
    skipped:t("可选项未调用","Optional call omitted","選填項未呼叫","선택 호출 생략","任意項目を省略"),
    invalid:t("格式无效","Invalid call","格式無效","잘못된 호출","無効な呼び出し"),
    extra:t("多调","Extra call","多餘呼叫","추가 호출","余分な呼び出し"),
  };
  const jump=t("定位期望","Select in expected list","定位預期","기대 목록에서 선택","期待リストで選択");
  const count=t("期望 / 实际","Expected / observed","預期 / 實際","기대 / 실제","期待 / 実際");
  return <details className={pane.row+" "+css.root} data-tool-expectation=""
    onToggle={e=>{if(!e.currentTarget.open)change("");}}>
    <summary>{t("工具入参是否符合预期？","Do the arguments match?","工具參數是否符合預期？","도구 인수가 일치하나요?","ツール引数は期待どおりですか？")}</summary>
    <p>{t(
      "按名称和第几次出现配对，并核对调用顺序。默认每项必需。optional 为 true 只允许省略，调用后仍须逐项匹配。[] 表示不应调用。仅在本页检查，不执行工具。",
      "Match by name and occurrence, then check order. Calls are required unless optional is true. Optional calls must still match when present. [] expects no calls. This page never runs tools.",
      "依名稱和出現次序配對，並核對呼叫順序。預設每項必填。optional 為 true 僅允許省略，呼叫後仍須逐項比對。[] 表示不應呼叫。僅在本頁檢查，不執行工具。",
      "이름과 등장 횟수로 연결하고 순서도 확인합니다. optional이 true이면 생략할 수 있지만 호출했다면 인수가 일치해야 합니다. []는 호출 없음을 뜻합니다. 도구는 실행하지 않습니다.",
      "名前と出現回数で対応付け、順序を確認します。原則必須です。optional が true なら省略可ですが、呼び出した場合は引数の一致が必要です。[] は呼び出しなし。実行はしません。")}</p>
    <div className={layout.editors}>
      <label>{t("期望调用清单","Expected calls","預期呼叫清單","기대 호출 목록","期待する呼び出し")} · {t(
        "最多 32 项，12,000 字符","Up to 32 calls and 12,000 characters","最多 32 項，12,000 字元","최대 32개, 12,000자","32件、12,000文字以内")}
        <textarea ref={input} data-expect-input="" value={text} dir="ltr" rows={5} placeholder={example} aria-invalid={!!invalid}
          autoComplete="off" autoCorrect="off" spellCheck={false} autoCapitalize="off" onChange={e=>change(e.target.value)}/>
      </label>
    </div>
    {invalid && <p className={layout.fault} role="alert" data-expect-error={invalid}>{errors[invalid]}</p>}
    <div className={pane.flex}>
      {!text && <button type="button" className="analysis-action" data-expect-example="" onClick={()=>{change(example);locate();}}>
        {t("填入示例","Use example","填入範例","예시 입력","例を入力")}
      </button>}
      <button type="button" className="analysis-action" data-expect-check="" disabled={invalid==="oversize"} onClick={check}>
        {t("按清单核对","Check against list","依清單核對","목록과 비교","リストと照合")}
      </button>
      <button type="button" className="analysis-action" data-expect-clear="" onClick={()=>{change("");locate();}}>
        {t("清空清单","Clear list","清空清單","목록 지우기","リストを消去")}
      </button>
    </div>
    {plan && !plan.issue && <div ref={summary} className={layout.review} data-expect-result="" tabIndex={-1} key={revision}>
      <div role="status" className={layout.scores}>
        <div>{t("按清单判定","List verdict","清單判定","목록 판정","リスト判定")}
          <strong data-expect-pass={plan.pass}>{words.verdict[plan.pass?"pass":"fail"]}</strong></div>
        <div>{count}<strong>{plan.expected} / {plan.actual}</strong></div>
        <div>{t("相符 / 省略","Matched / omitted","相符 / 省略","일치 / 생략","一致 / 省略")}<strong>{plan.matched} / {plan.skipped}</strong></div>
      </div>
      {plan.finishBlocked && <p className={layout.fault} data-expect-blocked="">{t(
        "请先检查上方的结束原因、调用结构和工具要求。清单匹配也不能覆盖这些问题。",
        "Review the finish reason, call format and requirement above. A list match cannot override them.",
        "請先檢查上方結束原因、呼叫結構及工具要求。清單匹配也無法覆蓋這些問題。",
        "위의 종료 사유, 호출 형식, 호출 필수 조건을 확인하세요. 목록이 일치해도 이 문제는 남습니다.",
        "上の終了理由、呼び出し形式と必須条件を確認してください。リストが一致してもこれらの問題は残ります。")}</p>}
      {plan.rows.map((row,i)=><details className={pane.row} key={i} data-expect-row={row.status}>
        <summary>{count} · {row.expected?"#"+row.expected:"—"} / {row.actual?"#"+row.actual:"—"} · {labels[row.status]}
          {row.reordered && <span data-expect-order=""> · {t("次序不符","Out of order","順序不符","순서 불일치","順序違い")}</span>}
        </summary>
        {row.source && <button type="button" className="analysis-action" data-expect-locate="" onClick={()=>locate(row.source)}>{jump}</button>}
        {row.differences.map(d=><p className={pane.flex} key={d.number} data-expect-field={d.issue}>
          <span>#{d.number} · {words.field[d.issue]} · {words.verdict[d.blocking?"fail":"pass"]}</span>
          <button type="button" className="analysis-action" data-expect-value="" onClick={()=>locate(d.source)}>{jump} #{d.number}</button>
        </p>)}
      </details>)}
    </div>}
  </details>;
}
