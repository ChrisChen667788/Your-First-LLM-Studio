"use client";

import { useEffect,useRef,useState } from "react";
import { useInterfaceText,useLocale } from "@/components/layout/LocaleProvider";
import { advice,reportIndex } from "./report-labels";
import {
  compareDecisionSummaries,directions,makeDecisionSummary,readDecisionSummary,summaryBytes,summaryKeys,
  summaryPattern,writeDecisionSummary,type DecisionSummary as Summary,type SummaryIssue,type SummaryKey,
} from "./decision-summary";
import type { DecisionReturn } from "./decision-return";
import css from "./DecisionReturn.module.css";
import styles from "./DecisionSummary.module.css";

export function DecisionSummary({result}:{result:DecisionReturn}) {
  const t=useInterfaceText();
  const [open,toggle]=useState(false);
  return <details className={css.divider} data-decision-summary="" onToggle={e=>toggle(e.currentTarget.open)}>
    <summary>{t("带走判定摘要","Take a decision summary","帶走判定摘要","판정 요약 가져가기","判定の概要を持ち出す")}</summary>
    {open && <SummaryFiles result={result}/>}
  </details>;
}

function SummaryFiles({result}:{result:DecisionReturn}) {
  const t=useInterfaceText();
  const [issue,fail]=useState<SummaryIssue|"save">();
  const [reference,setReference]=useState<Summary>();
  const [reading,wait]=useState(false);
  const [onlyChanges,filter]=useState(false);
  const trigger=useRef<HTMLButtonElement>(null);
  const picker=useRef<HTMLInputElement>(null);
  const ticket=useRef(0);
  useEffect(()=>()=>{ticket.current++;},[]);
  const current=makeDecisionSummary(result);
  const comparison=reference && compareDecisionSummaries(current,reference);
  const issues:Record<SummaryIssue|"save",string>={
    size:t("请选择非空且不超过 1 KiB 的摘要。","Choose a nonempty summary up to 1 KiB.","請選擇非空且不超過 1 KiB 的摘要。","비어 있지 않은 1 KiB 이하 요약을 선택하세요.","空ではない 1 KiB 以下の概要を選んでください。"),
    format:t("文件格式不符。请使用此处保存的原始 JSON 摘要。","Use an original JSON summary saved here.","檔案格式不符。請使用此處儲存的原始 JSON 摘要。","여기에서 저장한 원본 JSON 요약을 사용하세요.","ここで保存した元の JSON 概要を選んでください。"),
    version:t("不兼容的摘要版本，请用同一版本重新导出。","Incompatible summary version. Export again in the same version.","摘要版本不相容，請使用相同版本重新匯出。","호환되지 않는 버전입니다. 같은 버전으로 다시 내보내세요.","対応しない概要です。同じバージョンで再度書き出してください。"),
    inconsistent:t("判定或题数不一致，已停止对照。请核对原报告。","Inconsistent decisions or counts. Check the original reports.","判定或題數不一致，已停止比對。請核對原報告。","판정이나 문항 수가 맞지 않습니다. 원본을 확인하세요.","判定または件数が一致しません。元の記録を確認してください。"),
    save:t("无法生成摘要。请重读两份原报告。","Could not create a summary. Reload both reports.","無法產生摘要。請重新讀取兩份原報告。","요약을 만들 수 없습니다. 두 기록을 다시 여세요.","概要を作成できません。両方の記録を読み直してください。"),
  };
  function clear() {
    ticket.current++;
    fail(undefined);setReference(undefined);filter(false);wait(false);
    trigger.current?.focus();
  }
  async function read(file:File) {
    clear();
    const request=ticket.current;
    if(!file.size || file.size>summaryBytes) return fail("size");
    wait(true);
    try {
      const source=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
      if(request!==ticket.current) return;
      const data=readDecisionSummary(source);
      if("issue" in data) fail(data.issue);
      else setReference(data.data);
    } catch {
      if(request===ticket.current) fail("format");
    } finally {
      if(request===ticket.current) wait(false);
    }
  }
  function save() {
    try {
      const url=URL.createObjectURL(new Blob([writeDecisionSummary(result)],{type:"application/json"}));
      try {
        const link=document.createElement("a");
        link.href=url;
        link.download="decision-summary.json";
        link.click();
        if(issue==="save") fail(undefined);
      } finally {setTimeout(()=>URL.revokeObjectURL(url),1000);}
    } catch {fail("save");}
  }
  const open=t("选取另一份摘要","Open another summary","選取另一份摘要","다른 요약 선택","別の概要を選択");
  return <div className={css.flow}>
    <p>{t("文件只含下方本次判定方向、计数和变化标记，不含题面、答案、标识或原始分数。小样本仍可能被认出，请先核对。",
      "Only the current column’s directions, counts and change flags are saved. No prompts, answers, IDs or scores. Review small groups for identifying patterns.",
      "檔案只含下方本次判定方向、計數和變化標記，不含題面、答案、識別碼或原始分數。小樣本仍可能被認出，請先核對。",
      "이번 열의 판정 방향, 개수, 변경 표시만 저장합니다. 문항, 답변, 식별자와 점수는 없습니다. 소수 표본은 식별될 수 있으니 확인하세요.",
      "今回の判定方向、件数、変更の有無だけを保存します。問題文、回答、識別子、得点は含みません。少数の内訳にはご注意ください。")}</p>
    <div className={css.bar}>
      <button type="button" className="analysis-action" data-summary-open="" ref={trigger}
        onClick={()=>picker.current?.click()}>{open}</button>
      <input hidden ref={picker} type="file" data-summary-file="" accept=".json,application/json" aria-label={open}
        onChange={e=>{
          const file=e.currentTarget.files?.[0];
          e.currentTarget.value="";
          if(file) void read(file);
        }}/>
      {(reference || reading || issue) && <button type="button" className="analysis-action" data-summary-clear="" onClick={clear}>
        {reading?t("取消","Cancel","取消","취소","キャンセル"):t("清除参考","Clear reference","清除參考","참조 지우기","参照を消去")}
      </button>}
    </div>
    {reading && <span role="status">{t("读取中…","Reading…","讀取中…","읽는 중…","読み込み中…")}</span>}
    {issue && <p role="alert" data-summary-issue={issue}>{issues[issue]}</p>}
    {comparison && <>
      <div className={css.highlight} data-summary-compare="" role="status">
        <strong>{comparison.changed.length?
          t("不同项","Different fields","不同項目","차이 항목","異なる項目")+" · "+comparison.changed.length:
          t("汇总值一致，无法确认是否同一次运行。","Matching totals cannot identify the same run.","彙總值一致，無法確認是否同一次執行。","합계가 같아도 동일한 실행인지는 알 수 없습니다.","集計値の一致だけでは同じ実行と確認できません。")}</strong>
        <p>{t("只对照汇总值。来源、设备、题目和标准详情不可核验，不合并计数或调整判定。",
          "Compare totals only. Origin, device, tasks and exact criteria are unverified. No pooling or changes to decisions.",
          "只比對彙總值。來源、裝置、題目和標準細節無法核實，不合併計數或調整判定。",
          "합계만 비교합니다. 출처, 기기, 문항, 세부 기준은 확인할 수 없습니다. 합치거나 판정을 바꾸지 않습니다.",
          "集計値だけを比較します。出所、端末、設問、基準の詳細は確認できません。集計の統合や判定の変更は行いません。")}</p>
        {comparison.locked && <p data-summary-locked="">{t("含独立确认，缺少交叉试算。","Confirmation omits criteria swaps.","含獨立確認，缺少交叉試算。","독립 확인에는 교차 계산이 없습니다.","独立確認には基準の入れ替えがありません。")}</p>}
        {comparison.evidence && <p data-summary-evidence="">{t("存在证据或来源缺口。","Evidence or source coverage is incomplete.","存在證據或來源缺口。","근거나 출처가 부족합니다.","根拠または出典が不足しています。")}</p>}
        {comparison.conditions && <p data-summary-conditions="">{t("运行条件有变化，或标准变化项数不同。","Run settings changed or the counts of changed criteria differ.","執行條件有變更，或標準變化項數不同。","실행 조건이 바뀌었거나 변경 기준 수가 다릅니다.","実行条件が変化したか基準の変更数が異なります。")}</p>}
        {comparison.coverage && <p data-summary-coverage="">{t("两份摘要的题量或配对构成不同。","Task totals or matching counts differ.","兩份摘要的題量或配對組成不同。","문항 수나 대응 구성이 다릅니다.","設問数または照合の内訳が異なります。")}</p>}
      </div>
      <div className={css.bar}>
        <label><input type="checkbox" data-summary-changes="" checked={onlyChanges}
          onChange={e=>filter(e.target.checked)}/>{t("只看不同项","Differences only","只看不同項目","차이만 보기","差分のみ")}</label>
      </div>
    </>}
    <Preview current={current} reference={reference} changed={comparison?.changed} onlyChanges={onlyChanges}/>
    <div className={css.bar}>
      <button type="button" className="analysis-action" data-summary-save="" disabled={reading} onClick={save}>
        {t("下载本次完整摘要","Download full current summary","下載本次完整摘要","이번 전체 요약 다운로드","今回の全項目をダウンロード")}
      </button>
      <span>JSON · ≤ 1 KiB</span>
    </div>
  </div>;
}

