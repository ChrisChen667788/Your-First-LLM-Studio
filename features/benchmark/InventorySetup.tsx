import {useRef,useState} from "react";
import {useInterfaceText} from "@/components/layout/LocaleProvider";
import {useInventoryFocus} from "./inventory-entry";
import {services,type LoadService} from "./local-load";
import {freshProbeFile} from "./probe-timing";
import {stockCommand,stockSheets,stockTasks,sides,type StockOptions,type StockReport} from "./inventory";
import {useStockFailureLabels} from "./useStockFailureLabels";
import type {StockObservationsFile} from "./stock-observations";
import {StockDiagnosticDialog,type Experiment} from "./StockDiagnosticDialog";
import {diagnosticPlan} from "./stock-diagnostic-plan";
import {canDiagnose,diagnosticOutcome,type DiagnoseAction} from "./stock-diagnostic";
import {StockObservations} from "./StockObservations";
import {validContextFlags} from "./StockObservationOptions";
import {StockDiagnosis} from "./StockDiagnosis";
import {StockHandoffImport,StockHandoffExport} from "./StockHandoff";
import {stockCounts} from "./stock-handoff";
import {StockFailureCard} from "./StockFailureCard";
import {StockIdentityOption} from "./StockIdentityOption";
import {StockRecovery} from "./StockRecovery";
import {StockRecipePreview} from "./StockRecipePreview";
import {StockStability} from "./StockStability";
import {StockComparison} from "./StockComparison";
import {readRecoverySource,type StockRecipe} from "./stock-recovery";
import {StockRepeat} from "./StockRepeat";
import pane from "./DeviceInsight.module.css";
import css from "./InventorySetup.module.css";
import layout from "./PersonalJsonCheck.module.css";

type Props={onLoad:(expected:string,A:string,B:string)=>void;busy:boolean};
const names:Record<LoadService,string>={"lm-studio":"LM Studio",ollama:"Ollama",vllm:"vLLM"};
const initial:StockOptions={A:"lm-studio",B:"ollama",mode:"prompt",order:"AB",budgetMs:360000,timeoutMs:60000};

export function InventorySetup({entry=0,...props}:Props & {entry?:number}){
  const t=useInterfaceText();
  const [open,show]=useState(false);
  const panel=useInventoryFocus(entry,open);
  return <details ref={panel} className={pane.row+" "+css.panel} data-inventory="" onToggle={e=>show(e.currentTarget.open)}>
    <summary>{t("用两个本机模型生成库存答卷","Run inventory tasks on two local models","用兩個本機模型產生庫存答卷","로컬 모델 두 개로 재고 문제 풀기","ローカルの 2 モデルで在庫問題を実行")}</summary>
    {open && <><Commands/><ImportStock {...props}/></>}
  </details>;
}

