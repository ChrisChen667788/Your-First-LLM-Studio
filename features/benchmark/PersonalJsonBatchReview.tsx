import { useMemo, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { usePersonalJsonText } from "./personal-json-text";
import { defaultPolicy, switches } from "./personal-json-check";
import { displayLocalPath, type SourceSpan } from "./personal-json-document";
import {
  assessBatch, batchFilters, batchSummary, batchView, type BatchFilter, type BatchPair, type BatchSide,
} from "./personal-json-batch";
import layout from "./PersonalJsonCheck.module.css";
import pane from "./DeviceInsight.module.css";
import css from "./PersonalJsonBatch.module.css";

type Props={pairs:BatchPair[];locate:(side:BatchSide,span:SourceSpan)=>void};

export function PersonalJsonBatchReview({pairs,locate}:Props) {
  const t=useInterfaceText(), words=usePersonalJsonText();
  const [rule,apply]=useState(defaultPolicy);
  const [filter,setFilter]=useState<BatchFilter>("attention");
  const [index,move]=useState(0);
  const [paths,reveal]=useState(false);
  const [failed,fail]=useState(false);
  const analysis=useMemo(()=>assessBatch(pairs,rule),[pairs,rule]);
  const {counts}=analysis;
  const rows=batchView(analysis,filter);
  const item=rows[index];
  const labels:Record<BatchFilter,string>={
    attention:t("需核对","Needs review","需核對","확인 필요","要確認"),
    changed:t("结论变化","Decision changed","結論變更","판정 변경","判定の変化"),
    pass:words.verdict.pass,fail:words.verdict.fail,
    missing:t("缺少输出","Missing reply","缺少輸出","응답 누락","回答なし"),
    extra:t("没有对应期望","Unmatched reply","沒有對應的預期結果","대응 항목 없는 응답","期待値なし"),
    duplicate:t("编号冲突","Duplicate ID","編號衝突","ID 중복","ID 重複"),
    invalid:t("输入无效","Invalid input","輸入無效","입력 오류","入力エラー"),
    partial:t("片段","Partial","片段","부분 응답","一部のみ"),
    error:t("请求失败","Request error","請求失敗","요청 실패","要求エラー"),
    all:t("全部","All","全部","전체","すべて"),
  };
  const problems={
    ...words.issue,
    id:t("请输入非空字符串编号，最多 128 字符。","Use a nonblank string ID of up to 128 characters.","請輸入非空字串編號，最多 128 字元。","128자 이하의 비어 있지 않은 문자열 ID를 입력하세요.","128文字以内の空でない文字列 ID を使用してください。"),
    status:t("请核对 status 字段。","Check the status field.","請核對 status 欄位。","status 필드를 확인하세요.","status 項目を確認してください。"),
    envelope:t("请按上方样例核对字段。","Check the fields against the example above.","請依上方範例核對欄位。","위 예시와 필드를 비교하세요.","上の例に合わせて項目を確認してください。"),
  };
  function line(r:BatchPair,compact=false) {
    // Keep both line numbers visible even in single-line native pickers.
    const expected=compact?t("期望","Expected","預期","기대","期待"):words.expected;
    const observed=compact?t("输出","Output","輸出","출력","出力"):words.observed;
    return (r.expected ? expected+" #"+r.expected.line : "") +
      (r.expected && r.observed ? " / " : "") + (r.observed ? observed+" #"+r.observed.line : "");
  }
  function save() {
    try {
      const blob=new Blob([JSON.stringify(batchSummary(analysis))],{type:"application/json"});
      const url=URL.createObjectURL(blob);
      setTimeout(()=>URL.revokeObjectURL(url),1500);
      const a=document.createElement("a");
      a.href=url;
      a.download="json-lines-counts.json";
      a.click();
      fail(false);
    } catch { fail(true); }
  }
  const issues=item?.result?.rows.filter(field=>field.issue!=="match")??[];
  return <div className={layout.results}>
    <div role="status">
      <div className={layout.scores}>
        <div>{t("可核对 / 期望行","Checked / expected","可核對 / 預期行數","검사 가능 / 기대 행","照合可能 / 期待行数")}
          <strong data-jsonl-reviewed="">{counts.reviewed} / {counts.expected}</strong></div>
        <div>{t("默认通过","Passed by default","預設通過","기본 통과","標準で合格")}
          <strong data-jsonl-baseline="">{counts.baselinePassed} / {counts.expected}</strong></div>
        <div>{t("试算通过","Passed in trial","試算通過","시험 통과","試算で合格")}
          <strong data-jsonl-passed="">{counts.trialPassed} / {counts.expected}</strong></div>
      </div>
      <p>{t("只核对编号唯一、输出完整的配对。分母包括全部期望行。请另查多余和冲突的输出。",
        "Only unique, complete pairs are checked. All expected lines count. Review extra and conflicting replies separately.",
        "只核對編號唯一、輸出完整的配對。分母包含所有預期行。請另查多餘及衝突的輸出。",
        "ID가 고유하고 완전한 쌍만 검사합니다. 모든 기대 행을 분모에 포함합니다. 추가 및 중복 응답을 별도로 확인하세요.",
        "ID が一意で完全な組のみ照合します。分母は期待値の全行です。余分な回答や ID 重複も確認してください。")}</p>
      <div className={pane.flex}>{(["missing","extra","duplicate","invalid","partial","error"] as const).map(k=>
        <span key={k}>{labels[k]} · {counts[k]}</span>)}</div>
    </div>
    <fieldset className={layout.rules}>
      <legend>{t("本批统一试算","Trial rules for this batch","本批統一試算","이번 일괄 시험 규칙","この一括処理の試算ルール")}</legend>
      {switches.map(key=><label key={key}>
        <input type="checkbox" data-jsonl-rule={key} checked={rule[key]} onChange={e=>{
          apply({...rule,[key]:e.target.checked});move(0);
        }}/>{words.policy[key]}
      </label>)}
      <button type="button" data-jsonl-reset="" className="analysis-action" onClick={()=>{apply(defaultPolicy);move(0);setFilter("attention");}}>
        {t("恢复默认规则","Reset rules","還原預設規則","기본 규칙 복원","標準に戻す")}
      </button>
    </fieldset>
    <div className={pane.box}>
      <label>{t("行状态","Row status","行狀態","행 상태","行の状態")}
        <select data-jsonl-filter="" value={filter} onChange={e=>{setFilter(e.target.value as BatchFilter);move(0);}}>
          {batchFilters.map(k=><option value={k} key={k}>{labels[k]} · {batchView(analysis,k).length}</option>)}
        </select>
      </label>
      <label>{t("按行定位","Go to row","按行定位","행 이동","行を選択")}
        <select data-jsonl-jump="" value={index} disabled={!rows.length} onChange={e=>move(Number(e.target.value))}>
          {rows.length?rows.map((r,i)=><option key={i} value={i}>{line(r,true)}</option>):<option value={0}>—</option>}
        </select>
      </label>
    </div>
    <div className={layout.review}>
      <div className={pane.flex}>
        <button className="analysis-action" type="button" data-jsonl-prev="" disabled={!index} onClick={()=>move(index-1)}>
          {t("上一行","Previous row","上一行","이전 행","前の行")}
        </button>
        <span>{rows.length?index+1:0} / {rows.length}</span>
        <button className="analysis-action" type="button" data-jsonl-next="" disabled={index+1>=rows.length} onClick={()=>move(index+1)}>
          {t("下一行","Next row","下一行","다음 행","次の行")}
        </button>
      </div>
      <div role="status">
        {item ? <div data-jsonl-status={item.status}>
          <strong>{line(item)} · {labels[item.status]}</strong>
          {item.side && item.fault && <div>{words[item.side]} · {problems[item.fault]}</div>}
          {item.result && <div>{words.base} · {words.verdict[item.result.base]}　{words.trial} · {words.verdict[item.result.trial]}</div>}
        </div> : t("没有匹配行。","No matching rows.","沒有相符的行。","일치하는 행이 없습니다.","該当する行はありません。")}
      </div>
      {item && <div className={pane.flex}>
        {(["expected","observed"] as const).map(side=>{
          const span=item[side];
          return span && <button type="button" className="analysis-action" data-jsonl-locate={side} key={side} onClick={()=>locate(side,span)}>
            {t("选中原行","Select line","選取原行","원문 행 선택","元の行を選択")} · {words[side]}
          </button>;
        })}
      </div>}
      {!!issues.length && <>
        <label className={layout.show}>
          <input type="checkbox" data-jsonl-paths="" checked={paths} onChange={e=>reveal(e.target.checked)}/>
          {t("显示本地字段路径","Show field paths","顯示本機欄位路徑","필드 경로 표시","項目パスを表示")}
        </label>
        <div className={css.issues} role="group" tabIndex={0} aria-label={words.views.differences}>
          {issues.map(field=><div key={field.id}>
            #{field.id} · {words.field[field.issue]} · {words.verdict[field.trial?"pass":"fail"]}
            {paths && (["expected","observed"] as const).map(side=>{
              const node=field[side];
              return node && <div key={side}>{words[side]} <bdi dir="ltr" className={layout.path}>{displayLocalPath(node.path)}</bdi></div>;
            })}
          </div>)}
        </div>
      </>}
    </div>
    <div className={pane.flex}>
      <button className="analysis-action" type="button" data-jsonl-export="" onClick={save}>
        {t("下载本批计数","Download batch counts","下載本批計數","일괄 집계 다운로드","一括集計を保存")}
      </button>
      <span>{t("不含编号、路径和原文。","No IDs, paths or source text.","不含編號、路徑與原文。","ID, 경로, 원문 제외","ID、パス、原文を除外。")}</span>
    </div>
    {failed && <p role="alert">{t("请重试下载。","Retry download.","請重試下載。","다운로드를 다시 시도하세요.","もう一度保存してください。")}</p>}
  </div>;
}