type PreviewProps={current:Summary;reference?:Summary;changed?:SummaryKey[];onlyChanges:boolean};
function Preview({current,reference,changed,onlyChanges}:PreviewProps) {
  const t=useInterfaceText();
  const {locale}=useLocale();
  const index=reportIndex(locale);
  const labels:Record<SummaryKey,string>={
    previous:t("上次原判","Prior decision","上次原判","이전 판정","前回の判定"),
    current:t("本次原判","Current decision","本次原判","이번 판정","今回の判定"),
    previousWithCurrent:t("上次套用本次标准","Prior with current criteria","上次套用本次標準","이전에 이번 기준 적용","前回に今回の基準を適用"),
    currentWithPrevious:t("本次套用上次标准","Current with prior criteria","本次套用上次標準","이번에 이전 기준 적용","今回に前回の基準を適用"),
    criteriaChanges:t("变更的判定设置数","Criteria changed","變更的判定設定數","변경된 판정 기준 수","変更した基準の数"),
    conditionsChanged:t("运行设置有变化","Run settings changed","執行設定有變更","실행 설정 변경","実行条件の変更"),
    priorTasks:t("上次个人题数","Prior personal tasks","上次個人題數","이전 개인 문항 수","前回の個人タスク数"),
    priorUnmatched:t("上次未能对齐","Prior unmatched","上次未能對齊","이전 미대응","前回未照合"),
    tasks:t("本次个人题数","Current personal tasks","本次個人題數","이번 개인 문항 수","今回の個人タスク数"),
    common:t("题目和规则相同","Task and rule matched","題目和規則相同","문항과 규칙 일치","設問・規則が一致"),
    ruleChanged:t("同题判据改变","Matched with rule changes","同題判準變更","규칙이 변경된 문항","採点規則を変更"),
    added:t("本次无旧题匹配","No prior match","本次無舊題匹配","이전 대응 없음","前回に一致なし"),
    uncertain:t("配对不确定","Pairing uncertain","配對不確定","대응 불확실","照合が不確実"),
    needsReview:t("待复核题数","Tasks to review","待核對題數","검토할 문항 수","要確認の設問数"),
    sourceGap:t("本次缺少来源数","Sources still needed","本次缺少來源數","부족한 출처 수","不足する出典数"),
  };
  const patterns:Record<ReturnType<typeof summaryPattern>,string>={
    unchanged:t("判定类别一致","Same decision category","判定類別一致","판정 유형 동일","判定が一致"),
    policy:t("随标准改变","Changes with criteria","隨標準改變","판정 기준에 따라 변경","基準で変化"),
    run:t("随运行改变","Changes between runs","隨執行改變","실행에 따라 변경","実行で変化"),
    mixed:t("两者都影响","Both matter","兩者都影響","두 요소 모두 영향","双方で変化"),
    masked:t("原判相同，试算有变化","Same decisions, different replay","原判相同，試算有變化","같은 판정, 다른 재계산","元の判定は同じ、試算に差"),
    unproven:advice.insufficient[index],
    locked:t("独立确认","Confirmation","獨立確認","독립 확인","独立確認"),
  };
  function format(data:Summary,k:SummaryKey) {
    if(k==="conditionsChanged") return data[k]?t("有","Yes","有","예","あり"):t("无","No","無","아니요","なし");
    if(k==="previous" || k==="current" || k==="previousWithCurrent" || k==="currentWithPrevious") {
      const code=data[k];
      return code===null?t("未试算","Not replayed","未試算","계산 안 함","試算なし"):advice[directions[code]][index];
    }
    return data[k].toLocaleString(locale);
  }
  const columns=reference?[current,reference]:[current];
  const shown=onlyChanges && changed ? changed : summaryKeys;
  return <div className={styles.preview}>
    <p>{t("本次摘要","Current summary","本次摘要","이번 요약","今回の概要")} · {patterns[summaryPattern(current)]}
      {reference && <> / {t("参考摘要","Reference summary","參考摘要","참조 요약","参照概要")} · {patterns[summaryPattern(reference)]}</>}</p>
    {shown.length>0 && <table data-summary-table="">
      <caption>{t("判定和计数","Decisions and counts","判定與計數","판정과 개수","判定と件数")} · v1</caption>
      <thead><tr><th scope="col">{t("项目","Field","項目","항목","項目")}</th>
        <th scope="col">{t("本次摘要","Current summary","本次摘要","이번 요약","今回の概要")}</th>
        {reference && <th scope="col">{t("参考摘要","Reference summary","參考摘要","참조 요약","参照概要")}</th>}</tr></thead>
      <tbody>{shown.map(k=><tr key={k} data-summary-row={k} data-changed={changed?.includes(k)}>
        <th scope="row">{labels[k]}{changed?.includes(k) && <span className={styles.diff}> · {t("不同","Diff","不同","차이","差分")}</span>}</th>
        {columns.map((source,i)=><td key={i}>{format(source,k)}</td>)}
      </tr>)}</tbody>
    </table>}
    {!shown.length && <p role="status">{t("没有不同项。","No differences.","沒有差異。","차이가 없습니다.","差はありません。")}</p>}
  </div>;
}