function Commands(){
  const t=useInterfaceText();
  const [options,set]=useState(initial);
  const [file,prepare]=useState("");
  const [timing,record]=useState(false);
  const [identity,attach]=useState(false);
  const [flags,setFlags]=useState("");
  const prompt=t("仅提示","Prompt only","僅提示","프롬프트만","指示のみ");
  function change(diff:Partial<StockOptions>){set({...options,...diff});prepare("");if(diff.A||diff.B)setFlags("");}
  return <>
    <p>{t("仅使用 6 道固定中文题，串行请求各 6 次。命令需自行在项目根目录运行，报告含模型返回的 JSON。不会发送本页输入。",
      "Six fixed Chinese tasks per model, one at a time. Run the command in the project root. Reports contain JSON answers. Page inputs stay here.",
      "每個模型依序執行 6 道固定中文題。請在專案根目錄執行命令。報告含 JSON 答案，不會傳送本頁輸入。",
      "고정된 중국어 6문항을 모델별로 순차 실행합니다. 프로젝트 루트에서 명령을 실행하세요. 보고서에는 JSON 답변이 포함되며 이 페이지의 입력은 전송하지 않습니다.",
      "中国語の固定 6 問をモデルごとに順次実行します。プロジェクト直下でコマンドを実行してください。レポートには JSON 回答が含まれ、このページの入力は送信しません。")}</p>
    <div className={pane.box}>
      {sides.map(k=><label key={k}>{k} · {t("本机服务","Local service","本機服務","로컬 서비스","ローカルサービス")}
        <select value={options[k]} data-stock-side={k} onChange={e=>change({[k]:e.target.value})}>
          {services.map(s=><option key={s} value={s}>{names[s]}</option>)}
        </select></label>)}
      <label>{t("请求方式","Request format","請求方式","요청 형식","リクエスト形式")}
        <select data-stock-mode="" value={options.mode} onChange={e=>change({mode:e.target.value as StockOptions["mode"]})}>
          <option value="prompt">{prompt}</option><option value="schema">JSON Schema</option>
        </select></label>
      <label>{t("顺序","Order","順序","순서","順序")}
        <select data-stock-order="" value={options.order} onChange={e=>change({order:e.target.value as StockOptions["order"]})}>
          <option value="AB">A → B</option><option value="BA">B → A</option>
        </select></label>
      <label>{t("单次时限","Request timeout","單次時限","요청 제한","1 件の制限時間")}
        <select data-stock-timeout="" value={options.timeoutMs} onChange={e=>change({timeoutMs:Number(e.target.value)})}>
          <option value={60000}>60 s</option><option value={120000}>120 s</option>
        </select></label>
    </div>
    <StockIdentityOption value={identity} services={options} flags={flags} changeFlags={v=>{setFlags(v);prepare("");}}
      change={v=>{attach(v);if(!v)setFlags("");prepare("");}}/>
    {(options.A==="ollama"||options.B==="ollama")&&<label className={css.confirm}>
      <input type="checkbox" data-stock-record-load="" checked={timing} onChange={e=>{record(e.target.checked);prepare("");}}/>
      {t("记录 Ollama 返回的加载耗时（如有）。新增字段需用新版打开。","Save Ollama load time if reported. Extra fields require a current reader.","記錄 Ollama 回傳的載入耗時（如有）。新增欄位需用新版開啟。","Ollama가 보고한 로드 시간이 있으면 저장합니다. 추가 필드에는 새 버전이 필요합니다.","Ollama が返す読み込み時間があれば記録します。追加項目の表示には新版が必要です。")}
    </label>}
    <div className={pane.flex}>
      <button type="button" data-stock-prepare="" disabled={!validContextFlags(flags)} className="analysis-action" onClick={()=>prepare(freshProbeFile().replace("total-pairs-","inventory-"))}>
        {file?t("更换文件名","New filename","更換檔名","파일 이름 변경","別のファイル名"):t("生成命令","Prepare commands","產生命令","명령 생성","コマンドを作成")}
      </button>
      <span>{t("总预算","Total budget","總預算","전체 제한","合計制限")} · 6 min</span>
    </div>
    {file&&<div role="status">
      <p>{t("将 MODEL_A、MODEL_B 换成各自目录中的模型 ID。第一行只检查参数，第二行才请求服务。",
        "Replace MODEL_A and MODEL_B with local model IDs. The first command only checks arguments. The second contacts both services.",
        "將 MODEL_A、MODEL_B 換成各自的模型 ID。第一行只檢查參數，第二行才請求服務。",
        "MODEL_A와 MODEL_B를 로컬 모델 ID로 바꾸세요. 첫 명령은 인수 확인용이며 두 번째부터 서비스를 호출합니다.",
        "MODEL_A と MODEL_B を各モデル ID に置き換えます。1 行目は引数確認のみ、2 行目でサービスを呼び出します。")}</p>
      {[false,true].map(run=><code dir="ltr" data-stock-command={String(run)} key={String(run)}>{stockCommand(options,file,run)}{timing&&(options.A==="ollama"||options.B==="ollama")?" --load-timing":""}{identity?flags||" --identity":""}</code>)}
    </div>}
  </>;
}

