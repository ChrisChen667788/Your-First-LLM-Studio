"use client";

import {useEffect,useRef,useState} from "react";
import {useInterfaceText} from "@/components/layout/LocaleProvider";
import {sides,type StockReport} from "./inventory";
import type {StockRetry} from "./inventory-retry";
import {useStockFailureLabels} from "./useStockFailureLabels";
import {canDiagnose,type DiagnoseAction} from "./stock-diagnostic";
import {StockDiagnoseButton} from "./StockErrorHistory";
import {StockReplyDetail} from "./StockReplyDetail";
import {contextGap,readStockObservations,type StockObservationsFile} from "./stock-observations";
import pane from "./DecisionReturn.module.css";
import css from "./InventorySetup.module.css";

type Props={report:StockReport|StockRetry;source:string;value?:StockObservationsFile;onRead:(file?:StockObservationsFile)=>void;onDiagnose?:DiagnoseAction};
type Lane=StockObservationsFile["A"];

function difference({loadedContext,expectedContext}:Lane,unknown:string){
  if(loadedContext===null||expectedContext===null)return unknown;
  const delta=loadedContext-expectedContext;
  return delta>0?"+"+delta:String(delta);
}

function ObservedRun({data,report,onDiagnose}:{data:StockObservationsFile}&Pick<Props,"report"|"onDiagnose">){
  const statuses=useStockFailureLabels();
  const t=useInterfaceText();
  const unknown=t("未知","Unknown","未知","알 수 없음","不明");
  const invalid=t("无效","Invalid","無效","유효하지 않음","無効");
  const rows=[...data.A.rows,...data.B.rows];
  const slots=[...new Set(rows.map(r=>r.slot))].sort((a,b)=>a-b);
  const [slot,setSlot]=useState(()=>rows.find(r=>r.inputTruncated)?.slot??
    slots.find(n=>rows.some(r=>r.slot===n&&r.reply&&r.reply.format!=="json"))??slots[0]);
  const cutLabel=t("输入截断","Input truncated","輸入截斷","입력 잘림","入力の切り捨て");
  const labels=[
    t("人工期望","User target","手動期望值","사용자 목표","手動の目標値"),
    t("声明上限","Declared limit","宣告上限","명시된 한도","公称上限"),
    t("已加载","Loaded","已載入","로드된 값","ロード済み"),
    t("已加载 − 期望","Loaded − target","已載入 − 期望","로드된 값 − 목표","ロード済み − 目標"),
    t("目录预检 (ms)","Catalog check (ms)","目錄預檢 (ms)","목록 사전 확인 (ms)","一覧の事前確認 (ms)"),
  ];
  const values=(lane:Lane)=>[
    lane.expectedContext??t("未填","Unset","未填","미설정","未設定"),
    lane.maxContext??unknown,lane.loadedContext??unknown,difference(lane,unknown),lane.preflightMs,
  ];
  const a=values(data.A),b=values(data.B);
  const truncated=rows.filter(r=>r.inputTruncated===true).length;
  return <>
    <table className={css.grid+" "+css.identity}>
      <caption>{t("上下文窗口（词元）与预检","Context window (tokens) and preflight","上下文視窗（詞元）與預檢","컨텍스트 창(토큰) 및 사전 확인","コンテキスト長（トークン）と事前確認")}</caption>
      <thead><tr><th scope="col">{t("指标","Metric","指標","항목","項目")}</th><th scope="col">A</th><th scope="col">B</th></tr></thead>
      <tbody>{labels.map((label,i)=><tr key={i}>
        <th scope="row">{label}</th><td data-observation-delta={i===3?"A":undefined}>{a[i]}</td>
        <td data-observation-delta={i===3?"B":undefined}>{b[i]}</td>
      </tr>)}</tbody>
    </table>
    {sides.map(side=>{
      const {exceedsDeclared:high,shortfall}=contextGap(data[side]);
      const short=shortfall!==null&&shortfall>0;
      if(!high&&!short)return null;
      return <p key={side} className={pane.highlight}><strong>{side}</strong> · {high&&<span data-observation-limit={side}>
        {t("期望值超出声明上限。","Target exceeds the declared limit.","期望值超出宣告上限。","목표가 명시된 한도를 초과합니다.","目標が公称上限を超えています。")}
      </span>} {short&&<span data-observation-short={side}>
        {t("加载窗口小于期望值，请核对实例设置。","Loaded window below target. Check instance settings.","載入視窗小於期望值，請核對執行個體設定。","로드된 창이 목표보다 작습니다. 인스턴스 설정을 확인하세요.","ロード済みの長さが目標未満です。インスタンス設定を確認してください。")}
      </span>}</p>;
    })}
    <p>{t("加载值来自最近一次核验。更改配置后，用 --check-context 重新读取。","Loaded values reflect the last check. Rerun --check-context after changing settings.",
      "載入值來自最近一次核對。變更設定後，請用 --check-context 重新讀取。","로드된 값은 마지막 확인 시점의 값입니다. 설정 변경 후 --check-context 로 다시 확인하세요.","ロード値は前回の確認時点のものです。設定変更後は --check-context で再確認してください。")}</p>
    {slots.length===0?<p>{t("没有逐题记录。","No task records.","沒有逐題紀錄。","문항별 기록이 없습니다.","問題ごとの記録がありません。")}</p>:<>
      {truncated>0&&<strong data-observation-truncated-count="">{t("服务报告输入截断","Inputs reported as truncated","服務回報輸入截斷","입력 잘림 보고 건수","入力切り捨ての報告数")} · {truncated}</strong>}
      <label>{t("查看题号","Inspect task","查看題號","문항 선택","問題を選択")}
        <select data-observation-slot="" value={slot} onChange={e=>setSlot(Number(e.target.value))}>
          {slots.map(n=>{
            const affected=sides.filter(side=>data[side].rows.some(r=>r.slot===n&&r.inputTruncated===true));
            return <option key={n} value={n}>#{n}{affected.length?" · "+affected.join("/")+" · "+cutLabel:""}</option>;
          })}
        </select>
      </label>
      <div className={pane.matrix}>{sides.map(side=>{
        const row=data[side].rows.find(r=>r.slot===slot);
        const status=report[side].rows.find(r=>r.slot===slot)?.status;
        if(!row)return <p key={side}>{side} · {t("无记录","No record","無紀錄","기록 없음","記録なし")}</p>;
        const {inputTruncated:cut,cacheInvalid,cachedTokens}=row;
        return <div key={side} role="group" aria-label={side+" · #"+slot} className={pane.card} data-observation-row={side+"-"+slot}>
          <div className={pane.bar}>
            <strong>{side} · #{slot}</strong>
            <StockDiagnoseButton from="observation" observation={data} onDiagnose={onDiagnose} report={report} side={side} slot={slot}/>
          </div>
          {status&&status!=="complete"&&<div data-observed-status={status}>{statuses[status]}</div>}
          {status==="complete"&&canDiagnose(report,side,slot)&&<div data-observed-status="fields">
            {t("字段不符","Field mismatch","欄位不符","필드 불일치","項目不一致")}
          </div>}
          {status==="format"&&!row.reply&&<p>{t("旧记录缺少格式详情。复测时可加 --explain。","Format details unavailable. Add --explain when rerunning.",
            "舊紀錄缺少格式詳情。複測時可加 --explain。","형식 정보가 없습니다. 재검사 시 --explain 을 추가하세요.","形式の詳細がありません。再試行時に --explain を追加してください。")}</p>}
          {row.reply&&<StockReplyDetail reply={row.reply}/>}
          <dl className={pane.list}>
            <div><dt>{cutLabel}</dt>
              <dd data-observation-truncation={cut===null?"unknown":String(cut)}>{cut===null?unknown:cut?t("是","Yes","是","예","あり"):t("否","No","否","아니요","なし")}</dd></div>
            <div><dt>{t("输入词元","Input tokens","輸入詞元","입력 토큰","入力トークン")}</dt><dd>{row.promptTokens??unknown}</dd></div>
            <div><dt>{t("缓存词元","Cached tokens","快取詞元","캐시된 토큰","キャッシュ済みトークン")}</dt>
              <dd data-observation-cache={cacheInvalid?"invalid":cachedTokens===null?"unknown":"reported"}>{cacheInvalid?invalid:cachedTokens??unknown}</dd></div>
            <div><dt>{t("请求前核对","Pre-request check","請求前核對","요청 전 확인","リクエスト前の確認")}</dt><dd>{row.beforeMs} ms</dd></div>
            <div><dt>{t("请求至读完响应","Request through body read","請求至讀完回應","요청부터 응답 수신 완료까지","リクエストから応答の読取完了まで")}</dt><dd data-observation-ms="">{row.requestMs} ms</dd></div>
            <div><dt>{t("响应后核对","Post-response check","回應後核對","응답 후 확인","応答後の確認")}</dt><dd>{row.afterMs} ms</dd></div>
          </dl>
        </div>;
      })}</div>
      <p>{t("非流式请求的排队时间和首字延迟未知。请勿与原报告耗时相加。","Queue and first-token times are unknown for these non-streaming requests. Do not add these times to the original report.",
        "非串流請求的排隊時間與首字延遲未知。請勿與原報告耗時相加。","비스트리밍 요청의 대기 시간과 첫 토큰 지연 시간은 알 수 없습니다. 원본 보고서 시간에 더하지 마세요.","非ストリーミングのため待ち時間と最初のトークンまでの時間は不明です。元のレポートの時間には加算しないでください。")}</p>
      <p>{t("仅显示服务明确报告的截断和缓存。未知不代表未截断或零命中。","Only explicit truncation and cache reports count. Unknown does not rule out truncation or cache hits.",
        "僅顯示服務明確回報的截斷和快取。未知不代表未截斷或零命中。","잘림과 캐시는 서비스가 보고한 값만 표시합니다. 알 수 없는 경우에도 잘림이나 캐시 적중이 있을 수 있습니다.","切り捨てとキャッシュは明示された報告のみ表示します。不明でも切り捨てやキャッシュ利用の可能性があります。")}</p>
    </>}
  </>;
}

