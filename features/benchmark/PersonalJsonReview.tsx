import { useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import {
  anonymousChecks, checkViews, defaultPolicy, previewChecks, reviewRows, switches,
  type CheckView, type Completion, type FieldCheck, type JsonPolicy,
} from "./personal-json-check";
import { displayLocalPath, type SourceSpan } from "./personal-json-document";
import { usePersonalJsonText } from "./personal-json-text";
import type { JsonSide } from "./PersonalJsonCheck";
import pane from "./DeviceInsight.module.css";
import css from "./PersonalJsonCheck.module.css";

type Props={checks:FieldCheck[];completion:Completion;locate:(side:JsonSide,span:SourceSpan)=>void};

export function PersonalJsonReview({checks,completion,locate}:Props) {
  const t=useInterfaceText(), words=usePersonalJsonText();
  const [policy,setPolicy]=useState<JsonPolicy>(defaultPolicy);
  const [view,setView]=useState<CheckView>("differences");
  const [paths,reveal]=useState(false);
  const [index,move]=useState(0);
  const [saveError,failed]=useState(false);
  const summary=previewChecks(checks,policy,completion);
  const filtered=reviewRows(view,summary);
  const pos=Math.max(0,Math.min(index,filtered.length-1));
  const row=filtered[pos];
  const pending=completion!=="complete";
  const outcome=(accepted:boolean)=>words.verdict[accepted?"pass":"fail"];
  function rules(next:JsonPolicy) {
    setPolicy(next);move(0);failed(false);
  }
  function optional(id:number) {
    const selected=policy.optional;
    setPolicy({...policy,optional:selected.includes(id) ? selected.filter(n=>n!==id) : [...selected,id]});
    failed(false);
  }
  function save() {
    try {
      const blob=new Blob([JSON.stringify(anonymousChecks(summary))],{type:"application/json"});
      const url=URL.createObjectURL(blob);
      setTimeout(()=>URL.revokeObjectURL(url),1500);
      const a=document.createElement("a");
      a.href=url;
      a.download="json-example-counts.json";
      a.click();
      failed(false);
    } catch { failed(true); }
  }
  return <div className={css.results}>
    <p>{t(
      "默认按字段类型、值和数组位置核对。数值精确比较，1.20 和 1.2 相等。对象键顺序不影响默认结果。缺少整组字段只记一处。",
      "Defaults compare types, values and array positions. Numbers are exact, so 1.20 equals 1.2. Object key order is ignored. A missing group counts once.",
      "預設依欄位型別、值及陣列位置核對。數值精確比較，1.20 與 1.2 相等。物件鍵順序不影響預設結果。缺少整組欄位只計一處。",
      "기본값은 유형, 값, 배열 위치를 확인합니다. 수치상 1.20과 1.2는 같습니다. 객체 키 순서는 무시하고 누락된 그룹은 한 건으로 셉니다.",
      "標準では型、値、配列位置を照合します。数値は厳密に比較し、1.20 と 1.2 は同値です。キーの順序は問わず、グループ全体の欠落は1件とします。")}</p>
    <div role="status" className={css.status}>
      <div className={css.scores}>
        {(["base","trial"] as const).map(k=><div key={k} data-json-verdict={k} data-result={summary[k]}>
          <span>{words[k]}</span>
          <strong>{words.verdict[summary[k]]}</strong>
          <div>{t("不符项","Mismatches","不符項目","불일치","不一致")} · {k==="base"?summary.baseline:summary.remaining}</div>
        </div>)}
      </div>
      {pending && <p data-json-pending={completion}>{completion==="partial"
        ? t("片段只供排查。请核对完整输出后再判定。","Partial output. Review differences only. Check the full reply before grading.","片段僅供排查。請核對完整輸出後再判定。","일부 응답은 진단만 합니다. 전체 출력을 확인한 후 판정하세요.","断片は確認用です。完全な出力で判定してください。")
        : t("请先确认输出完整，才能判定或导出。","Confirm the output is complete before grading or exporting.","請先確認輸出完整，才能判定或匯出。","판정 또는 내보내기 전에 완전한 출력인지 확인하세요.","判定や書き出しの前に出力が完全か確認してください。")}</p>}
      <div>{t("试算放行","Allowed in trial","試算放行","시험 규칙으로 허용","試算で許可")} {summary.waived}
        {" · "}{t("新增不符","New mismatches","新增不符","새 불일치","新たな不一致")} {summary.added}
        {" · "}{t("已设为可省略","Optional fields","已設為可省略","선택 필드","省略可能")} {policy.optional.length}</div>
    </div>

    <fieldset className={css.rules}>
      <legend>{t("试算接收条件","Try acceptance rules","試算接收條件","허용 규칙 시험","受け入れ条件を試す")}</legend>
      {switches.map(key=><label key={key}>
        <input type="checkbox" data-json-rule={key} checked={policy[key]} onChange={e=>rules({...policy,[key]:e.target.checked})}/>
        {words.policy[key]}
      </label>)}
      <button type="button" className="analysis-action" data-json-reset="" onClick={()=>{rules(defaultPolicy);setView("differences");}}>
        {t("恢复默认规则","Reset rules","還原預設規則","기본 규칙 복원","標準に戻す")}
      </button>
    </fieldset>

    <div className={pane.box}>
      <label>{t("复查范围","Review scope","複查範圍","검토 범위","確認範囲")}
        <select data-json-view="" value={view} onChange={e=>{setView(e.target.value as CheckView);move(0);}}>
          {checkViews.map(k=><option key={k} value={k}>{words.views[k]} · {reviewRows(k,summary).length}</option>)}
        </select>
      </label>
      <label className={css.show}>
        <input type="checkbox" data-json-paths="" checked={paths} onChange={e=>reveal(e.target.checked)}/>
        {t("显示本地字段路径","Show field paths","顯示本機欄位路徑","필드 경로 표시","項目パスを表示")}
      </label>
    </div>
    <div className={css.review}>
      <div className={pane.flex}>
        <button type="button" className="analysis-action" data-json-prev="" disabled={!pos} onClick={()=>move(pos-1)}>
          {t("上一项","Previous","上一項","이전","前へ")}
        </button>
        <span>{row?pos+1:0} / {filtered.length}</span>
        <button type="button" className="analysis-action" data-json-next="" disabled={pos+1>=filtered.length} onClick={()=>move(pos+1)}>
          {t("下一项","Next","下一項","다음","次へ")}
        </button>
      </div>
      <div role="status">
        {row ? <div data-json-issue={row.issue}>
          <strong>#{row.id} · {words.field[row.issue]}</strong>
          <div>{words.base} · {outcome(row.base)}　{words.trial} · {outcome(row.trial)}</div>
        </div> : t("没有匹配项。","No matching checks.","沒有符合的項目。","일치하는 항목이 없습니다.","該当項目なし。")}
      </div>
      {row?.issue==="missing" && <label className={css.show}>
        <input type="checkbox" data-json-optional="" checked={policy.optional.includes(row.id)} onChange={()=>optional(row.id)}/>
        {t("只允许省略此字段","Allow omission of this field","只允許省略此欄位","이 필드의 생략 허용","この項目のみ省略を許可")} #{row.id}
      </label>}
      {row && (["expected","observed"] as const).map(side=>{
        const span=row[side];
        if (!span) return null;
        return <div className={pane.flex} key={side}>
          <button type="button" data-json-locate={side} className="analysis-action" onClick={()=>locate(side,span)}>
            {t("选中原文","Select source","選取原文","원문 선택","原文を選択")} · {words[side]}
          </button>
          {paths && <bdi dir="ltr" className={css.path}>{displayLocalPath(span.path)}</bdi>}
        </div>;
      })}
    </div>
    <div className={pane.flex}>
      <button type="button" className="analysis-action" data-json-export="" disabled={pending} onClick={save}>
        {t("仅下载匿名计数","Download counts only","僅下載匿名計數","집계만 다운로드","件数のみ保存")}
      </button>
      <span>{t("不含字段、路径或原文。","No fields, paths or source text.","不含欄位、路徑或原文。","필드, 경로, 원문 제외","項目名、パス、原文は含みません。")}</span>
    </div>
    {saveError && <p role="alert">{t("下载失败，请重试。","Download failed. Try again.","下載失敗，請重試。","다운로드 실패. 다시 시도하세요.","保存できません。再試行してください。")}</p>}
  </div>;
}
