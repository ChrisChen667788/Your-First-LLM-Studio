"use client";

import { useEffect, useRef, useState } from "react";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import {
  canTrace, checkDecisionReturn, type ActiveReturn, type DecisionReturn as Result, type ReadDecision,
  type ReturnIssue, type Setting,
} from "./decision-return";
import { advice, reportIndex } from "./report-labels";
import { DecisionSummary } from "./DecisionSummary";
import { ReturnTasks } from "./DecisionReturnTasks";
import css from "./DecisionReturn.module.css";

type Props=ActiveReturn & {inspect:(id:string)=>void};
export function DecisionReturn(props:Props) {
  const t=useInterfaceText();
  const [open,expand]=useState(false);
  if(!canTrace(props.session,props.input.log)) return null;
  return <details data-decision-return="" className={"analysis-pane "+css.panel} onToggle={e=>expand(e.currentTarget.open)}>
    <summary>{t("两次都按同一标准，会怎么选？","What if both runs used the same criteria?",
      "兩次都用同一標準，會怎麼選？","두 평가에 같은 기준을 적용하면?","両方を同じ基準で選んだら？")}</summary>
    {open && <Reader {...props}/>}
  </details>;
}

function Reader(props:Props) {
  const t=useInterfaceText();
  const [reading,setReading]=useState(false);
  const [receipt,setReceipt]=useState<{source:Props;data:ReadDecision}>();
  const current=useRef<AbortController|null>(null);
  const loadButton=useRef<HTMLButtonElement>(null);
  const {scene,input,session}=props;
  // Changing a vote or a frozen log invalidates a pending read and the old projection.
  useEffect(()=>{
    setReading(false);
    setReceipt(undefined);
    return ()=>{current.current?.abort();current.current=null;};
  },[scene,input,session]);
  const data=receipt?.source.scene===scene && receipt.source.input===input && receipt.source.session===session
    ? receipt.data : undefined;
  const warnings:Record<ReturnIssue,string>={
    link:t("原报告已更换答卷或运行编号，请从历史重新打开。","The prior run or answer log changed. Reopen it from history.","原報告的答卷或執行編號已變更，請從歷史重新開啟。","이전 실행 또는 답안 기록이 변경됐습니다. 기록에서 다시 여세요.","以前の実行や回答記録が変わりました。履歴から開き直してください。"),
    scope:t("项目或题包系列不一致，无法对照。","The project or task series differs.","專案或題包系列不同，無法對照。","프로젝트나 문항 묶음이 다릅니다.","プロジェクトまたは問題集の系列が異なります。"),
    unfinished:t("仅对照已完成的完整计划。请先核实中断或补测。","Full, completed plans only. Check interruptions and supplements.","只能對照已完成的完整計畫，請核對中斷或補測。","완료된 전체 계획이 필요합니다. 중단이나 추가 평가를 확인하세요.","完了した計画が必要です。中断や追加測定を確認してください。"),
    manifest:t("无法核对运行前锁定的设置，请检查报告来源。","Could not verify the frozen settings. Check the report source.","無法核對執行前鎖定的設定，請檢查報告來源。","고정된 설정을 확인할 수 없습니다. 기록 출처를 확인하세요.","固定した設定を検証できません。記録の出所を確認してください。"),
    scene:t("两次都需要有这个场景的个人任务。","Both runs need personal tasks in this scenario.","兩次都需要這個情境的個人任務。","두 평가 모두 이 시나리오의 개인 문항이 필요합니다.","両方にこの場面の個人タスクが必要です。"),
    blind:t("请先完成两份报告中这个场景的盲评。跳过的题目仍需核实。","Finish blind review in both runs, including skipped pairs.","請先完成兩份報告中這個情境的盲評，略過的題目仍需核對。","건너뛴 항목을 포함해 양쪽 블라인드 평가를 마치세요.","スキップした設問も含め、両方の匿名評価を完了してください。"),
    consent:t("上次含已完成的盲评。显示结果会揭示当时的评选方向。","The previous run has completed blind reviews. Showing results reveals their direction.","上次含已完成的盲評，顯示結果會揭露當時的評選方向。","이전 블라인드 평가가 완료됐습니다. 결과를 열면 선택 방향이 공개됩니다.","前回は匿名評価済みです。表示すると選択の方向がわかります。"),
    anchor:t("本次结果无法按预设条件重现，请重新打开原报告。","Could not reproduce the current decision. Reopen the report.","本次結果無法按預設條件重現，請重新開啟報告。","현재 판정을 재현할 수 없습니다. 기록을 다시 여세요.","今回の結果を再現できません。記録を開き直してください。"),
    unavailable:t("未能读取或验证上次的报告。请核对本机历史后重试。","Could not load or verify the previous report. Check local history and retry.","無法讀取或驗證上次報告，請核對本機歷史後重試。","이전 결과를 읽거나 확인하지 못했습니다. 로컬 기록을 확인하고 다시 시도하세요.","前回の記録を検証できません。端末の履歴を確認して再試行してください。"),
  };
  function clear() {
    current.current?.abort();
    current.current=null;
    setReceipt(undefined);setReading(false);
    requestAnimationFrame(()=>loadButton.current?.focus());
  }
  async function read(reveal=false) {
    const id=session.plan.input.reuseOf?.id;
    if(!id) return;
    current.current?.abort();
    const request=new AbortController();
    current.current=request;
    setReceipt(undefined);setReading(true);
    const timer=setTimeout(()=>request.abort(),15000);
    try {
      const response=await fetch("/api/benchmarks/upgrade?"+new URLSearchParams({id}),{
        cache:"no-store",redirect:"error",signal:request.signal,
      });
      if(!response.ok) throw Error();
      const prior=await response.json();
      if(current.current!==request) return;
      const result=await checkDecisionReturn(props,prior,reveal);
      if(request.signal.aborted) throw Error();
      if(current.current===request) setReceipt({source:props,data:result});
    } catch {
      if(current.current===request) setReceipt({source:props,data:{issue:"unavailable"}});
    } finally {
      clearTimeout(timer);
      if(current.current===request) {setReading(false);current.current=null;}
    }
  }
  const issue=data && "issue" in data ? data.issue : null;
  return <div className={css.flow}>
    <p>{t("读取相连的上次报告。沿用每次运行前的标准和目前保存的评分，不调用模型，不改写判定。",
      "Open the linked run. Each replay uses its original criteria and the latest saved reviews. No model calls or saved changes.",
      "讀取相連的上次報告。沿用各次執行前的標準和目前儲存的評分，不呼叫模型，不改寫判定。",
      "연결된 이전 기록을 읽습니다. 각 실행 전 기준과 마지막으로 저장한 평가를 사용합니다. 모델 호출이나 저장은 없습니다.",
      "前回の記録を読み込みます。各回の事前基準と保存済みの最新評価を使い、モデル呼び出しや上書きは行いません。")}</p>
    <div className={css.bar}>
      <button ref={loadButton} type="button" className="analysis-action" data-return-load=""
        disabled={reading} onClick={()=>void read(issue==="consent")}>
        {issue==="consent"?t("显示上次盲评结论","Reveal previous decision","顯示上次盲評判定","이전 판정 공개","前回の判定を表示"):
          reading?t("核对中…","Checking…","核對中…","확인 중…","確認中…"):
          data?t("重新核对","Refresh comparison","重新核對","다시 확인","再確認"):
          t("核对上次判定","Check prior decision","核對上次判定","이전 판정 확인","前回の判定を確認")}
      </button>
      {(reading || data) && <button type="button" className="analysis-action" data-return-clear="" onClick={clear}>
        {reading?t("取消","Cancel","取消","취소","キャンセル"):t("清除对照","Clear comparison","清除對照","비교 지우기","比較を消去")}
      </button>}
    </div>
    {issue && <p role="status" data-return-issue={issue}>{warnings[issue]}</p>}
    {data && "result" in data && <Comparison result={data.result} inspect={props.inspect}/>}
  </div>;
}