function ObservationReader({report,source,onRead,value,onDiagnose}:Props){
  const t=useInterfaceText();
  const [state,show]=useState<"idle"|"invalid"|"reading"|{id:number;data:StockObservationsFile}>(()=>value?.source===source?{id:0,data:value}:"idle");
  const ticket=useRef(0);
  const picker=useRef<HTMLInputElement>(null);
  useEffect(()=>()=>{ticket.current++;},[]);
  async function read(file:File){
    const id=++ticket.current;
    onRead();show("reading");
    try{
      const data=await readStockObservations(file,report,source);
      if(id===ticket.current){show({id,data});onRead(data);}
    }catch{if(id===ticket.current)show("invalid");}
  }
  function clear(){
    ticket.current++;
    onRead();show("idle");
    picker.current?.focus();
  }
  return <details className={css.cross+" "+pane.panel} data-stock-observations={"slots" in report?"retry":"initial"}>
    <summary>{t("响应详情、上下文、用时与缓存","Response, context, timing and cache","回應詳情、上下文、耗時與快取","응답, 컨텍스트, 소요 시간 및 캐시","応答・コンテキスト・所要時間・キャッシュ")}</summary>
    <div className={pane.flow+" "+css.load}>
      {!source?<p>{t("无法核对报告指纹。","Report fingerprint unavailable.","無法核對報告指紋。","보고서 지문을 확인할 수 없습니다.","レポートの識別情報を確認できません。")}</p>:<>
        <div className={pane.bar}>
          <label className={css.file+" analysis-action"}>
            {t("打开观测记录","Open observations","開啟觀測紀錄","관측 기록 열기","観測記録を開く")}
            <input type="file" accept=".json" data-observation-file="" ref={picker} className="sr-only" onChange={e=>{
              const file=e.target.files?.[0];e.target.value="";if(file)void read(file);
            }}/>
          </label>
          <button type="button" className="analysis-action" data-observation-clear="" disabled={state==="idle"} onClick={clear}>
            {t("清除观测记录","Clear observations","清除觀測紀錄","관측 기록 지우기","観測記録をクリア")}</button>
        </div>
        <div role="status" aria-atomic="true">
          {state==="idle"&&<p data-observation-idle="">{t("无附件时仅显示原报告的粗略计时。请打开同次运行用 --identity-v2 --observe 生成的 *-observations.json。",
            "Without an attachment only the original coarse timing is available. Open *-observations.json from the same run with --identity-v2 --observe.",
            "無附件時僅顯示原報告的粗略計時。請開啟同次執行用 --identity-v2 --observe 產生的 *-observations.json。",
            "첨부 파일이 없으면 원본의 대략적인 시간만 표시됩니다. 같은 실행에서 --identity-v2 --observe 로 만든 *-observations.json 을 여세요.",
            "添付がない場合は元の概算時間のみ表示します。同じ実行で --identity-v2 --observe を指定して作成した *-observations.json を開いてください。")}</p>}
          {state==="reading"&&t("正在核对…","Checking…","正在核對…","확인 중…","確認中…")}
          {state==="invalid"&&<p data-observation-invalid="">{t("无法核对。请选择与报告匹配且不超过 16 KiB 的观测记录。","Could not verify. Choose the matching observations file up to 16 KiB.",
            "無法核對。請選取與報告相符且不超過 16 KiB 的觀測紀錄。","확인할 수 없습니다. 보고서와 일치하는 16 KiB 이하의 관측 기록을 선택하세요.","確認できません。同じ実行の 16 KiB 以下の観測記録を選んでください。")}</p>}
          {typeof state==="object"&&<strong data-observation-condition={state.data.condition}>{state.data.condition==="after-warmup"
            ?t("预热后复测，单独计时","After warm-up · separate timings","預熱後複測，單獨計時","예열 후 재측정 · 별도 집계","ウォームアップ後の再測定・個別集計")
            :t("预热情况未注明","Warm-up unspecified","預熱情況未註明","예열 여부 미기재","ウォームアップの記載なし")}</strong>}
        </div>
        {typeof state==="object"&&<ObservedRun key={state.id} data={state.data} report={report} onDiagnose={onDiagnose}/>}
      </>}
    </div>
  </details>;
}

export function StockObservations(props:Props){
  return <ObservationReader key={props.source} {...props}/>;
}
