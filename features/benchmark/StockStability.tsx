"use client";

import { useEffect, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import {useStockFailureLabels} from "./useStockFailureLabels";
import { sides, type StockReport, type StockSide } from "./inventory";
import { analyzeStockStability, maxStockRuns, readStabilitySource, type StabilityIssue } from "./stock-stability";
import {readStockObservations,type StockObservationsFile} from "./stock-observations";
import {StockErrorHistory} from "./StockErrorHistory";
import type {DiagnoseAction} from "./stock-diagnostic";
import pane from "./DecisionReturn.module.css";
import css from "./InventorySetup.module.css";

type Entry = {report:StockReport;source:string;observation?:StockObservationsFile};
type Group = { entries:Entry[]; issue?: StabilityIssue; busy?: boolean; result?:ReturnType<typeof analyzeStockStability> };

function ObservationPicker({entry,index,onChange}:{
  entry:Entry;index:number;onChange:(observation?:StockObservationsFile)=>void;
}){
  const t=useInterfaceText();
  const picker=useRef<HTMLInputElement>(null),ticket=useRef(0);
  const [stage,setStage]=useState<"reading"|"invalid">();
  useEffect(()=>()=>{ticket.current++;},[]);
  async function read(file:File){
    const id=++ticket.current;
    onChange();
    setStage("reading");
    try{
      const data=await readStockObservations(file,entry.report,entry.source);
      if(id!==ticket.current)return;
      setStage(undefined);
      onChange(data);
    }catch{if(id===ticket.current)setStage("invalid");}
  }
  const state=stage??(entry.observation?"ready":"empty");
  const run=t("轮次","Run","輪次","회차","実行回")+" "+index;
  const clear=t("移除","Remove","移除","제거","削除");
  return <div className={pane.cell}>
    <div className={pane.bar}>
      <label className={css.file+" analysis-action"} data-disabled={!entry.source}>
        {run} · {t("打开观测","Open observations","開啟觀測","관측 기록 열기","観測記録を開く")}
        <input className="sr-only" type="file" accept=".json,application/json" ref={picker}
          disabled={!entry.source} data-stability-observation={index} onChange={e=>{
            const file=e.currentTarget.files?.[0];
            e.currentTarget.value="";
            if(file)void read(file);
          }}/>
      </label>
      <button type="button" className="analysis-action" data-stability-remove={index} disabled={state==="empty"}
        aria-label={clear+" · "+run} onClick={()=>{
          ticket.current++;
          setStage(undefined);
          onChange();
          picker.current?.focus();
        }}>{clear}</button>
    </div>
    <span role="status" data-stability-badge={index} data-state={state}>
      {!entry.source?t("无法核对报告指纹。","Cannot verify this report.","無法核對報告指紋。","보고서 지문을 확인할 수 없습니다.","レポートの指紋を確認できません。"):
        state==="reading"?t("读取中…","Reading…","讀取中…","읽는 중…","読み込み中…"):
        state==="invalid"?t("无法核对。请使用该轮原始观测文件，最多 16 KiB。","Choose the matching observations file for this run, up to 16 KiB.",
          "無法核對。請使用該輪原始觀測檔，最多 16 KiB。","해당 회차의 원본 관측 파일을 선택하세요. 최대 16 KiB입니다.","この回に対応する 16 KiB 以下の観測ファイルを選択してください。"):
        state==="ready"?t("已关联","Linked","已關聯","연결됨","関連付け済み"):null}
    </span>
  </div>;
}

export function StockStability({report,initialObservation,onDiagnose}:{
  report:StockReport;initialObservation?:StockObservationsFile;onDiagnose?:DiagnoseAction;
}) {
  const t = useInterfaceText();
  const failure=useStockFailureLabels();
  const picker = useRef<HTMLInputElement>(null);
  const ticket = useRef(0);
  const [group,update] = useState<Group>();
  useEffect(() => () => { ticket.current++; }, [report]);
  const {entries,issue,busy,result}:Group=group?.entries[0].report===report?group:{entries:[{report,source:""}]};
  const runs=entries.map(e=>e.report);
  if (report.stop !== null) return null;
  async function read(file:File) {
    const id = ++ticket.current;
    update({entries,busy:true});
    const next = await readStabilitySource(runs,file);
    if (ticket.current !== id) return;
    update("issue" in next ? {entries,issue:next.issue} : {entries:[...entries,next]});
  }
  function restore(previous:Entry[]) {
    ticket.current++;
    update({entries:previous});
    picker.current?.focus();
  }
  function attach(entry:Entry,observation?:StockObservationsFile){
    // Index alone is unsafe: undo and replace may reuse the same run number.
    update(prev=>prev?.result&&prev.entries[0].report===report
      ?{...prev,entries:prev.entries.map(v=>v.report===entry.report?{...v,observation}:v)}
      :prev);
  }
  const errors:Record<StabilityIssue,string> = {
    invalid:t("请选择原始库存报告，最多 96 KiB。补测报告不能计为新一轮。","Choose an original inventory report up to 96 KiB. Retries cannot count as new runs.","請選擇原始庫存報告，最多 96 KiB。補測報告不能計為新一輪。","96 KiB 이하의 재고 보고서 원본을 선택하세요. 재검사는 새 실행에 포함되지 않습니다.","96 KiB 以下の元の在庫レポートを選択してください。再試行は別の実行に数えません。"),
    incomplete:t("本轮中断。请选择两侧均已运行完毕的报告。","Interrupted run. Choose a report that finished both sides.","本輪中斷。請選擇雙方均已執行完畢的報告。","중단된 실행입니다. 양쪽 모두 끝난 보고서를 선택하세요.","実行が中断されました。両側が終了したレポートを選択してください。"),
    settings:t("服务、输出约束或时限不同。请核对两侧设置。","Services, output constraints or time limits differ. Check both sides.","服務、輸出限制或時限不同。請核對雙方設定。","서비스, 출력 제약 또는 시간 제한이 다릅니다. 양쪽 설정을 확인하세요.","サービス、出力制約、制限時間のいずれかが違います。両側の設定を確認してください。"),
    duplicate:t("已有相同的回答和耗时记录，未重复计入。","Same answers and timings already counted.","已有相同的回答和耗時記錄，未重複計入。","같은 답변과 소요 시간 기록이 이미 포함되어 있습니다.","同じ回答と所要時間の記録は集計済みです。"),
    limit:t("已达轮次上限。","Run limit reached.","已達輪次上限。","실행 수 한도에 도달했습니다.","実行回数が上限に達しました。"),
  };
  const labels = {
    samePass:t("通过 · 同答","Pass · identical","通過 · 同答","통과 · 동일","合格 · 同一"),
    variedPass:t("通过 · 异答","Pass · varied","通過 · 異答","통과 · 다름","合格 · 差異あり"),
    sameFail:t("未过 · 同答","Fail · identical","未過 · 同答","실패 · 동일","不合格 · 同一"),
    variedFail:t("未过 · 异答","Fail · varied","未過 · 異答","실패 · 다름","不合格 · 差異あり"),
    changed:t("得分变化","Score changed","得分變化","점수 변동","得点変動"),
    gap:t("不可判分","Unscorable","無法評分","채점 불가","採点不可"),
  };
  const round=t("轮次","Run","輪次","회차","実行回");
  function reason(side:StockSide,index:number){
    // Group the same failure across rounds, with neither answers nor filenames.
    const groups=new Map<string,number[]>();
    runs.forEach((run,i)=>{
      const state=run[side].rows[index]?.status;
      if(!state||state==="complete")return;
      const key=failure[state];
      groups.set(key,[...(groups.get(key)??[]),i+1]);
    });
    if(!groups.size)return labels.gap;
    return [...groups].map(([key,indices])=><div data-stability-gap="" key={key}>
      {key}<span className={css.values}>{round} {indices.join(", ")}</span>
    </div>);
  }
  const full = runs.length >= maxStockRuns;
  return <details data-stock-stability="" className={pane.divider}>
    <summary>{t("多轮稳定性","Stability across runs","多輪穩定性","여러 실행의 안정성","複数回の安定性")}</summary>
    <div className={pane.flow}>
      <p>{t("上方报告计为第一轮。逐份添加独立完成的报告，至少两轮可对照。","The report above is run 1. Add independent runs one at a time. Comparison needs at least two.","上方報告計為第一輪。逐份新增獨立完成的報告，至少兩輪可比對。","위 보고서가 첫 실행입니다. 독립 실행을 하나씩 추가하세요. 두 건부터 비교할 수 있습니다.","上が 1 回目です。別々に実行したレポートを 1 件ずつ追加します。2 件から比較できます。")}</p>
      <div className={pane.bar}>
        <label className={"analysis-action "+css.file} data-disabled={full}>
          {t("添加完整报告","Add full report","新增完整報告","전체 보고서 추가","完全なレポートを追加")}
          <input className="sr-only" type="file" data-stability-file="" accept=".json,application/json" disabled={full} ref={picker}
            onChange={e=>{
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              if (file) void read(file);
            }}/>
        </label>
        {busy ? <button className="analysis-action" type="button" data-stability-cancel="" onClick={()=>restore(entries)}>
          {t("取消读取","Cancel read","取消讀取","읽기 취소","読み込みをキャンセル")}
        </button> : runs.length > 1 && <>
          <button className="analysis-action" type="button" data-stability-undo="" onClick={()=>restore(entries.slice(0,-1))}>
            {t("撤销上次添加","Undo last addition","復原上次新增","마지막 추가 취소","直前の追加を取り消す")}
          </button>
          {runs.length > 2 && <button className="analysis-action" type="button" data-stability-clear="" onClick={()=>restore(entries.slice(0,1))}>
            {t("只留首轮","Keep first only","只留首輪","첫 실행만 유지","初回のみ残す")}
          </button>}
        </>}
      </div>
      <span role="status" data-stability-count={runs.length}>{busy ? t("读取中…","Reading…","讀取中…","읽는 중…","読み込み中…")
        : t("已选轮次","Runs selected","已選輪次","선택한 실행","選択した実行")+" · "+runs.length+" / "+maxStockRuns}</span>
      {issue && <p role="alert" data-stability-error={issue}>{errors[issue]}</p>}
      {runs.length > 1 && !busy && <label className={css.confirm}>
        <input type="checkbox" data-stability-confirm="" checked={!!result}
          onChange={e=>update({entries,result:e.target.checked?analyzeStockStability(runs):null})}/>
        {t("已人工核对各轮独立运行，A、B 各自的模型、量化、模板和设备未变。报告无法自动确认。","I checked that runs were independent and each side kept its model, quantization, template and device. Reports alone cannot confirm this.","已人工核對各輪獨立執行，A、B 各自的模型、量化、範本和裝置未變。報告無法自動確認。","독립 실행이며 양쪽의 모델, 양자화, 템플릿, 장치가 각각 유지됐음을 직접 확인했습니다. 보고서만으로는 확인할 수 없습니다.","各実行が独立し、各側のモデル、量子化、テンプレート、端末が同じことを確認しました。レポートだけでは確認できません。")}
      </label>}
      {result && <div className={pane.flow} data-stability-result="">
        <div role="status" className={pane.highlight}>
          <strong>{t("每轮都通过","Passed every run","每輪都通過","매번 통과","毎回合格")}</strong>
          <div className={pane.bar}>{sides.map(k=><span key={k} data-stability-total={k}>{k} · {result.paired ? result[k]+" / "+result.paired : "—"}</span>)}</div>
          {t("不可判分，双方均排除","Excluded from both sides","無法評分，雙方均排除","채점 불가로 양쪽에서 제외","採点できず両側から除外")} · {result.excluded}
        </div>
        <p>{t("仅计入每轮双方都可判分的题。按原文比较回答，包括空格和字段顺序。即使温度为零，回答变化也不能证明模型已更新。",
          "Counts require both sides to be scorable every round. Answer text includes spaces and key order. A change at temperature zero does not prove a model update.",
          "僅計入每輪雙方都可評分的題。按原文比對回答，包括空格和欄位順序。即使溫度為零，回答變化也不能證明模型已更新。",
          "매번 양쪽 모두 채점 가능한 문항만 셉니다. 공백과 키 순서까지 비교합니다. 온도가 0이어도 답변 차이만으로 모델 업데이트를 확인할 수 없습니다.",
          "毎回両側で採点できた問題だけを数えます。回答は空白やキー順も比較します。温度が 0 でも回答の変化だけではモデル更新を確認できません。")}</p>
        {result.orderChanged && <p data-stability-order="">{t("请求顺序有变化，按 A、B 分别对照。","Request order varied. Each side is tracked separately.","請求順序有變化，按 A、B 分別比對。","요청 순서가 바뀌어도 A, B를 각각 비교합니다.","リクエスト順が異なります。A、B を個別に比較します。")}</p>}
        <table className={css.grid}>
          <caption>{t("各题得分与回答一致性","Scores and answer consistency by task","各題得分與回答一致性","문항별 점수와 답변 일치 여부","各問の得点と回答の一致")}</caption>
          <thead><tr><th scope="col">#</th>{sides.map(k=><th scope="col" key={k}>{k}</th>)}</tr></thead>
          <tbody>{result.rows.map(row=><tr key={row.slot} data-stability-task={row.slot}>
            <th scope="row">{row.slot}</th>
            {sides.map(k=><td key={k} data-stability-state={row[k]}>{row[k]==="gap"?reason(k,row.slot-1):labels[row[k]]}</td>)}
          </tr>)}</tbody>
        </table>
        <details className={pane.divider} data-stability-observations="">
          <summary>{t("补充各轮观测记录","Add observations for each run","補充各輪觀測紀錄","회차별 관측 기록 추가","各回の観測記録を追加")}</summary>
          <div className={pane.flow}>
            <p>{t("首轮沿用上方观测。其余轮次可分别打开对应文件，补充错误细节。计分不变。",
              "Run 1 uses the observations above. Add each other run’s file for more details. Scores stay unchanged.",
              "首輪沿用上方觀測。其他輪次可分別開啟對應檔案，補充錯誤細節。計分不變。",
              "첫 회차는 위 관측 기록을 사용합니다. 나머지 회차별 파일을 열어 오류를 확인하세요. 점수는 그대로입니다.",
              "初回は上の観測記録を使用します。各回のファイルを開くとエラーの詳細を確認できます。採点は変わりません。")} <bdi dir="ltr">*-observations.json</bdi></p>
            {entries.slice(1).map((entry,i)=><ObservationPicker key={entry.source||i} entry={entry} index={i+2}
              onChange={v=>attach(entry,v)}/>)}
          </div>
        </details>
        <StockErrorHistory onDiagnose={onDiagnose} runs={entries.map((entry,i)=>({report:entry.report,observation:i?entry.observation:initialObservation}))}/>
      </div>}
    </div>
  </details>;
}