function Comparison({result:r,inspect}:{result:Result;inspect:Props["inspect"]}) {
  const t=useInterfaceText();
  const {locale}=useLocale();
  const index=reportIndex(locale);
  const current=t("本次标准","Current criteria","本次標準","이번 기준","今回の基準");
  const prior=t("上次标准","Prior criteria","上次標準","이전 기준","前回の基準");
  const summaries:Record<Result["pattern"],string>={
    policy:t("换用另一套标准，两份答卷的判定都随之改变。","Switching criteria changes the decision for both runs.",
      "換用另一套標準，兩份答卷的判定都隨之改變。","기준을 바꾸면 두 기록 모두 판정이 달라집니다.","基準を替えると両方の判定が変わります。"),
    run:t("用任一套标准，两次判定都不同。请核对答卷和测试条件。","The runs differ under either set of criteria. Check answers and test conditions.",
      "採用任一套標準，兩次判定都不同。請核對答卷與測試條件。","어느 기준에서도 두 판정이 다릅니다. 답안과 실행 조건을 확인하세요.","どちらの基準でも判定が異なります。回答と実行条件を確認してください。"),
    mixed:t("更换标准和更换答卷都可能改变判定。","Both the criteria and the run can change the decision.",
      "更換標準與答卷都可能改變判定。","기준과 답안 모두 판정에 영향을 줍니다.","基準と回答の両方で判定が変わります。"),
    masked:t("两次原判相同，交叉试算出现不同判定。","Original decisions agree, but swapping criteria can change the result.",
      "兩次原判相同，交叉試算出現不同判定。","원래 판정은 같지만 기준을 바꾸면 달라질 수 있습니다.","元の判定は同じですが、基準の入れ替えで変わります。"),
    unchanged:t("两套标准下，两份答卷得出同类判定。","The decision category matches across runs and criteria.",
      "兩套標準下，兩份答卷的判定類別相同。","두 기준과 두 기록에서 판정 유형이 같습니다.","両方の基準で判定の種類が一致しました。"),
    unproven:t("至少一项证据不足。先补齐缺口，再解释变化。","At least one result lacks evidence. Resolve gaps before interpreting the change.",
      "至少一項證據不足。先補齊缺口，再解釋變化。","근거가 부족한 결과가 있습니다. 누락부터 보완하세요.","根拠が不足した結果があります。まず不足を補ってください。"),
    locked:t("独立确认保留各自原判，不在事后交换标准。","Independent confirmation keeps each decision under its original criteria.",
      "獨立確認保留各自原判，不在事後交換標準。","독립 확인은 각 기록의 원래 기준만 사용합니다.","独立確認では各回の当初基準のみを使います。"),
  };
  const outcome=(x:Result["now"])=>advice[x.verdict][index];
  return <>
    <div role="status" data-return-pattern={r.pattern} className={css.highlight}>
      <strong>{summaries[r.pattern]}</strong>
      <span>{outcome(r.before)} → {outcome(r.now)}</span>
    </div>
    <RunConditions result={r}/>
    <div className={css.matrix}>
      {[
        {name:t("上次答卷","Previous answers","上次答卷","이전 답안","前回の回答"),original:r.before,other:r.previousUnderNew,old:true},
        {name:t("本次答卷","Current answers","本次答卷","이번 답안","今回の回答"),original:r.now,other:r.currentUnderOld,old:false},
      ].map(row=><section key={row.name} className={css.card}>
        <strong>{row.name}</strong>
        {([true,false] as const).map(old=>{
          const original=row.old===old,x=original?row.original:row.other;
          return x && <div key={String(old)} data-return-cell={original?"original":"trial"} className={css.cell}>
            <span>{old?prior:current} · {original?t("原标准","Original","原標準","원래 기준","元の基準"):
              t("试算","Replay","試算","가정","試算")}</span>
            <strong>{outcome(x)}</strong>
            <span>{t("计分来源","Sources","計分來源","출처","出典")} {x.sources} · {t("证据缺口","Gaps","證據缺口","누락","不足")} {x.gaps}</span>
            <span>{t("候选触发硬门槛的轮次","Candidate gate failures","候選觸發硬門檻的次數","후보 필수 기준 미달","候補が必須条件を満たさない回数")} {x.hard}</span>
          </div>;
        })}
      </section>)}
    </div>
    <Settings result={r}/>
    <ReturnTasks result={r} inspect={inspect}/>
    <DecisionSummary result={r}/>
  </>;
}

