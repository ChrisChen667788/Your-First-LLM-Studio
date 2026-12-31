"use client";

import {useRef,useState} from "react";
import {useInterfaceText} from "@/components/layout/LocaleProvider";
import {sides,stockTasks} from "./inventory";
import type {StockOriginal} from "./stock-comparison";
import type {StockIdentity} from "./stock-identity";
import {matchesObservationIdentity,readStockObservations,type StockObservationsFile} from "./stock-observations";
import css from "./InventorySetup.module.css";

type Run=StockOriginal&{identity:StockIdentity};
type Status="reading"|"invalid"|StockObservationsFile;
type Key="current"|"other";
function diff(x:number|null,y:number|null,unknown:string){
  return x===null||y===null?unknown:(y>x?"+":"")+String(y-x);
}

// The caller has already checked both report bindings and rejected duplicate,
// unfinished and conflicting runs. Keep these files out of the score state.
export function StockObservationDelta({current,other,sameDevice}:{
  current:Run;other:Run;sameDevice:boolean;
}){
  const t=useInterfaceText();
  const [files,save]=useState<Partial<Record<Key,Status>>>({});
  const [slot,choose]=useState(1);
  const tickets=useRef({current:0,other:0});
  const first=useRef<HTMLInputElement>(null);
  const a=files.current,b=files.other;
  const names={
    current:t("当前轮","Current","目前輪次","현재 실행","現在"),
    other:t("另一轮","Other","另一輪","다른 실행","もう一方"),
  };
  const unknown=t("未知","Unknown","未知","알 수 없음","不明");
  const condition=(data:StockObservationsFile)=>data.condition==="after-warmup"?
    t("预热后","After warm-up","預熱後","예열 후","ウォームアップ後"):
    t("预热未注明","Warm-up unspecified","未註明預熱","예열 미기재","ウォームアップ記載なし");
  const repeated=sameDevice && current.report.mode===other.report.mode && sides.every(side=>{
    const x=current.identity[side],y=other.identity[side];
    return "templateHash" in x&&"templateHash" in y&&!!x.templateHash&&x.templateHash===y.templateHash;
  });
  async function load(key:Key,file:File){
    const id=++tickets.current[key];
    const {report,source,identity}=key==="current"?current:other;
    save(prev=>({...prev,[key]:"reading"}));
    try{
      const data=await readStockObservations(file,report,source);
      if(!matchesObservationIdentity(data,identity))throw Error("Different settings");
      if(tickets.current[key]===id)save(prev=>({...prev,[key]:data}));
    }catch{
      if(tickets.current[key]===id)save(prev=>({...prev,[key]:"invalid"}));
    }
  }
  return <details className={css.cross} data-observation-compare="">
    <summary>{t("对照两轮请求与缓存","Compare requests and cache across runs","對照兩輪請求與快取","두 실행의 요청과 캐시 비교","2 回のリクエストとキャッシュを照合")}</summary>
    <p>{t("依次打开两轮各自的观测文件。","Open each run’s observations file.","分別開啟兩輪的觀測檔。",
      "각 실행의 관측 파일을 여세요.","各回の観測ファイルを開きます。")} <bdi dir="ltr">*-observations.json</bdi></p>
    <div className={css.attachments}>{(["current","other"] as const).map(key=><div key={key}>
      <label className={css.file+" analysis-action"}>{names[key]} · {(key==="current"?current:other).report.order}
        <input type="file" accept=".json" className="sr-only" ref={key==="current"?first:undefined}
          data-delta-file={key} onChange={e=>{
            const file=e.target.files?.[0];e.target.value="";
            if(file)void load(key,file);
          }}/>
      </label>
      <p role="status" data-delta-state={typeof files[key]==="object"?"ready":files[key]}>
        {files[key]==="invalid"?t("请核对文件、报告和加载配置。","Check the file, report and load settings.","請核對檔案、報告與載入設定。","파일과 보고서, 로드 설정을 확인하세요.","ファイルとレポート、ロード設定を確認してください。"):
          files[key]==="reading"?t("核对中…","Checking…","核對中…","확인 중…","確認中…"):
          files[key]?condition(files[key]):null}
      </p>
    </div>)}</div>
    <button type="button" className="analysis-action" data-delta-clear="" disabled={!a&&!b} onClick={()=>{
      tickets.current.current++;tickets.current.other++;save({});choose(1);first.current?.focus();
    }}>{t("清除两轮观测","Clear both observations","清除兩輪觀測","두 기록 지우기","両方の記録をクリア")}</button>
    {typeof a==="object"&&typeof b==="object"&&<>
      <p data-prompt-repeat={String(repeated)}>{repeated?
        t("同机重复发送相同题面和模板，可能复用缓存。","The same prompts and template on this device may reuse cache.",
          "同機重送相同題面與範本，可能重用快取。","같은 기기에서 동일한 문항과 템플릿을 반복하면 캐시를 재사용할 수 있습니다.","同じ端末で同じ問題とテンプレートを繰り返すと、キャッシュを再利用する場合があります。"):
        t("未确认同机重复输入。","Repeated input on the same device is unconfirmed.","未確認同機重複輸入。","동일 기기의 반복 입력이 확인되지 않았습니다.","同じ端末での入力の繰り返しは未確認です。")}</p>
      <label>{t("核对题号","Task","核對題號","문항","問題番号")}
        <select className={css.deltaSlot} data-delta-slot="" value={slot} onChange={e=>choose(Number(e.target.value))}>
          {stockTasks.map((_,i)=><option key={i} value={i+1}>{i+1}</option>)}
        </select>
      </label>
      <table className={css.grid+" "+css.delta} data-delta-results="">
        <caption>{t("差值为另一轮减当前轮","Difference = other minus current","差值為另一輪減目前輪次","차이 = 다른 실행 − 현재 실행","差はもう一方から現在の値を引いたもの")}</caption>
        <thead><tr>
          <th scope="col">{t("指标","Metric","指標","항목","項目")}</th>
          <th scope="col">{names.current} · {current.report.order}</th>
          <th scope="col">{names.other} · {other.report.order}</th>
          <th scope="col">{t("差值","Change","差值","차이","差")}</th>
        </tr></thead>
        <tbody>{sides.flatMap(side=>{
          const x=a[side].rows[slot-1],y=b[side].rows[slot-1];
          const labels={requestMs:t("请求 (ms)","Request (ms)","請求 (ms)","요청 (ms)","要求 (ms)"),
            cachedTokens:t("缓存词元","Cached tokens","快取詞元","캐시 토큰","キャッシュトークン")};
          const invalid=t("无效","Invalid","無效","유효하지 않음","無効");
          return (["requestMs","cachedTokens"] as const).map(k=><tr key={side+k} data-delta={side+"-"+k}>
            <th scope="row">{side} · {labels[k]}</th>
            {[x,y].map((v,i)=><td key={i}>{k==="cachedTokens"&&v.cacheInvalid?invalid:v[k]??unknown}</td>)}
            <td>{diff(x[k],y[k],unknown)}</td>
          </tr>);
        })}</tbody>
      </table>
      <p>{t("仅对照服务报告的缓存词元和请求往返时间。顺序、预热或服务状态都可能影响差值，无法据此确定加速原因。",
        "Only reported cache counts and request round trips are compared. Order, warm-up and server state can all affect the difference. It cannot establish the cause.",
        "僅對照服務回報的快取詞元與請求往返時間。順序、預熱或服務狀態都可能影響差值，無法據此確認原因。",
        "보고된 캐시 토큰과 요청 왕복 시간만 비교합니다. 순서, 예열 및 서비스 상태가 영향을 줄 수 있어 원인을 단정할 수 없습니다.",
        "報告されたキャッシュトークン数と往復時間のみを比較します。順序・ウォームアップ・サーバー状態が影響し得るため、原因は特定できません。")}</p>
    </>}
  </details>;
}
