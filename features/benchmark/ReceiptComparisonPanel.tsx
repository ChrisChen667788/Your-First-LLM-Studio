"use client";

import { useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { FieldResult, useWords } from "./ReceiptLabels";
import { ReceiptFollowup } from "./ReceiptFollowup";
import {
  fieldCounts, receiptSelection, receiptTiming, receiptViews,
  type ReceiptComparison,type ReceiptView,type FieldChange,
} from "./receipt-comparison";
import type { ExtractionPolicy } from "./extraction-probe";
import styles from "./ProbeStability.module.css";
import pane from "./DeviceInsight.module.css";
import trace from "./ResponseTrace.module.css";
import css from "./receipt-comparison.module.css";

type Props={data:ReceiptComparison};
type Arm="all"|"prompt"|"schema";
const policies=["strict","relaxed"] as const;
const sides=["A","B"] as const;
const signed=(n:number)=>n>0?"+"+n:String(n);

function useNames() {
  const t=useInterfaceText();
  const labels:Record<ReceiptView|"unavailable",string>={
    all:t("全部","All","全部","전체","すべて"),
    persistent:t("相同错误","Same error","相同錯誤","동일 오류","同じエラー"),
    changed:t("错因变化","Error changed","錯因改變","오류 변경","エラー変化"),
    new:t("新增错误","New error","新增錯誤","새 오류","新しいエラー"),
    fixed:t("已恢复","Recovered","已恢復","복구됨","回復"),
    passed:t("两次字段均对","Field correct twice","兩次欄位皆對","양쪽 필드 정답","両方の項目が正解"),
    omitted:t("可选项省略","Optional omission","選填省略","선택 항목 생략","任意項目を省略"),
    unavailable:t("无法核对字段","No field check","欄位無法核對","필드 비교 불가","項目比較不可"),
    missing:t("无记录或中断","Not run or interrupted","未執行或中斷","미실행 또는 중단","未実行・中断"),
    unfinished:t("无完整回复","No complete reply","無完整回覆","불완전 응답","不完全な応答"),
    invalid:t("非有效对象","Invalid object","無效物件","잘못된 객체","無効なオブジェクト"),
    sensitive:t("仅因额外字段未通过","Extra fields only","僅因額外欄位未過","추가 필드만 오류","余分な項目のみ"),
    policyChange:t("规则改变约束效果","Effect varies by policy","規則改變約束效果","규칙에 따라 제약 효과 변경","規則で制約効果が変化"),
    reversed:t("约束效果反转","Schema effect reversed","約束效果反轉","제약 효과 역전","制約効果が反転"),
    timed:t("同方式两次通过","Same method passed twice","同方式兩次通過","같은 방식 두 번 통과","同じ方式で2回合格"),
    first:t("组内先发","First in pair","組內先送","먼저 요청","ペア内で先行"),
    second:t("组内后发","Second in pair","組內後送","나중 요청","ペア内で後続"),
    reordered:t("字段重排","Reordered keys","欄位重排","필드 순서 변경","項目の並べ替え"),
  };
  return labels;
}

function Coverage({data}:Props) {
  const t=useInterfaceText();
  const names=useNames();
  const columns=[names.missing,names.unfinished,names.invalid,
    t("可核对字段","Fields available","可核對欄位","필드 확인 가능","項目を確認可能"),
    t("回复未回显模型名","No model echo","回覆未回傳模型名","모델명 미반환","モデル名なし")];
  return <>
    <div className={styles.heading}>
      <strong>{t("同题同方式，均可核对字段","Matching requests with fields on both runs","同題同方式，均可核對欄位","같은 문항·방식에서 양쪽 필드 확인 가능","同じ設問・方式で双方の項目を確認可能")}</strong>
      <strong data-object-pairs="">{data.objectPairs} / {data.slots.length}</strong>
    </div>
    <div className={css.cards}>
      {sides.map(side=>{
        const d=data[side];
        return <div className={styles.arm} key={side} data-receipt-coverage={side}>
          <strong>{side}</strong>
          <dl className={trace.properties}>{[d.missing,d.unfinished,d.invalid,d.fields,d.unconfirmed].map((n,i)=>
            <div key={i}><dt>{columns[i]}</dt><dd>{n} / {data.slots.length}</dd></div>)}</dl>
        </div>;
      })}
    </div>
    <p>{t("前四行按请求互斥计数。最后一行仅提示身份信息缺失。匿名数据不验证跨运行的权重身份，也不能证明服务执行了约束。",
      "The first four counts are exclusive. The last flags missing model echoes. Anonymous data cannot verify weights across runs or prove that a schema was enforced.",
      "前四列按請求互斥計數。末列只提示模型身分缺漏。匿名資料無法驗證跨次權重身分或約束是否生效。",
      "앞 네 수치는 중복되지 않습니다. 마지막은 모델명 누락입니다. 익명 기록은 같은 가중치나 제약 적용을 입증하지 못합니다.",
      "先頭4行は重複せず、最後はモデル名欠落の参考値です。匿名記録から重みの同一性や制約の適用は確認できません。")}</p>
  </>;
}

function PolicyResults({data}:Props) {
  const w=useWords();
  const t=useInterfaceText();
  const count=data.strict.count;
  return <div className={styles.delta} data-receipt-policy-summary="">
    <div className={styles.heading}>
      <strong>{t("加约束后，答对的题数有何变化？","How many more examples passed with a schema?","加上約束後答對幾題？","제약을 추가하면 정답 수는 어떻게 달라질까요?","制約で正解数はどう変わったか")}</strong>
      <span>{t("四答可判","All four scorable","四答可判","네 응답 채점 가능","4回答とも採点可")} · {count} / {data.strict.tasks.length}</span>
    </div>
    <p>{t("同题、同轮的两种请求在 A、B 均有完整回复才计入。语法、顶层类型和重复键错误计失败。净变化 = 仅约束通过 − 仅提示通过。",
      "Count the same task and round only when both methods returned complete replies on A and B. Syntax, root type and duplicate-key errors fail. Net = schema-only passes − prompt-only passes.",
      "同題同輪兩種請求在 A、B 皆有完整回覆才計入。語法、頂層型別與重複鍵錯誤計失敗。淨變化 = 僅約束通過 − 僅提示通過。",
      "같은 문항·회차의 두 방식에서 A와 B 모두 완전한 응답이 있어야 합니다. 구문, 최상위 유형, 키 중복 오류는 실패입니다. 순변화 = 제약만 통과 − 프롬프트만 통과.",
      "同じ設問と周回の両方式で A・B とも完全な応答がある場合のみ集計します。構文、最上位の型、重複キーの誤りは不合格です。純増減 = 制約ありのみ合格 − 指示のみ合格。")}</p>
    {count ? <div className={css.cards}>
      {policies.map(policy=>{
        const d=data[policy];
        return <div key={policy} className={styles.arm} data-effect={policy}>
          <strong>{w[policy]}</strong>
          <dl className={trace.properties}>{sides.map(s=><div key={s}><dt>{s}</dt>
            <dd>{d[s].gain} − {d[s].loss} = <b>{signed(d[s].net)}</b></dd></div>)}</dl>
          <span>{t("同题方向反转","Task reversals","同題方向反轉","문항별 역전","同一設問で反転")} · {d.reversed} / {count}</span>
          {(d.flip || d.reversed>0) && <strong>{d.flip?
            t("净变化方向相反","Opposite net changes","淨變化方向相反","순변화 방향 반대","純増減が逆方向"):
            t("总数会掩盖逐题差异","Totals hide task differences","總數會掩蓋差異","합계에 문항 차이가 가려집니다","合計では設問差が隠れます")}</strong>}
        </div>;
      })}
    </div>:<strong>{t("没有完整的四答组，暂不算净变化。","No complete set of four. Net change unavailable.","無完整四答組，暫不算淨變化。","네 응답이 모두 있는 경우가 없어 순변화를 계산하지 않습니다.","4回答が揃わず純増減は算出できません。")}</strong>}
    <span>{t("规则影响通过判定的请求位置","Request slots affected by policy","規則影響判定的請求位置","규칙에 따라 판정이 바뀌는 요청","規則で判定が変わる要求")} · {data.sensitive} / {data.slots.length}</span>
    <span>{t("规则影响约束效果的题组","Task groups with a different effect","規則影響約束效果的題組","제약 효과가 바뀌는 문항 그룹","制約効果が変わる設問群")} · {count?data.policyChanges+" / "+count:"—"}</span>
  </div>;
}

function Timing({data,policy}:Props & {policy:ExtractionPolicy}) {
  const w=useWords();
  const names=useNames();
  const t=useInterfaceText();
  const [skip,toggle]=useState(false);
  const times=receiptTiming(data,policy,skip);
  return <details className={pane.row} data-receipt-timing="">
    <summary>{t("先后顺序与等待时间","Order and wait time","先後順序與等待時間","순서 및 대기 시간","順序と待ち時間")} · {w[policy]}</summary>
    <p>{t("按每组内的发出顺序拆分。仅用同位置两次都通过的请求，取耗时差 B − A 的中位数。正数表示 B 更慢。样本很少，不做尾延时排名。",
      "Grouped by send order within each pair. Median B − A wait for matching requests that passed twice. Positive means B was slower. Too few samples for tail rankings.",
      "按每組送出順序拆分。僅用同位置兩次都通過的請求，取耗時差 B − A 中位數。正數表示 B 較慢。樣本少，不做尾端排名。",
      "쌍 내 요청 순서별로 두 번 모두 통과한 경우만 소요 시간 차 B − A의 중앙값을 계산합니다. 양수는 B가 더 느립니다. 표본이 적어 꼬리 지연 순위는 없습니다.",
      "ペア内の送信順ごとに同じ位置で両方合格した時間差 B − A の中央値を表示します。正なら B が遅いことを示します。少数のため末尾遅延の順位は出しません。")}</p>
    <label><input type="checkbox" checked={skip} onChange={e=>toggle(e.target.checked)}/>
      {t("仅在此表排除两次运行的第一个请求","Omit the first request of both runs in this table","本表排除兩次執行的首個請求","이 표에서만 두 실행의 첫 요청 제외","この表のみ両実行の最初の要求を除外")}</label>
    <div className={css.cards} role="status">{times.map(r=><div key={r.arm+String(r.first)} className={styles.arm} data-receipt-time={r.arm+(r.first?"1":"2")}>
      <strong>{w[r.arm]} · {r.first?names.first:names.second}</strong>
      <span>{w.ok} · A {r.A} / {r.planned} · B {r.B} / {r.planned}</span>
      <span>{names.timed} · {r.usable} / {r.planned}</span>
      <strong>{r.ms===null?"—":signed(r.ms)+" ms"}</strong>
    </div>)}</div>
  </details>;
}

const transitions=["persistent","changed","new","fixed","passed","omitted"] as const;
const isTransition=(view:ReceiptView)=>transitions.some(k=>k===view);
function Inspect({data,policy}:Props & {policy:ExtractionPolicy}) {
  const t=useInterfaceText();
  const w=useWords();
  const names=useNames();
  const [arm,chooseArm]=useState<Arm>("all");
  const [view,chooseView]=useState<ReceiptView>("all");
  const [field,chooseField]=useState(-1);
  const root=useRef<HTMLDivElement>(null);
  const rows=receiptSelection(data,view,arm,field,policy);
  const fieldName=t("字段","Field","欄位","필드","項目");
  const available=t("可比较","Compared","可比較","비교 가능","比較可能");
  function jump(slot?:number) {
    const first=root.current?.querySelector<HTMLDetailsElement>(slot?'[data-receipt-request="'+slot+'"]':"details");
    if(first) {
      first.open=true;
      first.querySelector("summary")?.focus();
      first.scrollIntoView({block:"nearest"});
    }
  }
  return <>
    <Timing data={data} policy={policy}/>
    <ReceiptFollowup data={data} policy={policy} locate={id=>{
      chooseView("all");chooseField(-1);chooseArm("all");requestAnimationFrame(()=>jump(id));
    }}/>
    <div className={styles.heading}>
      <strong>{t("逐字段复查","Review by field","逐欄複查","필드별 검토","項目別に確認")} · {w[policy]}</strong>
      <span>{fieldName} #1–5</span>
    </div>
    <div className={pane.box}>
      <label>{t("请求方式","Request method","請求方式","요청 방식","要求方式")}
        <select value={arm} data-receipt-arm="" onChange={e=>chooseArm(e.target.value as Arm)}>
          <option value="all">{names.all}</option>
          <option value="prompt">{w.prompt}</option>
          <option value="schema">{w.schema}</option>
        </select>
      </label>
      <label>{t("筛选请求位置","Filter slots","篩選請求位置","요청 위치 필터","要求位置の絞り込み")}
        <select value={view} data-receipt-view="" onChange={e=>{
          const choice=e.target.value as ReceiptView;
          chooseView(choice);if(!isTransition(choice)) chooseField(-1);
        }}>
          {receiptViews.map(v=><option key={v} value={v}>{names[v]}</option>)}
        </select>
      </label>
      {isTransition(view) && <label>{fieldName}
        <select data-receipt-field="" value={field} onChange={e=>chooseField(+e.target.value)}>
          <option value="-1">{names.all}</option>
          {[1,2,3,4,5].map(n=><option key={n} value={n-1}>#{n}</option>)}
        </select>
      </label>}
    </div>
    <p>{t("各字段只比较两次均可核对的值。表格按请求方式统计。选数字可定位该字段，省略可选项不算修复。",
      "Compare fields with values to check on both runs. Counts follow the request method. Select a count to locate that field. Omitting an optional field is not a fix.",
      "只比較兩次皆可核對的欄位。按請求方式統計。選取數字定位欄位，省略選填項不算修復。",
      "두 번 모두 검토 가능한 필드만 요청 방식별로 비교합니다. 숫자를 선택해 해당 항목으로 이동하세요. 선택 항목 생략은 복구로 세지 않습니다.",
      "両方で確認可能な項目を方式別に比較します。件数を選ぶと該当項目に移動します。任意項目の省略は回復に含めません。")}</p>
    <div className={css.matrix} data-receipt-matrix="">
      <div className={css.headers}><strong>{fieldName}</strong><span>{available}</span>{transitions.map(k=><span key={k}>{names[k]}</span>)}</div>
      {fieldCounts(data,arm).map(f=><div key={f.number} className={css.numbers}>
        <strong>#{f.number}</strong><span><span>{available} </span>{f.observed}</span>
        {transitions.map(k=>{
          const count=k==="new"?f.added:f[k];
          return <button key={k} disabled={!count} type="button" data-receipt-cell={f.number+"-"+k}
            aria-pressed={view===k && field===f.number-1} aria-label={fieldName+" #"+f.number+" "+names[k]+" "+count}
            onClick={()=>{chooseView(k); chooseField(f.number-1); requestAnimationFrame(()=>jump());}}>
            <span>{names[k]} </span>{count}
          </button>;
        })}
      </div>)}
    </div>
    <div className={styles.heading}>
      <span role="status" data-receipt-count="">{names[view]}{field>=0 && " · #"+(field+1)} · {rows.length} / {arm==="all"?data.slots.length:data.slots.length/2}</span>
      <button type="button" className="analysis-action" data-receipt-jump="" onClick={()=>jump()} disabled={!rows.length}>
        {t("定位第一项","Go to first match","定位第一項","첫 항목으로 이동","最初の一致へ")}</button>
      <button type="button" className="analysis-action" data-receipt-unfilter="" onClick={()=>{chooseArm("all");chooseView("all");chooseField(-1);}}>
        {t("清除筛选","Clear filters","清除篩選","필터 지우기","絞り込みを解除")}</button>
    </div>
    <div className={styles.review} ref={root} key={arm+view+field}>
      {rows.map(r=>{
        const group=data[policy].tasks[Math.floor((r.id-1)/2)];
        const effect=(n:number|null)=>n===null?"—":signed(n);
        const difference=r.A.verdict[policy] && r.B.verdict[policy] ? r.B.ms!-r.A.ms!:null;
        const result=(s:typeof r.A)=>!s.grade ? (s.ms===undefined ?
          t("未运行","Not run","未執行","미실행","未実行"):w.stopped) :
          !s.scorable ? w[s.grade.kind as "truncated"|"filtered"|"empty"|"oversize"] :
            s.verdict[policy]?w.ok:w.miss;
        return <details key={r.id} data-receipt-request={r.id}>
          <summary>{w.round} {r.round} · {w.task} #{r.task} · {w[r.arm]} · {names[r.first?"first":"second"]}
            {"　"}A {result(r.A)} → B {result(r.B)}</summary>
          <dl className={trace.properties}>
            {sides.map(k=><div key={k}><dt>{k}{r[k].ms!==undefined?" · "+r[k].ms+" ms":""}</dt>
              <dd>{r[k].grade?<FieldResult grade={r[k].grade}/>:result(r[k])}</dd></div>)}
            {r.A.fields&&r.B.fields ? r.results.map((change:FieldChange,i)=><div key={i} data-field-transition={change}>
              <dt>{fieldName} #{i+1} · {names[change]}</dt>
              <dd>{w[r.A.fields![i]]} → {w[r.B.fields![i]]}</dd>
            </div>) : <div><dt>{fieldName}</dt><dd>{names.unavailable}</dd></div>}
            <div><dt>{t("同题约束净变化","Schema effect for this task","同題約束淨變化","같은 문항 제약 효과","同一設問での制約効果")}</dt>
              <dd>A {effect(group.A)} · B {effect(group.B)}{group.reversed && " · "+names.reversed}</dd></div>
            {difference!==null && <div><dt>B − A</dt><dd>{signed(difference)} ms</dd></div>}
          </dl>
        </details>;
      })}
    </div>
  </>;
}

export function ReceiptComparisonPanel({data}:Props) {
  const w=useWords();
  const t=useInterfaceText();
  const [policy,choose]=useState<ExtractionPolicy>();
  return <section className={styles.main+" "+css.compare} data-receipt-comparison=""
    aria-label={t("抽取复测","Extraction retest","擷取複測","추출 재검사","抽出の再測定")}>
    <Coverage data={data}/>
    <PolicyResults data={data}/>
    <div className={pane.flex}>
      <strong>{t("选择本次复查规则","Choose a review policy","選擇本次複核規則","검토 규칙 선택","確認規則を選択")}</strong>
      {policies.map(p=><button key={p} type="button" className="analysis-action" data-receipt-policy={p}
        aria-pressed={policy===p} onClick={()=>choose(p)}>{w[p]}</button>)}
    </div>
    {policy && <Inspect key={policy} data={data} policy={policy}/>}
  </section>;
}