function RunConditions({result:{config:r}}:{result:Result}) {
  const t=useInterfaceText();
  const labels={
    contextWindow:t("上下文","Context","上下文","문맥","コンテキスト"),
    maxTokens:t("输出上限","Output limit","輸出上限","출력 상한","出力上限"),
    thinkingMode:t("思考模式","Thinking mode","思考模式","사고 모드","思考モード"),
    changeKind:t("对照类型","Comparison type","對照類型","비교 유형","比較の種類"),
  };
  const changes=r.changed.map(k=>labels[k]);
  if(r.rounds) changes.push(t("轮数","Rounds","輪數","회차 수","回数"));
  if(r.mode) changes.push(t("抽题模式","Sampling plan","抽題模式","표본 추출","抽出方式"));
  if(r.candidate) changes.push(t("候选配置","Candidate","候選設定","후보 설정","候補の設定"));
  if(r.baseline==="changed") changes.push(t("基线配置","Baseline","基準設定","기준 설정","ベースライン"));
  if(r.baseline==="promoted") changes.push(t("上次候选成为本次基线","Prior candidate is now the baseline","上次候選成為本次基準","이전 후보가 이번 기준 모델","前回の候補が今回の基準"));
  return <div className={css.flow}>
    {changes.length>0 && <p data-return-config=""><strong>{t("运行设置变化","Run changes","執行設定變化","실행 설정 변경","実行条件の変更")}</strong> · {changes.join(" / ")}</p>}
    <p className="analysis-note">{t("保留或换用均相对于各自基线。同类判定可能选中不同模型，无法由此推断单一原因。",
      "Each run uses its own baseline. Matching decisions can select different models. No single cause is established.",
      "保留或換用均相對於當時的基準。同類判定可能選中不同模型，無法由此推斷單一原因。",
      "각 실행의 기준 모델이 다를 수 있습니다. 같은 판정도 다른 모델을 뜻할 수 있으며 단일 원인을 입증하지 않습니다.",
      "各回の基準に対する判断です。同じ判定でも選ぶモデルが異なる場合があり、単独の原因は特定できません。")}</p>
  </div>;
}

