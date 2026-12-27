"use client";

import { useMemo, useRef, useState } from "react";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { restrictedTask } from "./private-scope";
import type { UpgradePack } from "./upgrade-planner";
import {
  canRewrite, contractHint, hintTypes, pinPrivate, preflightRows, rewritePrivate,
  type Hint, type PreflightRow,
} from "./private-preflight";
import { useHintNames, ClipCheck, FormatCheck } from "./PreflightCheck";
import css from "./PrivatePreflight.module.css";

type Props = {
  pack:UpgradePack; previous?:UpgradePack; busy:boolean; pending:boolean;
  onPending:(value:boolean)=>void; onUpdate:(pack:UpgradePack,undo?:boolean)=>void;
  omitted:Set<string>; onOmit:(ids:string[],exclude:boolean)=>void;
};
type Filter = Hint|"all"|"marked"|"critical";
const action = "analysis-action";

export function PrivatePreflight(props:Props) {
  const t=useInterfaceText();
  const [open,setOpen]=useState(false);
  if (!props.pack.cases.some(c=>!c.choiceRule)) return null;
  return <details className={css.panel} data-private-preflight="" onToggle={e=>{
    setOpen(e.currentTarget.open);
    if (!e.currentTarget.open) props.onPending(false);
  }}>
    <summary>{t("私题检查与修订","Check and revise private tasks","私題檢查與修訂","개인 문항 확인 및 수정","個人の問題を確認・修正")}</summary>
    {open && <Review {...props}/>}
  </details>;
}

function Review(props:Props) {
  const t=useInterfaceText();
  const names=useHintNames();
  const [filter,setFilter]=useState<Filter>("all");
  const [index,select]=useState(0);
  const {pack,busy,pending,omitted,previous}=props;
  const rows=useMemo(()=>preflightRows(pack),[pack]);
  const count=(key:Hint)=>rows.filter(row=>row.marks.some(m=>m.kind===key)).length;
  const marked=rows.filter(r=>r.marks.length);
  const visible=rows.filter(r=>filter==="all" || (filter==="critical" && pack.cases[r.index].critical) ||
    (filter==="marked" && r.marks.length>0) || r.marks.some(m=>m.kind===filter));
  const current=visible.find(r=>r.index===index) ?? visible[0];
  function jump(n:number) {
    setFilter("all"); select(n);
  }
  const ignored=t("已排除","Excluded","已排除","제외됨","除外済み");
  const must=t("必过","Required","必過","필수","必須");
  return <div className={css.body}>
    <p>{t("仅检查当前草稿。提示可能漏检或误报，不代表模型出错。题号按本次导入顺序，不含公开选择题。",
      "Checks run on this draft only. Hints can miss issues or flag valid text. Numbers follow the import order. Public choice tasks are skipped.",
      "僅檢查目前草稿。提示可能漏檢或誤報，不代表模型出錯。題號按匯入順序，不含公開選擇題。",
      "현재 초안만 검사합니다. 누락이나 오탐이 있을 수 있으며 모델 오류를 뜻하지 않습니다. 가져온 순서의 번호를 쓰고 공개 객관식은 제외합니다.",
      "現在の下書きだけを確認します。検出漏れや誤検知もあり、モデルの失敗は示しません。読み込み順の番号で公開選択問題は除きます。")}</p>
    <div className={css.grid}>
      <label>{t("核对项目","Check for","核對項目","확인 항목","確認項目")}
        <select data-find-hint="" disabled={busy || pending} value={filter}
          onChange={e=>{setFilter(e.target.value as Filter); select(-1);}}>
          <option value="all">{t("所有私题","All private tasks","所有私題","모든 개인 문항","個人の問題すべて")} · {rows.length}</option>
          <option value="marked">{t("有提示","With hints","有提示","알림 있음","注意あり")} · {marked.length}</option>
          <option value="critical">{must} · {rows.filter(r=>pack.cases[r.index].critical).length}</option>
          {hintTypes.map(k=><option value={k} key={k} disabled={!count(k)}>{names[k]} · {count(k)}</option>)}
        </select>
      </label>
      <label>{t("导入次序","Import position","匯入次序","가져온 순서","読み込み順")}
        <select data-preflight-task="" value={current?.index ?? ""} disabled={!current || busy || pending}
          onChange={e=>select(Number(e.target.value))}>
          {!current && <option value="">—</option>}
          {visible.map(r=><option value={r.index} key={r.index}>
            #{r.index+1}{pack.cases[r.index].critical && " · "+must}{omitted.has(pack.cases[r.index].caseId) && " · "+ignored}
          </option>)}
        </select>
      </label>
    </div>
    <p role="status">{t("所选任务中有提示","Selected tasks with hints","已選任務中有提示","선택 항목 중 알림 있음","選択中で注意あり")} · {marked.filter(r=>!omitted.has(pack.cases[r.index].caseId)).length}
      {" · "}{t("命中题数","Matching tasks","符合題數","일치 문항","該当する問題")} · {visible.length}
    </p>
    {previous && <div className={css.actions}>
      <button type="button" data-preflight-undo="" className={action} disabled={busy || pending}
        onClick={()=>{props.onUpdate(previous,true);jump(current?.index ?? 0);}}>
        {t("撤回上次修订","Undo last revision","撤回上次修訂","마지막 수정 취소","直前の修正を戻す")}
      </button>
      <span>{t("返回编辑时保留修订并转为 JSON。","Returning to the editor keeps revisions as JSON.","返回編輯時保留修訂並轉為 JSON。",
        "편집기로 돌아가면 수정 사항이 JSON으로 유지됩니다.","編集に戻ると修正が JSON で保持されます。")}</span>
    </div>}
    {current && <ReviewTask {...props} key={current.index} entry={current} jump={jump}/>}
  </div>;
}

