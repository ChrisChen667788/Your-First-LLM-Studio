import { useEffect, useRef, useState, type ReactNode } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { LoadOutcome } from "./local-load";
import { StructuredContext } from "./StructuredContext";
import { parseSumFile, metaDifferences, type StructuredMeta } from "./structured-report";
import { probeByteLimit, type ProbeReport } from "./json-probe";
import { compareProbes, type Difference, type Slot } from "./probe-stability";
import { ProbeStability } from "./ProbeStability";
import { ProbeTiming } from "./ProbeTiming";
import { ProbeChecklist } from "./ProbeChecklist";
import pane from "./DeviceInsight.module.css";
import css from "./ProbeStability.module.css";

type Reading={report?:ProbeReport;meta?:StructuredMeta|null;stage:"empty"|"pending"|"failed"|"ready"};
type Files=Record<Slot,Reading>;
const empty:Reading={stage:"empty"};
const initial:Files={A:empty,B:empty};
const services={"lm-studio":"LM Studio",ollama:"Ollama",vllm:"vLLM"};
type Props={labels:Record<LoadOutcome,string>;render:(report:ProbeReport)=>ReactNode};

function Mismatch({reasons}:{reasons:Difference[]}) {
  const t=useInterfaceText();
  const text:Record<Difference,string>={
    duplicate:t("两份记录相同，请选另一次运行。","Identical observations. Choose a different run.","兩份紀錄相同，請另選一次執行。","같은 기록입니다. 다른 실행을 선택하세요.","同じ記録です。別の実行を選んでください。"),
    service:t("服务协议不同","Different service","服務協定不同","서비스 다름","サービスが異なります"),
    revision:t("题面版本不同","Task revision differs","題目版本不同","문항 버전 다름","設問の版が異なります"),
    sequence:t("请求顺序不同","Different order","要求順序不同","순서 다름","順序が異なります"),
    timeout:t("单次时限不同","Timeouts differ","單次時限不同","개별 제한 다름","要求ごとの制限が異なります"),
    budget:t("总预算不同","Budgets differ","總預算不同","총 제한 다름","総予算が異なります"),
    rounds:t("轮次不同","Rounds differ","輪次不同","회차 다름","回数が異なります"),
    mode:t("思考模式冲突","Conflicting thinking modes","思考模式衝突","사고 모드 충돌","思考モード不一致"),
    identity:t("模型身份发生变化","Model identity changed","模型識別發生變化","모델 변경됨","モデルが変化しました"),
  };
  return <div data-probe-conflict="" className={css.issue} role="status">
    <strong>{t("暂停合并，仅查看单份报告","Review files separately","暫停合併，僅檢視個別報告","개별 보고서만 확인하세요","個別の結果のみ表示しています")}</strong>
    <ul>{reasons.map(key=><li data-difference={key} key={key}>{text[key]}</li>)}</ul>
  </div>;
}