function Settings({result:r}:{result:Result}) {
  const t=useInterfaceText();
  const {locale}=useLocale();
  const labels:Record<Setting,string>={
    minGain:t("最低改善幅度","Minimum gain","最低改善幅度","최소 개선 폭","改善幅の下限"),
    minimumQuality:t("最低通过率","Minimum pass rate","最低通過率","최소 통과율","合格率の下限"),
    maxQualityLoss:t("可容忍质量下降","Allowed quality loss","可容許品質下降","허용 품질 하락","品質低下の許容幅"),
    minSources:t("最少来源数","Minimum sources","最少來源數","최소 출처 수","出典数の下限"),
    maxLatencyMs:t("等待上限","Wait limit","等待上限","대기 상한","待ち時間の上限"),
    latencyStepMs:t("速度满分差","Full speed credit at","速度滿分差","속도 만점 차이","速度が満点になる差"),
    maxMemoryGiB:t("内存上限","Memory limit","記憶體上限","메모리 상한","メモリ上限"),
    qualityWeight:t("质量权重","Quality weight","品質權重","품질 가중치","品質の重み"),
    latencyWeight:t("速度权重","Speed weight","速度權重","속도 가중치","速度の重み"),
    criticalGate:t("关键题门槛","Critical checks","關鍵題門檻","필수 문항 기준","重要設問の条件"),
    requireHoldout:t("仅计新留出","Fresh holdouts only","僅計新保留題","미사용 검증 문항만","未使用の保留問題のみ"),
    decisionScope:t("用途","Scope","用途","적용 범위","用途"),
  };
  const groups={
    evidence:t("入分范围和最少来源","Scope and source count","計分範圍與最少來源","채점 범위와 출처 수","集計範囲と出典数"),
    gates:t("关键题和资源上限","Critical checks and limits","關鍵題與資源上限","필수 문항과 자원 제한","重要設問とリソース上限"),
    improvement:labels.minGain,
    quality:t("质量底线","Quality limits","品質底線","품질 기준","品質基準"),
    weighting:t("质量和速度配比","Quality and speed mix","品質與速度配比","품질과 속도 비중","品質と速度の配分"),
  };
  function fmt(k:Setting,value:Result["differences"][number]["from"]) {
    if(value===undefined) return t("未设","Unset","未設","미설정","未設定");
    if(value===null) return t("不限","No limit","不限","제한 없음","制限なし");
    if(typeof value==="boolean") return value ? t("是","Yes","是","예","はい"):t("否","No","否","아니요","いいえ");
    if(typeof value==="string") return value==="confirmation"?t("独立确认","Confirmation","獨立確認","독립 확인","独立確認"):
      t("本批任务","This task set","本批任務","이 문항 묶음","この問題集");
    if(k==="maxMemoryGiB") return value+" GiB";
    if(k==="latencyStepMs" || k==="maxLatencyMs") return value+" ms";
    return new Intl.NumberFormat(locale,{maximumSignificantDigits:12,style:
      ["minimumQuality","maxQualityLoss","minGain"].includes(k) ? "percent":"decimal"}).format(value);
  }
  if(!r.differences.length) return <p>{t("两次预设判定标准相同。","Both runs used the same criteria.",
    "兩次預設判定標準相同。","두 실행의 판정 기준이 같습니다.","両方の事前基準は同じです。")}</p>;
  return <details className={css.divider} data-return-criteria="">
    <summary>{t("哪些条件改了？","What changed?","哪些條件改了？","바뀐 조건","変更した条件")} · {r.differences.length}</summary>
    <dl className={css.list}>{r.differences.map(d=><div key={d.key} data-return-setting={d.key}>
      <dt>{labels[d.key]}</dt><dd>{fmt(d.key,d.from)} → {fmt(d.key,d.to)}</dd>
    </div>)}</dl>
    {!!r.trials.length && <>
      <strong>{t("每次只恢复一组旧标准","Restore one prior group at a time","每次只還原一組舊標準","이전 기준을 한 그룹씩 복원","前の基準を 1 組ずつ復元")}</strong>
      <p>{t("下列试算只用本次答卷，其他设置保持不变。多个条件可能互相影响。",
        "Only the current answers are replayed. Other settings stay fixed. Conditions can interact.",
        "以下試算只用本次答卷，其他設定維持不變。多個條件可能互相影響。",
        "이번 답안만 다시 계산합니다. 나머지 설정을 유지해도 조건이 서로 영향을 줄 수 있습니다.",
        "今回の回答だけを使い、他の設定を固定します。条件は相互に影響する場合があります。")}</p>
      <dl className={css.list}>{r.trials.map(({key,result,altered})=><div key={key} data-return-trial={key}>
        <dt>{groups[key]}</dt>
        <dd>{altered && <strong>{t("判定改变","Decision changed","判定改變","판정 변경","判定変更")} · </strong>}
          {advice[result.verdict][reportIndex(locale)]}</dd>
      </div>)}</dl>
    </>}
  </details>;
}
