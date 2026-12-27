"use client";

import { useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { filterReturnRows, nextReturnRows, rowFilters, type DecisionReturn, type ReturnRow, type RowFilter } from "./decision-return";
import css from "./DecisionReturn.module.css";

export function ReturnTasks({result,inspect}:{result:DecisionReturn;inspect:(id:string)=>void}) {
  const t=useInterfaceText();
  const [filter,change]=useState<RowFilter>("all");
  const [ordered,sort]=useState(false);
  const {rows,previous,unmatched}=result.tasks;
  const queue=nextReturnRows(rows);
  const shown=filterReturnRows(ordered?queue:rows,filter);
  const labels:Record<RowFilter,string>={
    all:t("全部个人任务","All personal tasks","全部個人任務","전체 개인 문항","個人タスクすべて"),
    added:t("上次未匹配","No prior match","上次未比對到","이전 문항 없음","前回一致なし"),
    common:t("同题同规则","Same task and rule","同題同規則","동일 문항과 규칙","同じ設問と規則"),
    rule:t("判分规则变化","Scoring rule changed","評分規則變更","채점 규칙 변경","採点規則が変更"),
    coverage:t("入分范围变化","Scope changed","計分範圍變更","채점 범위 변경","集計範囲が変更"),
    hard:t("换标准后硬门槛变化","Gate changes under prior criteria","更換標準後硬門檻改變","이전 기준 적용 시 필수 판정 변경","前の基準で必須条件の結果が変化"),
    score:t("换标准后分差变化","Score changes under prior criteria","更換標準後分差改變","이전 기준 적용 시 점수 차이 변경","前の基準で得点差が変化"),
    priority:t("本次判定依据","Current decision evidence","本次判定依據","이번 판정 근거","今回の判定根拠"),
    uncertain:t("需要核实","Needs verification","需要核對","확인 필요","要確認"),
  };
  const actions={
    dispatch:t("先查请求状态，避免重复发送","Check delivery before retrying","先查請求狀態，避免重複送出","재요청 전에 전송 상태 확인","再送前に送信状況を確認"),
    verify:t("复核答卷和配对证据","Verify answers and pairing","核對答卷及配對依據","답안과 대응 관계 확인","回答と対応関係を確認"),
    rubric:t("先核对参考答案与判据","Check the reference and scoring rule","先核對參考答案與判準","정답과 채점 기준 확인","正解と採点規則を確認"),
    limit:t("核对哪一侧未达标","Check which side missed the limit","核對哪一方未達標","기준에 미달한 쪽 확인","条件未達の側を確認"),
    scope:t("核对来源与留出状态","Check source and holdout status","核對來源與保留狀態","출처와 검증 상태 확인","出典と保留状況を確認"),
    answer:t("核对判分和等待","Check scores and wait times","核對判分和等待","채점과 대기 시간 확인","採点と待ち時間を確認"),
    none:"",
  };
  const types:Record<ReturnRow["now"],string>={
    scored:t("入分范围内","In scope","在計分範圍","채점 대상","集計対象"),
    seen:t("已见来源","Seen source","已見來源","사용한 출처","既出の出典"),
    regression:t("旧错","Regression","舊錯","기존 오류","過去の誤答"),
    outside:t("不计入均分","Outside the mean","不計入平均","평균 제외","平均の対象外"),
    unknown:labels.uncertain,
  };
  const jump=t("查看本次原答","Inspect current answers","查看本次原答","이번 답안 보기","今回の回答を確認");
  return <details className={css.divider} data-return-review="">
    <summary>{t("核对个人任务","Check personal tasks","核對個人任務","개인 문항 확인","個人タスクを確認")} · {rows.length}</summary>
    <div className={css.flow}>
      <p>{t("上次任务 / 本次未能对齐","Prior tasks / unmatched now","上次任務 / 本次未能對齊","이전 문항 / 이번 미대응","前回のタスク / 今回照合できず")} · {previous} / {unmatched}</p>
      <p>{t("按来源、题面、语言和判据核对。多轮合并为一题，公开题和示例不列入。换标准只重算本次答卷。",
        "Match source, prompt, language and rubric. Repeats count once. Public tasks and examples are excluded. Criteria changes here use current answers.",
        "依來源、題面、語言和判準核對。多輪合併成一題，排除公開題及範例。更換標準只重算本次答卷。",
        "출처, 문항, 언어, 기준을 맞춥니다. 반복은 한 번만 세고 공개 문항과 예시는 제외합니다. 기준 변경은 이번 답안에만 적용합니다.",
        "出典・設問・言語・採点規則で照合。反復は 1 問と数え、公開問題や例を除きます。基準変更は今回の回答だけで試算します。")}</p>
      {result.needed>0 && <p className={css.highlight} data-return-needed="">{t("距离本次最低来源数还差","Additional sources needed for this minimum","距本次最低來源數尚差","최소 출처 수까지 부족한 수","最低出典数まであと")} {result.needed} ·
        {" "}{t("重复同一来源不能补足。","Repeating one source does not close this gap.","重複同一來源無法補足。","같은 출처를 반복해도 채워지지 않습니다.","同じ出典の反復では補えません。")}</p>}
      <label>{t("任务范围","Task filter","任務範圍","문항 필터","絞り込み")}
        <select value={filter} data-return-filter="" onChange={e=>change(e.target.value as RowFilter)}>
          {rowFilters.map(k=><option key={k} value={k}>{labels[k]} ({filterReturnRows(ordered?queue:rows,k).length})</option>)}
        </select>
      </label>
      <div className={css.bar}>
        <label><input data-return-queue="" type="checkbox" checked={ordered} onChange={e=>sort(e.target.checked)}/>
          {t("仅列待复核，按优先级排序","Show review queue by priority","僅列待核對，依優先順序","우선순위별 검토 목록","要確認のみ優先順に表示")}</label>
        <span role="status" data-return-count="">{t("匹配任务","Matching tasks","符合任務","일치 문항","該当タスク")} {shown.length} / {rows.length}</span>
      </div>
      {shown.length>0 && <ol className={css.scroll} tabIndex={0} aria-label={labels[filter]}>
        {shown.map(r=><li key={r.ordinal} data-return-row={r.ordinal}>
          <strong>{t("本次","Now","本次","이번","今回")} #{r.ordinal} · {r.previous?
            t("上次","Prior","上次","이전","前回")+" #"+r.previous:"—"} · {labels[r.kind]}</strong>
          <span>{r.was?types[r.was]+" → ":""}{types[r.now]}{r.criticalChanged?" · "+t("关键题设置变化","Critical flag changed","關鍵題設定變更","필수 설정 변경","重要指定の変更"):""}</span>
          {r.excluded && <span>{t("仅换标准也会改变是否入分","Criteria alone change inclusion","只更換標準也會改變是否計分","기준만 바꿔도 채점 대상 변경","基準だけでも対象が変化")}</span>}
          {(["uncertain","hard","score","priority"] as const).filter(k=>r[k] && r.kind!==k).map(k=><span key={k}>{labels[k]}</span>)}
          {actions[r.action] && <span>{actions[r.action]}</span>}
          <button type="button" className="analysis-action" data-return-inspect="" onClick={()=>inspect(r.pairId)}
            aria-label={jump+" #"+r.ordinal+" · "+r.round}>{jump} · {t("轮次","Round","輪次","회차","回")} {r.round}</button>
        </li>)}
      </ol>}
    </div>
  </details>;
}