export function ProbeWorkspace({labels,render}:Props) {
  const t=useInterfaceText();
  const [files,setFiles]=useState<Files>(initial);
  const [previous,setPrevious]=useState<Files>();
  const [revision,refresh]=useState(0);
  const tickets=useRef({A:0,B:0});
  const buttons=useRef<Record<Slot,HTMLInputElement|null>>({A:null,B:null});
  useEffect(()=>{
    const gate=tickets.current;
    return ()=>{gate.A++;gate.B++;};
  },[]);
  const busy=files.A.stage==="pending"||files.B.stage==="pending";
  async function read(k:Slot,file:File) {
    const id=++tickets.current[k];
    if(!busy && (files.A.report||files.B.report)) setPrevious(files);
    setFiles(old=>({...old,[k]:{stage:"pending"}}));
    let next:Reading;
    try {
      if(!file.size || file.size>probeByteLimit) throw Error();
      const raw=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
      if(id!==tickets.current[k]) return;
      next={stage:"ready",...parseSumFile(raw)};
    } catch { next={stage:"failed"}; }
    if(id!==tickets.current[k]) return;
    setFiles(old=>({...old,[k]:next}));
    refresh(v=>v+1);
  }
  function restore(next:Files) {
    tickets.current.A++;tickets.current.B++;
    setFiles(next);
    setPrevious(undefined);
    refresh(v=>v+1);
    buttons.current.A?.focus();
  }
  const a=files.A.report, b=files.B.report;
  const left=files.A.meta??null,right=files.B.meta??null;
  const incompatible=a && b && metaDifferences(left,right).length>0;
  const cross=a && b && !incompatible ? compareProbes(a,b) : null;
  const ready=cross?.analysis;
  const hasFile=!!a||!!b||files.A.stage!=="empty"||files.B.stage!=="empty";
  const title=t("同题对照报告","Comparison report","同題對照報告","비교 보고서","比較レポート");
  return <div className={css.workspace} data-probe-workspace="">
    <div className={css.heading}>
      <strong>{t("比较两次运行","Compare runs","比較兩次執行","두 실행 비교","2回の実行を比較")}</strong>
      <span>Chat Completions · total-pairs · v1 / v2 · JSON ≤ 64 KiB</span>
    </div>
    <div className={css.files}>{(["A","B"] as const).map(k=>{
      const {report,stage}=files[k];
      const action=(report?t("替换","Replace","更換","교체","差し替え"):t("导入","Import","匯入","가져오기","読込"))+" "+k;
      return <div key={k} className={css.file}>
        <div className={css.heading}>
          <strong>{k} · {k==="A"?t("先前","Earlier","上次","이전","前回"):t("复测","Retest","複測","재측정","再測定")}</strong>
          <label className={"analysis-action "+css.picker}>
            {action}
            <input type="file" data-probe-slot={k} accept=".json,application/json"
              aria-label={action+" · "+title} ref={el=>{buttons.current[k]=el;}} onChange={e=>{
                const selected=e.target.files?.[0]; e.target.value=""; if(selected) void read(k,selected);
              }}/>
          </label>
        </div>
        {stage==="pending" && <span role="status">{t("核对中…","Checking…","檢查中…","확인 중…","照合中…")}</span>}
        {stage==="empty" && <span>{k==="A"?t("导入原始记录，可单独查看。","Load a run to review it here.","匯入原始紀錄，可單獨查看。","기존 기록을 개별 확인할 수 있습니다.","前回の記録を単独でも確認できます。"):
          t("选择相同设置下的另一次运行。","Choose another run with the same settings.","選擇設定相同的另一次執行。","같은 설정의 다른 실행을 선택하세요.","同じ設定で別の記録を選びます。")}</span>}
        {stage==="failed" && <span role="alert">{t("无法核对题面版本、顺序或格式。请选择原始加法对照报告。","Cannot verify revision, order or format. Choose the original sum comparison.","無法核對題目版本、順序或格式。請選擇原始加法對照報告。","문항 버전, 순서 또는 형식이 잘못됐습니다. 덧셈 비교 원본을 선택하세요.","版・順序・形式を確認できません。加算比較の元ファイルを選んでください。")}</span>}
        {report && <div data-probe-summary={k} role="status">
          <strong>{services[report.service]} · {t("轮次","Rounds","輪次","회차","ラウンド")} {report.rounds} · {t("4 题 × 2 种方式","4 tasks × 2 methods","4 題 × 2 種方式","4문항 × 2가지 방식","4問 × 2方式")}</strong>
          <div>{t("单次 / 总预算","Timeout / budget","單次 / 總預算","개별 / 총 제한","1回 / 総予算")}　{report.timeoutMs} / {report.budgetMs} ms</div>
          <span>{t("有响应","Replies","有回應","응답","応答")} {report.rows.filter(r=>r.detail).length} / {report.rounds*8}</span>
        </div>}
      </div>;
    })}</div>
    {hasFile && <div className={pane.flex}>
      <button type="button" data-probe-reset="" className="analysis-action" onClick={()=>restore(initial)}>
        {t("全部清空","Clear all","全部清空","모두 지우기","すべて消去")}</button>
      {a && b && !busy && <button type="button" className="analysis-action" data-probe-swap="" onClick={()=>{
        setPrevious(files);setFiles({A:files.B,B:files.A});refresh(v=>v+1);
      }}>{t("交换 A、B","Swap A and B","交換 A、B","A와 B 바꾸기","A と B を入れ替え")}</button>}
      {previous && <button type="button" data-probe-undo="" className="analysis-action" onClick={()=>restore(previous)}>
        {t("撤销导入","Undo import","復原匯入","가져오기 취소","読込を取り消す")}</button>}
      <span className="analysis-note">{t("更换报告会清除本页临时勾选，请先保存复查清单。","Save the checklist before replacing reports. Selections reset on import.","更換報告會清除本頁暫存勾選，請先儲存複查清單。","보고서 교체 시 선택이 지워집니다. 목록을 먼저 저장하세요.","読込で選択が消えます。先にリストを保存してください。")}</span>
    </div>}
    {!busy && (a||b) && <div key={revision} className={css.main}>
      <StructuredContext first={a?left:right} second={a&&b?right:undefined}/>
      {cross && !ready && <Mismatch reasons={cross.reasons}/>}
      {ready && <ProbeStability data={ready} labels={labels}/>}
      {a && b && ready && <ProbeChecklist first={a} second={b}/>}
      {a && b ? <>
        {([a,b]).map((report,i)=><details className={pane.row} key={i} data-probe-run={i?"B":"A"}>
          <summary>{title} {i?"B":"A"} · {services[report.service]}</summary>
          {render(report)}
          {!ready && <ProbeTiming first={report}/>}
        </details>)}
        {ready && <ProbeTiming first={a} second={b}/>}
      </>:<>{render((a??b)!)}<ProbeTiming first={(a??b)!}/></>}
    </div>}
  </div>;
}