function ImportStock({onLoad,busy}:Props){
  const t=useInterfaceText();
  const ticket=useRef(0);
  const [draftChecklist,cacheChecklist]=useState<StockRecipe>();
  const [loaded,set]=useState<{report:StockReport;source:string;id:number;plan?:StockRecipe}>();
  const [observation,observe]=useState<StockObservationsFile>();
  const report=loaded?.report;
  const [experiment,open]=useState<Experiment>();
  const diagnose:DiagnoseAction=(original,side,slot,trigger,detail)=>{
    if(!canDiagnose(original,side,slot))return;
    const plan=diagnosticPlan(original,side,slot);
    const row=detail??(original===report?observation?.[side].rows.find(r=>r.slot===slot):undefined);
    if(row)plan.before[side]=diagnosticOutcome(original[side].rows.find(r=>r.slot===slot),row);
    open({plan,trigger});
  };
  const picker=useRef<HTMLInputElement>(null);
  const [resetDraft,bumpDraft]=useState(0);
  const [stage,mark]=useState<"idle"|"reading"|"error">("idle");
  function clear(){open(undefined);bumpDraft(n=>n+1);cacheChecklist(undefined);ticket.current++;observe(undefined);set(undefined);mark("idle");picker.current?.focus();}
  async function read(file:File){
    open(undefined);
    const current=++ticket.current;
    observe(undefined);set(undefined);mark("reading");
    try{
      const next=await readRecoverySource(file);
      if(current===ticket.current){set({...next,id:current,plan:draftChecklist});cacheChecklist(undefined);mark("idle");}
    }catch{if(current===ticket.current){cacheChecklist(undefined);mark("error");}}
  }
  const sheets=report&&stockSheets(report);
  const reasons={
    identity:t("模型身份变化或未确认","Model changed or not confirmed","模型身分改變或未確認","모델 변경 또는 확인 불가","モデルの変更または未確認"),
    service:t("本机服务不可用或拒绝请求","Service unavailable or rejected request","本機服務無法使用或拒絕請求","서비스 연결 또는 요청 실패","サービス未接続または要求拒否"),
    timeout:t("请求超时","Request timeout","請求逾時","요청 시간 초과","タイムアウト"),
    budget:t("总时限已到","Budget exhausted","已達總時限","시간 한도 도달","合計時間超過"),
    cancelled:t("已取消","Cancelled","已取消","취소됨","キャンセル済み"),
    protocol:t("回包不受支持","Unsupported response","回應格式不支援","지원하지 않는 응답","非対応の応答"),
    limit:t("回包超限","Response too large","回應超限","응답 크기 초과","応答の上限超過"),
  };
  const labels=useStockFailureLabels();
  return <div className={css.load}>
    <div className={pane.flex}>
      <label className={"analysis-action "+css.file}>
        {t("选择库存报告","Open inventory report","選擇庫存報告","재고 보고서 열기","在庫レポートを開く")}
        <input className="sr-only" type="file" ref={picker} data-stock-file="" accept=".json" onChange={e=>{
          const file=e.target.files?.[0];e.target.value="";if(file)void read(file);
        }}/>
      </label>
      <button type="button" className="analysis-action" data-stock-clear="" onClick={clear} disabled={stage==="idle"&&!report&&!draftChecklist}>
        {t("清除预览","Clear preview","清除預覽","미리보기 지우기","プレビューを消去")}</button>
      <span>JSON · 96 KiB</span>
    </div>
    <StockHandoffImport key={resetDraft}/>
    {stage==="reading"&&<p role="status">{t("读取中","Reading","讀取中","읽는 중","読み込み中")}</p>}
    {stage==="error"&&<p role="alert">{t("请选择原始库存报告，检查大小和格式。","Use the original inventory file. Check its size and format.","請確認原始庫存報告的大小與格式。","원본 재고 파일의 크기와 형식을 확인하세요.","元の在庫ファイルのサイズと形式を確認してください。")}</p>}
    {!loaded&&stage!=="reading"&&<StockRecipePreview key={resetDraft} onDraft={cacheChecklist}/>}
    {report && sheets && <div key={"preview-"+loaded?.id} data-stock-preview="">
      <p role="status">{report.order==="AB"?"A → B":"B → A"} · {report.mode==="prompt"?t("仅提示","Prompt only","僅提示","프롬프트만","指示のみ"):"JSON Schema"} · {report.timeoutMs/1000} s / {report.budgetMs/1000} s</p>
      {report.stop&&<p role="status">{reasons[report.stop]}</p>}
      <StockDiagnosis report={report}/>
      {!report.stop&&<StockHandoffExport counts={stockCounts(report)}/>}
      {loaded&&report.stop!=="identity"&&<StockObservations onDiagnose={diagnose} onRead={data=>{if(ticket.current===loaded.id)observe(data);}} report={report} source={loaded.source}/>}
      {loaded&&report.stop==="identity"&&<StockFailureCard report={report} source={loaded.source}/>}
      <table className={css.grid}>
        <caption>{t("任务号与两份结果","Task and results","任務與結果","작업 및 결과","問題と結果")}</caption>
        <thead><tr><th scope="col">#</th>{sides.map(k=><th scope="col" key={k}>{k} · {names[report[k].service]}</th>)}</tr></thead>
        <tbody>{stockTasks.map((_,i)=><tr key={i}><th scope="row">{i+1}</th>
          {sides.map(k=>{
            const row=report[k].rows[i],check=sheets.review?.rows[i][k];
            return <td key={k}>{!row?"—":row.status!=="complete"?labels[row.status]:
              !check?"JSON":check.status==="pass"?t("通过","Pass","通過","통과","合格"):
              t("字段不符","Field mismatch","欄位不符","필드 불일치","項目不一致")}</td>;
          })}</tr>)}</tbody>
      </table>
      <p>{t("横线表示无答卷。先清空已有输入，再填入三栏。不会发出请求。",
        "A dash means no answer. Clear your three inputs before loading this set. Loading makes no requests.",
        "橫線代表無答案。請先清空三欄再載入，不會自動發送請求。",
        "대시는 답변 없음을 뜻합니다. 세 입력을 지우고 불러오세요. 요청은 보내지 않습니다.",
        "横線は回答なし。3 欄を消去してから読み込んでください。リクエストは送信しません。")}</p>
      <button className="analysis-action" type="button" data-stock-load="" disabled={!sheets.review||busy} onClick={()=>{
        if(sheets.review&&!busy){clear();onLoad(sheets.expected,sheets.A,sheets.B);}
      }}>{t("填入三栏","Fill all three inputs","填入三欄","세 칸 채우기","3 欄に入力")}</button>
      {loaded && report.stop!=="identity" && <StockRecovery onDiagnose={diagnose} initialObservation={observation} report={report} source={loaded.source} initialPlan={loaded.plan}/>}
      {loaded&&report.stop!=="identity"&&<StockComparison report={report} source={loaded.source}/>}
      {sheets.review && <StockRepeat current={report}/>}
      {sheets.review && <StockStability onDiagnose={diagnose} initialObservation={observation} report={report}/>}
      {experiment&&<StockDiagnosticDialog experiment={experiment} dismiss={()=>open(undefined)}/>}
    </div>}
  </div>;
}
