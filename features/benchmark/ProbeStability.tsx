import { useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useShapeLabels } from "./ResponseTraceDetails";
import { loadSums, type LoadOutcome } from "./local-load";
import { answerKind, probeFilters, visibleSlots, type StabilityAnalysis, type StabilityFilter, type ProbeArm } from "./probe-stability";
import type { ProbeRow } from "./json-probe";
import pane from "./DeviceInsight.module.css";
import design from "./ResponseTrace.module.css";
import css from "./ProbeStability.module.css";

function useFilters():Record<StabilityFilter,string> {
  const t=useInterfaceText();
  return {
    review:t("需复查","To review","需複查","검토 필요","要確認"),
    new:t("新增失败","New failure","新增失敗","새 실패","新たな失敗"),
    persistent:t("两次同样失败","Same failure","兩次相同失敗","같은 실패","同じ失敗"),
    changed:t("均失败，原因变了","Failure changed","均失敗，原因改變","실패 원인 변경","失敗理由が変化"),
    recovered:t("已恢复","Recovered","已恢復","회복","回復"),
    passed:t("两次通过","Both passed","兩次通過","모두 통과","両方合格"),
    missing:t("未取得响应","No response","未取得回應","응답 없음","応答なし"),
    unfinished:t("无正文或提前结束","Empty or cut short","無正文或提前結束","빈 응답 또는 조기 종료","本文なし・途中終了"),
    reversed:t("约束效果反转","Schema effect reversed","約束效果反轉","스키마 효과 역전","制約効果が逆転"),
    unstable:t("同题多轮不一致","Varies across rounds","同題多輪不一致","회차별 차이","ラウンド間で変動"),
    format:t("格式错误","Invalid format","格式錯誤","형식 오류","形式エラー"),
    value:t("结构正确，值错误","Valid structure, wrong value","結構正確，值錯誤","구조 일치, 값 오류","形式は正しく値が不正"),
    fence:t("仅多了代码块","Fence only","僅多了程式碼區塊","코드 블록만 초과","コード枠のみ余分"),
    fenceValue:t("代码块内值错误","Wrong value inside fence","程式碼區塊內值錯誤","코드 블록 안의 값 오류","コード枠内の値が不正"),
    fenceFormat:t("代码块内格式错误","Invalid format inside fence","程式碼區塊內格式錯誤","코드 블록 안의 형식 오류","コード枠内の形式が不正"),
    all:t("全部","All","全部","전체","すべて"),
  };
}

