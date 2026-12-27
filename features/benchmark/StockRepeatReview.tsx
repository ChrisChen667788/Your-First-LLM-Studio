import { useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { sides,type StockStop } from "./inventory";
import { repeatFilters,repeatView,runChanges,type RepeatFilter,type RepeatReview } from "./stock-repeat";
import { useWords } from "./ReceiptLabels";
import pane from "./DecisionReturn.module.css";
import style from "./DecisionSummary.module.css";

const service={"lm-studio":"LM Studio",ollama:"Ollama",vllm:"vLLM"};
const number=(n:number|null)=>n===null?"—":String(n);
const delta=(n:number|null)=>n&&n>0?"+"+n:number(n);

export function StockRepeatReview({data}:{data:RepeatReview}) {
  const [filter,select]=useState<RepeatFilter>("all");
  const t=useInterfaceText(),w=useWords();
  const labels={
    passed:t("两轮均通过","Passed twice","兩輪均通過","두 번 모두 통과","両方合格"),
    persistent:t("两轮均失败","Failed twice","兩輪均失敗","두 번 모두 실패","両方不合格"),
    recovery:t("恢复","Recovered","恢復","회복","改善"),
    regression:t("回退","Regressed","退步","퇴행","悪化"),
    gap:t("证据不足","Missing evidence","證據不足","근거 부족","根拠不足"),
    reversed:t("优劣反转","Lead reversed","優劣反轉","우위 역전","優劣が逆転"),
    all:t("全部","All","全部","전체","すべて"),
    attention:t("需要复查","Needs review","需要複查","검토 필요","要確認"),
  };
  const outcomes={pass:w.ok,fail:w.miss,missing:w.stopped,empty:w.empty,filtered:w.filtered,truncated:w.truncated,
    incomplete:t("不完整","Incomplete","不完整","미완료","未完了"),
    format:t("格式无效","Invalid format","格式無效","형식 오류","形式エラー"),
    tool:t("工具调用","Tool call","工具呼叫","도구 호출","ツール呼び出し")};
  const stop:Record<StockStop,string>={
    cancelled:t("取消","Cancelled","取消","취소","取消"),
    timeout:t("超时","Timeout","逾時","시간 초과","時間切れ"),
    budget:t("预算耗尽","Budget spent","預算用盡","한도 소진","予算切れ"),
    limit:t("超限","Limit reached","超限","한도 초과","上限到達"),
    identity:t("身份冲突","Identity conflict","身分衝突","식별 충돌","識別情報の矛盾"),
    protocol:t("协议异常","Protocol error","協定異常","프로토콜 오류","プロトコルエラー"),
    service:t("服务异常","Service error","服務異常","서비스 오류","サービスエラー"),
  };
  const edge={
    A:t("仅 A 通过","Only A passed","僅 A 通過","A만 통과","A のみ合格"),
    B:t("仅 B 通过","Only B passed","僅 B 通過","B만 통과","B のみ合格"),
    tie:t("相同","Tied","相同","동일","同じ"),
    gap:labels.gap,
  };
  const visible=repeatView(data,filter);
  const orderChange=data.order[0]!==data.order[1];
  return <section data-repeat-result="" className={pane.flow+" "+pane.panel} aria-label={t("库存复测","Inventory retest","庫存複測","재고 재검사","在庫再検査")}>
    <div className={pane.highlight}>
      <strong>{t("两轮两侧均可核对","Comparable on both sides in both runs","兩輪兩側均可比對","양쪽 모두 두 번 검사 가능","両側で 2 回とも照合可能")} · {data.comparable} / {data.rows.length}</strong>
      <div>{labels.reversed} · {data.reversed}</div>
      <div data-repeat-order={orderChange?"changed":"same"}>
        {orderChange?t("请求顺序已改变","Request order changed","請求順序已變更","요청 순서 변경","リクエスト順が変更"):t("请求顺序一致","Same request order","請求順序相同","요청 순서 동일","リクエスト順は同じ")}
        {" · "}{data.order.join(" → ")}
      </div>
      <div>{data.mode==="schema"?w.schema:w.prompt} · {t("单次 / 总时限","Request / run limits","單次 / 總時限","개별 / 전체 제한","各回 / 全体の制限")} · {data.timeoutMs} / {data.budgetMs} ms</div>
      {data.stops.map((s,i)=>s&&<div key={i}>#{i+1} · {stop[s]}</div>)}
    </div>
    <p>{t("按默认规则逐侧核对。只在两轮都能判分且唯一通过的一侧互换时记为反转。缺答、截断和无效格式保留原状态。",
      "Default rules apply to each side. A reversal requires exactly one pass per run on opposite sides. Missing, truncated and invalid replies stay separate.",
      "依預設規則逐側核對。只有兩輪均可判分且唯一通過的一側互換才算反轉。缺答、截斷與無效格式分開顯示。",
      "각 측에 기본 규칙을 적용합니다. 두 번 모두 한쪽만 통과하고 통과 측이 바뀔 때만 역전입니다. 누락, 잘림, 형식 오류는 구분합니다.",
      "各側を標準ルールで照合します。両回とも片側のみ合格し、その側が入れ替わった場合に限り逆転とします。欠落や切り捨て、形式エラーは区別します。")}</p>
    <div className={style.preview}>
      <table>
        <caption>{t("每侧的变化","Changes by side","每側的變化","측별 변화","各側の変化")}</caption>
        <thead><tr><th scope="col">{t("状态","State","狀態","상태","状態")}</th>
          {sides.map(k=><th scope="col" key={k}>{k} · {service[data[k].service]}</th>)}</tr></thead>
        <tbody>{runChanges.map(kind=><tr key={kind}><th scope="row">{labels[kind]}</th>
          {sides.map(k=><td key={k}>{data[k].counts[kind]}</td>)}</tr>)}</tbody>
      </table>
    </div>
    <details className={pane.divider} data-repeat-time="">
      <summary>{t("两轮请求用时","Request times by run","兩輪請求時間","실행별 요청 시간","実行ごとの所要時間")}</summary>
      <p>{t("只累计已记录的请求，包括答复异常。差值用第二轮减第一轮，仅计算共同位置。首条为该侧首次请求的全程耗时。不能据此归因于顺序或估算吞吐量。",
        "Totals include recorded requests even if a reply was unusable. Differences use shared positions, run 2 minus run 1. First is the whole first request per side. These figures cannot isolate order effects or estimate throughput.",
        "僅累計已記錄的請求，包含異常答覆。差值以第二輪減第一輪，僅計共同位置。首筆為該側首次請求的全程時間。無法據此歸因於順序或估算吞吐量。",
        "오류 응답도 기록된 요청에 포함합니다. 차이는 공통 위치에서 2차 값에서 1차 값을 뺀 값입니다. 첫 요청은 각 측의 전체 소요 시간입니다. 순서 효과나 처리량을 추정할 수 없습니다.",
        "異常な応答も含め記録のある要求を合計します。差は共通位置のみで 2 回目から 1 回目を引きます。初回は各側の最初の要求全体です。順序の効果や処理量は推定できません。")}</p>
      <div className={pane.matrix}>{sides.map(k=>{
        const {old,next,common,firstDelta,commonDelta}=data[k].time;
        return <div key={k} className={pane.card} data-repeat-lane={k}>
          <strong>{k} · {service[data[k].service]} · ms</strong>
          <dl className={pane.list}>
            <div><dt>{t("记录数","Recorded","記錄數","기록 수","記録数")}</dt><dd>{old.count} → {next.count}</dd></div>
            <div><dt>{t("总用时","Total","總用時","총 시간","合計")}</dt><dd>{number(old.totalMs)} → {number(next.totalMs)}</dd></div>
            <div><dt>{t("首条","First","首筆","첫 요청","先頭")}</dt><dd>{number(old.firstMs)} → {number(next.firstMs)} ({delta(firstDelta)})</dd></div>
            <div><dt>{t("共同位置","Shared slots","共同位置","공통 위치","共通位置")} · {common}</dt>
              <dd>{number(old.commonMs)} → {number(next.commonMs)} ({delta(commonDelta)})</dd></div>
          </dl>
        </div>;
      })}</div>
    </details>
    <label>{t("按题筛选","Filter tasks","依題篩選","문항 필터","問題の絞り込み")}
      <select value={filter} data-repeat-filter="" onChange={e=>select(e.target.value as RepeatFilter)}>
        {repeatFilters.map(k=><option key={k} value={k}>{labels[k]} · {repeatView(data,k).length}</option>)}
      </select>
    </label>
    <div className={pane.bar}>
      <span role="status">{labels[filter]} · {visible.length} / {data.rows.length}</span>
      <button type="button" className="analysis-action" data-repeat-reset="" onClick={()=>select("all")}>
        {t("显示全部","Show all","顯示全部","전체 보기","すべて表示")}
      </button>
    </div>
    <div className={pane.matrix}>{visible.map(row=><div key={row.slot} className={pane.card} data-repeat-item={row.slot}>
      <strong>#{row.slot} · {edge[row.left]} → {edge[row.right]}</strong>
      {row.reversed&&<div className={style.diff}>{labels.reversed}</div>}
      {sides.map(k=><div key={k} data-repeat-change={row[k].change}>
        {k} · {outcomes[row[k].before]} → {outcomes[row[k].after]} · {labels[row[k].change]}
      </div>)}
    </div>)}</div>
  </section>;
}