function ReviewTask(props:Props & {entry:PreflightRow;jump:(index:number)=>void}) {
  const {entry,pack,omitted,busy,onPending,pending,jump}=props;
  const {index,marks}=entry;
  const row=pack.cases[index];
  const text=row.prompt.replace(/\r\n?/gu,"\n");
  const t=useInterfaceText();
  const {locale}=useLocale();
  const names=useHintNames();
  const input=useRef<HTMLTextAreaElement>(null);
  const [show,reveal]=useState(false);
  const [draft,setDraft]=useState<string>();
  const [error,setError]=useState<"citation"|"draft">();
  const [focusLine,setFocusLine]=useState<number>();
  const value=draft ?? text;
  const editable=canRewrite(pack,index);
  const hint=row.jsonRule && contractHint(row.jsonRule,locale);
  const excluded=omitted.has(row.caseId);
  const locked=restrictedTask(row);
  function change(next:string) {
    setDraft(next);
    setError(undefined);
    setFocusLine(undefined);
    onPending(next!==text);
  }
  function hide() {
    setDraft(undefined); setFocusLine(undefined); setError(undefined);
    reveal(false); onPending(false);
  }
  function locate(start:number,length:number) {
    reveal(true);
    const line=text.slice(0,start).split("\n").length;
    setFocusLine(line);
    requestAnimationFrame(()=>{
      const el=input.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(start,start+length);
      el.scrollTop=Math.max(0,(line-2)*parseFloat(getComputedStyle(el).lineHeight));
    });
  }
  function apply(pin=false) {
    if(busy) return;
    try {
      const revised=pin ? pinPrivate(pack,index,locale) : rewritePrivate(pack,index,value,locale);
      props.onUpdate(revised);
      hide(); jump(index);
    } catch(e) { setError(e instanceof Error && e.message==="citation" ? "citation" : "draft"); }
  }
  const local=t("仅本机","Local only","僅本機","로컬 전용","この端末のみ");
  return <>
    <div className={css.task}>
      <strong>#{index+1} · {entry.lines} {t("行","lines","行","줄","行")} · {entry.count} {t("字符","characters","字元","자","文字")}
        {locked && " · "+local}
      </strong>
      {marks.length ? <ul className={css.marks}>{marks.map(m=><li key={m.kind} data-hint={m.kind}>
        <span>{names[m.kind]}{m.kind==="tool" && " · "+m.length+" UTF-16"}</span>
        {m.peer!==undefined && <button className={action} type="button" data-shared-peer=""
          disabled={busy || pending} onClick={()=>jump(m.peer!)}>
          {t("核对同文题","Compare passage","核對同文題","같은 문단 비교","同じ段落を確認")} #{m.peer+1}
        </button>}
        {!!m.length && <button type="button" data-show-mark={m.kind} className={action} disabled={busy || pending}
          onClick={()=>locate(m.start,m.length)}>
          {t("显示并定位","Reveal and locate","顯示並定位","내용 표시 및 이동","表示して移動")} · {names[m.kind]}
        </button>}
      </li>)}</ul> :
        <p>{t("未匹配已知模式，仍请人工核对。","No pattern matched. Review manually.","未符合已知模式，仍請人工核對。","일치하는 패턴이 없습니다. 직접 확인하세요.","該当なし。目視でも確認してください。")}</p>}
      <div className={css.actions}>
        <button type="button" data-reveal-task="" disabled={busy || pending} className={action}
          aria-expanded={show} onClick={()=>show ? hide() : reveal(true)}>
          {show ? t("隐藏题面","Hide prompt","隱藏題面","문항 숨기기","問題を隠す") :
           t("查看并修订题面","Review and revise prompt","檢視並修訂題目","문항 확인 및 수정","問題を表示・修正")}
        </button>
        <button type="button" data-omit-task="" className={action} disabled={busy || pending}
          onClick={()=>props.onOmit([row.caseId],!excluded)}>
          {excluded ? t("重新纳入本题","Include this task","重新納入本題","이 문항 포함","この問題を含める") :
            t("本次排除此题","Exclude this task","本次排除此題","이번에 제외","今回は除外")}
        </button>
        {!locked && <button type="button" data-pin-task="" className={action} disabled={busy || pending}
          onClick={()=>apply(true)}>
          {t("设为仅本机","Restrict to local","設為僅本機","로컬로 제한","この端末に限定")}
        </button>}
      </div>
      {show && <div className={css.edit}>
        <label>{t("本题全文","Full task","本題全文","전체 문항","問題の全文")}
          <textarea ref={input} dir="auto" rows={6} data-edit-task="" spellCheck={false} autoComplete="off" autoCapitalize="off"
            value={value} readOnly={!editable} disabled={busy} onChange={e=>change(e.target.value)}
            onKeyDown={e=>{if(e.key==="Escape" && !pending) hide();}}/>
        </label>
        {focusLine && <p role="status">{t("定位行号","Located line","定位行號","선택한 줄","該当行")} · {focusLine}</p>}
        {editable ? <>
          <p>{t("应用修订会保留来源、必过标记与判分规则，改为已见、仅本机。请确认原规则仍适用。关闭检查会丢弃未应用的编辑。",
            "Applying keeps source, requirements and grading. The task becomes previously seen and local only. Check the rule still fits. Closing discards uncommitted edits.",
            "套用後保留來源、必過標記與評分規則，改為已見、僅本機。請確認規則仍適用。收合檢查會捨棄未套用的編輯。",
            "적용 시 출처, 필수 표시, 채점 규칙은 유지하고 기존 문항과 로컬 전용으로 설정합니다. 규칙을 확인하세요. 닫으면 미적용 편집은 삭제됩니다.",
            "出典、必須指定、採点規則を保ち、既出かつ端末限定にします。規則の妥当性も確認してください。閉じると未適用の編集は破棄されます。")}</p>
          <div className={css.actions}>
            {hint && !value.includes(hint) && <button type="button" data-stage-rule="" className={action} disabled={busy}
              onClick={()=>change(value.trimEnd()+"\n\n"+hint)}>
              {t("补入字段和类型，不含参考值","Add fields and types without reference values","補入欄位與類型，不含參考值","기준값 없이 필드와 자료형 추가","基準値を除き項目と型を追加")}
            </button>}
            <button type="button" className={action} data-apply-task="" disabled={!pending || busy}
              onClick={()=>apply()}>{t("应用修订","Apply revision","套用修訂","수정 적용","修正を適用")}</button>
            {pending && <button type="button" data-cancel-task="" className={action} disabled={busy} onClick={hide}>
              {t("放弃本题修改","Discard this edit","捨棄本題修改","수정 버리기","この編集を破棄")}
            </button>}
          </div>
        </> : <p>{t("此题关联原题包、历史记录、译本或专用判据。请在来源处修订。","Linked pack, history, translation or special evaluator. Edit the source instead.",
          "此題關聯原題組、歷史、譯本或專用規則，請在來源修訂。","연결된 문제집, 이력, 번역 또는 전용 규칙이 있습니다. 원본에서 수정하세요.","元の問題集、履歴、翻訳、専用規則に関連します。元データで修正してください。")}</p>}
      </div>}
      {error && <p role="alert">{error==="citation" ?
        t("引用或参考答案与新段落不符。请核对原判据。","The revised excerpt conflicts with the reference or quote.","引用或參考答案與新段落不符。",
          "수정한 문단과 인용문 또는 기준 답이 일치하지 않습니다.","修正後の段落が引用または基準回答と一致しません。") :
        t("未应用。请检查空白、重复、个人信息、长度和题包格式。","Unchanged. Check empty or duplicate text, private data, length and pack format.",
          "尚未套用。請檢查空白、重複、個資、長度與格式。","변경되지 않았습니다. 공백, 중복, 개인 정보, 길이와 형식을 확인하세요.","未適用です。空白、重複、個人情報、長さ、形式を確認してください。")}</p>}
    </div>
    {!pending && <>
      <ClipCheck text={text}/>
      {row.jsonRule && <FormatCheck rule={row.jsonRule}/>}
    </>}
  </>;
}