export function ProbeStability({data,labels}:{data:StabilityAnalysis;labels:Record<LoadOutcome,string>}) {
  const t=useInterfaceText(), names=useFilters(),shapes=useShapeLabels();
  const [filter,setFilter]=useState<StabilityFilter>("review");
  const [method,setMethod]=useState<ProbeArm|"all">("all");
  const first=useRef<HTMLDetailsElement>(null);
  const methods={prompt:t("仅提示","Prompt only","僅提示","프롬프트만","指示のみ"),
    schema:t("加约束","With schema","加上約束","스키마 추가","制約あり")};
  const rows=visibleSlots(data,filter,method);
  const signed=(n:number)=>n>0?"+"+n:String(n);
  const rowLabel=(r?:ProbeRow)=>{
    if(!r) return t("未运行","Not run","未執行","미실행","未実行");
    const kind=answerKind(r);
    if(kind==="fence"||kind==="fenceValue"||kind==="fenceFormat") return names[kind];
    if(r.outcome==="rejected") return t("请求被拒绝","Rejected","要求遭拒","요청 거부","要求を拒否");
    return labels[r.outcome]+(r.detail && r.outcome!=="correct"?" · "+shapes[r.detail.shape]:"");
  };
  const metrics=[
    [t("仅约束连续通过","Only schema passed twice","僅約束連續通過","스키마만 연속 통과","制約のみ連続合格"),data.sameGain],
    [t("仅提示连续通过","Only prompt passed twice","僅提示連續通過","프롬프트만 연속 통과","指示のみ連続合格"),data.sameLoss],
    [t("逐题反转","Task reversals","逐題反轉","문항별 역전","設問別の逆転"),data.reversals],
    [t("四次均可判","Four scored replies","四次均可判","네 응답 모두 채점 가능","4件とも採点可能"),data.complete+" / "+data.effects.length],
  ] as const;
  return <div className={css.main} data-probe-stability="">
    <div className={css.delta}>
      <div className={css.heading}>
        <h4>{t("加约束后多答对几次？","How many more passed with a schema?","加上約束後多答對幾次？","스키마로 정답이 얼마나 늘었나요?","制約で正解は何件増えた？")}</h4>
        <strong data-probe-delta="">{data.complete?"A "+signed(data.deltaA)+"　B "+signed(data.deltaB):"—"}</strong>
      </div>
      <dl className={css.values}>{metrics.map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      <span>{t("仅统计同题同轮在 A、B 两种方式都有可判答案的记录。","Includes a task and round only when both methods were scored in both files.","僅統計同題同輪在 A、B 兩種方式都有可判答案的紀錄。","두 파일에서 같은 문항과 회차의 두 방식이 모두 채점된 경우만 포함합니다.","両ファイルで同じ設問・回の両方式が採点できた場合のみ集計します。")}</span>
    </div>
    <div className={css.issue} role="status" data-probe-warning="">
      {data.directionChanged && <strong data-net-reversal="">{t("两次净变化方向相反。","Net changes point in opposite directions.","兩次淨變化方向相反。","두 순변화의 방향이 다릅니다.","純増減の方向が逆転しました。")} </strong>}
      {(data.reversals>0 || data.withinRunConflict) && <strong>{t("同一道题的约束效果发生反转。","The effect reversed on a repeated task.","同一道題的約束效果反轉。","같은 문항에서 효과가 역전됐습니다.","同じ設問で制約の効果が逆転しました。")} </strong>}
      {t("文件未保存模型标识，无法确认两次使用了相同权重。仅列出观测，不建议据此换模或切换约束。","Files omit model IDs. Matching weights cannot be verified. Do not choose a model or schema from these counts alone.","檔案未保存模型識別碼，無法確認兩次使用相同權重。請勿單憑次數換模型或切換約束。","파일에 모델 ID가 없어 가중치가 같은지 알 수 없습니다. 이 수치만으로 모델이나 제약을 바꾸지 마세요.","モデル ID がなく、重みの一致は確認できません。この集計だけでモデルや制約を変更しないでください。")}
    </div>
    <div className={css.arms}>
      {data.arms.map(a=><div className={css.arm} key={a.arm} data-stability-arm={a.arm}>
        <div className={css.heading}><strong>{methods[a.arm]}</strong><span>{t("计划","Planned","計畫","계획","予定")} {a.planned}</span></div>
        <dl className={design.properties}>
          <div><dt>{names.passed}</dt><dd>{a.passed}</dd></div>
          <div><dt>{names.recovered}</dt><dd>{a.recovered}</dd></div>
          <div><dt>{names.new}</dt><dd>{a.new}</dd></div>
          <div><dt>{t("均失败 / 其中错因变化","Both failed / changed cause","均失敗 / 其中錯因改變","모두 실패 / 원인 변경","両方失敗 / うち理由変化")}</dt><dd>{a.failed} / {a.changed}</dd></div>
          <div><dt>{names.unfinished}</dt><dd>{a.unfinished}</dd></div>
          <div><dt>{names.missing}</dt><dd>{a.missing}</dd></div>
        </dl>
      </div>)}
    </div>
    <div className={pane.box}>
      <label>{t("请求方式","Method","要求方式","요청 방식","要求方式")}
        <select data-stability-method="" value={method} onChange={e=>setMethod(e.target.value as typeof method)}>
          <option value="all">{names.all}</option><option value="prompt">{methods.prompt}</option><option value="schema">{methods.schema}</option>
        </select>
      </label>
      <label>{t("复查范围","Review scope","複查範圍","검토 범위","確認範囲")}
        <select data-stability-filter="" value={filter} onChange={e=>setFilter(e.target.value as StabilityFilter)}>
          {probeFilters.map(key=><option value={key} key={key}>{names[key]} · {visibleSlots(data,key,method).length}</option>)}
        </select>
      </label>
    </div>
    <div className={css.heading}>
      <span role="status">{t("匹配请求","Matching slots","符合要求","일치 요청","該当する要求")} {rows.length} / {visibleSlots(data,"all",method).length}</span>
      <button type="button" className="analysis-action" data-stability-jump="" disabled={!rows.length} onClick={()=>{
        if(!first.current)return;
        first.current.open=true;
        first.current.querySelector("summary")?.focus();
        first.current.scrollIntoView({block:"nearest"});
      }}>{t("定位首条记录","Open first match","定位第一筆紀錄","첫 항목 열기","最初の該当項目へ")}</button>
    </div>
    <div className={css.review}>
      {rows.map((s,i)=><details key={s.id} ref={i===0?first:null} data-stability-id={s.id}>
        <summary>#{s.id} · {t("轮次","Round","輪次","회차","ラウンド")} {s.round} · {loadSums[s.task-1].join(" + ")} · {methods[s.arm]} · {names[s.change]}</summary>
        <dl className={design.properties}>{([s.before,s.after] as const).map((r,j)=><div key={j}>
          <dt>{j?"B":"A"}</dt><dd>{rowLabel(r)}{r?" · "+r.ms+" ms":""}</dd>
        </div>)}</dl>
      </details>)}
    </div>
  </div>;
}
