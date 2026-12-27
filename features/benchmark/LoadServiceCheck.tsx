"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { localLoadSchema, services, type LoadService, type LocalLoad } from "./local-load";
import {
  maxEnvironmentBytes, parseLoadEnvironment, parseServiceProbe, describeReadings, type ServiceProbe, type LoadReading,
} from "./load-environment";
import pane from "./DeviceInsight.module.css";
import css from "./LocalLoadPanel.module.css";

const ports = {"lm-studio":1234,ollama:11434,vllm:8000};
const labels = {"lm-studio":"LM Studio",ollama:"Ollama",vllm:"vLLM*"};
const command = "node --import tsx scripts/measure-local-load.ts ";

// No file names, untrusted error messages, raw responses or local model IDs in the UI.
export function ImportReading<T>({label,parse,children,maxBytes=maxEnvironmentBytes}:{label:string;maxBytes?:number;parse:(text:string)=>Promise<T>;children:(data:T)=>ReactNode}) {
  const t=useInterfaceText();
  const [data,setData]=useState<T>();
  const [state,setState]=useState<"idle"|"reading"|"error">("idle");
  const input=useRef<HTMLInputElement>(null);
  const seq=useRef(0);
  useEffect(()=>()=>{seq.current++;},[]);
  function reset() {
    seq.current++;
    setData(undefined);
    setState("idle");
    input.current?.focus();
  }
  async function read(file:File) {
    const ticket=++seq.current;
    setData(undefined);
    setState("reading");
    try {
      if (file.size>maxBytes) throw Error();
      const parsed=await parse(new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer()));
      if (ticket!==seq.current) return;
      setData(parsed);
      setState("idle");
    } catch {
      if (ticket!==seq.current) return;
      setState("error");
      input.current?.focus();
    }
  }
  return <>
    <div className={pane.flex}>
      <label className="analysis-action">{label}
        <input className="sr-only" ref={input} type="file" accept=".json,application/json" onChange={e=>{
          const file=e.target.files?.[0]; e.target.value=""; if(file) void read(file);
        }}/>
      </label>
      {data!==undefined || state!=="idle" ? <button type="button" className="analysis-action" onClick={reset}>
        {t("清空并重选","Clear and retry","清空並重選","지우고 다시 선택","消去して再選択")}
      </button> : null}
      <span className="analysis-note">JSON · ≤ {maxBytes/1024} KiB</span>
    </div>
    {state==="reading" && <p role="status">{t("正在核对…","Checking…","正在核對…","확인 중…","照合中…")}</p>}
    {state==="error" && <p role="alert">{t(
      "文件不匹配或无效。请核对当前选择，使用未编辑的原文件重试。",
      "Invalid or mismatched file. Check your selection and retry with the original file.",
      "檔案無效或不符。請確認目前選擇，再使用未編輯的原檔。",
      "파일이 잘못되었거나 일치하지 않습니다. 선택을 확인하고 원본으로 다시 시도하세요.",
      "ファイルが無効か一致しません。選択内容を確認し、元のファイルで再試行してください。")}</p>}
    {data!==undefined && children(data)}
  </>;
}

function ProbeResult({data}:{data:ServiceProbe}) {
  const t=useInterfaceText();
  const messages={
    setup:t("请在已安装依赖的项目根目录使用 Node 22.13–22.x。","Use Node 22.13–22.x at the project root with dependencies installed.","請在已安裝相依套件的專案根目錄使用 Node 22.13–22.x。","의존성을 설치한 프로젝트 루트에서 Node 22.13–22.x를 사용하세요.","依存関係を導入したプロジェクト直下で Node 22.13–22.x を使ってください。"),
    refused:t("端口拒绝连接。请启动服务或检查端口。","Connection refused. Start the service or check the port.","連線遭拒。請啟動服務或檢查連接埠。","연결이 거부되었습니다. 서비스를 시작하거나 포트를 확인하세요.","接続が拒否されました。サービスの起動とポートを確認してください。"),
    protocol:t("无法读取目录。核对协议、认证和服务响应。","Catalog unavailable. Check protocol, authentication and service response.","無法讀取目錄。請核對協定、驗證及服務回應。","목록을 읽을 수 없습니다. 프로토콜, 인증 및 응답을 확인하세요.","一覧を取得できません。プロトコル、認証、応答を確認してください。"),
    missing:t("服务已响应，未找到可用的模型 ID。","Service responded. No eligible match for the model ID.","服務已回應，找不到可用的模型 ID。","서비스가 응답했지만 사용할 모델 ID가 없습니다.","サービスは応答しました。利用可能なモデル ID が見つかりません。"),
    absent:t("目录有此模型，当前未加载。按需加载后再检查。","Listed but not loaded. Load it if needed and check again.","目錄有此模型，目前未載入。視需要載入後再檢查。","목록에는 있지만 로드되지 않았습니다. 필요하면 로드 후 다시 확인하세요.","一覧にありますが未ロードです。必要に応じてロードし再確認してください。"),
    loaded:t("已观测到模型驻留。尚未验证生成。","Model loaded. Generation untested.","已觀測到模型駐留。尚未驗證生成。","모델이 로드되었습니다. 생성은 확인하지 않았습니다.","ロード済み。生成は未確認です。"),
    unknown:t("目录有此模型，加载状态未知。","Listed. Load state unknown.","目錄有此模型，載入狀態未知。","목록에 있으나 로드 여부는 알 수 없습니다.","一覧にあります。ロード状態は不明です。"),
  };
  return <p role="status" data-probe-state={data.state}>
    {messages[data.state]} · {labels[data.service]} {data.version ?? "—"}
  </p>;
}

export function LoadServiceCheck() {
  const t=useInterfaceText();
  const [service,choose]=useState<LoadService>("ollama");
  const [port,edit]=useState(String(ports.ollama));
  const valid=/^[1-9]\d{3,4}$/.test(port) && +port>=1024 && +port<=65535;
  const text={
    ollama:t("通过模型目录和驻留列表核对本机服务。","Check the local catalog and resident models.","透過模型目錄和駐留清單核對本機服務。","로컬 목록과 메모리에 있는 모델을 확인합니다.","ローカルの一覧とロード中のモデルを確認します。"),
    "lm-studio":t("需启用本机服务和原生模型目录。","Enable the local server and native catalog.","須啟用本機服務和原生模型目錄。","로컬 서버와 기본 모델 목록을 활성화하세요.","ローカルサーバーとネイティブの一覧を有効にしてください。"),
    vllm:t("仅核对兼容目录，无法证明引擎身份或驻留状态。","Compatible catalog only. Engine and residency unverified.","僅核對相容目錄，無法確認引擎身分或駐留狀態。","호환 목록만 확인합니다. 엔진과 로드 여부는 확인되지 않습니다.","互換一覧のみ。エンジンとロード状態は未確認です。"),
  };
  return <details className={pane.row} data-service-check="">
    <summary>{t("检查本机服务 · 不发起推理","Check local service · no inference","檢查本機服務 · 不啟動推論","로컬 서비스 확인 · 추론 없음","ローカルサービス確認 · 推論なし")}</summary>
    <div className={pane.box}>
      <label>{t("服务协议","Protocol","服務協定","서비스 프로토콜","サービスの種類")}
        <select value={service} onChange={e=>{
          const name=e.target.value as LoadService; choose(name); edit(String(ports[name]));
        }}>{services.map(s=><option key={s} value={s}>{labels[s]}</option>)}</select>
      </label>
      <label>{t("本机端口","Local port","本機連接埠","로컬 포트","ローカルポート")}
        <input inputMode="numeric" maxLength={5} value={port} aria-invalid={!valid} onChange={e=>edit(e.target.value)}/>
      </label>
    </div>
    <p>{text[service]}</p>
    <p>{t("在项目根目录检查 Node 与依赖。两项均为 true 后，替换模型 ID，在终端执行第二条命令。","Check Node and dependencies in the project root. If both checks are true, replace MODEL_ID and run the second command in a terminal.","在專案根目錄檢查 Node 與相依套件。兩項均為 true 後，替換模型 ID 並執行第二條指令。","프로젝트 루트에서 Node와 의존성을 확인하세요. 둘 다 true이면 MODEL_ID를 바꿔 두 번째 명령을 실행하세요.","プロジェクト直下で Node と依存関係を確認し、両方 true なら MODEL_ID を置き換えて 2 番目を実行してください。")}</p>
    <code className={css.command}>{`node -e "const n=process.versions.node.split('.').map(Number);console.log('Node 22.13+',n[0]===22&&n[1]>=13,'Project',['scripts/measure-local-load.ts','package.json','node_modules/tsx/package.json'].every(require('node:fs').existsSync))"`}</code>
    {valid ? <>
      <code className={css.command} data-probe-command="">{command+service+" MODEL_ID "+port+" --probe-only"}</code>
      <p>{t("将输出保存为新 JSON，再导入检查。仅读取本机 127.0.0.1。","Save output as a new JSON file and import it. Only 127.0.0.1 is queried.","輸出另存新 JSON 後匯入。僅讀取本機 127.0.0.1。","출력을 새 JSON 파일로 저장해 가져오세요. 127.0.0.1만 조회합니다.","出力を新しい JSON ファイルに保存して読み込みます。接続先は 127.0.0.1 のみです。")}</p>
      <ImportReading key={service+port} label={t("读取探测结果","Read probe result","讀取探測結果","확인 결과 읽기","確認結果を読む")}
        parse={async raw=>parseServiceProbe(raw,service,+port)}>{data=><ProbeResult data={data}/>}</ImportReading>
    </> : <p role="alert">{t("端口范围","Port range","連接埠範圍","포트 범위","ポート範囲")} 1024–65535</p>}
  </details>;
}

function Observations({samples}:{samples:(LoadReading|null)[]}) {
  const t=useInterfaceText();
  const result=describeReadings(samples);
  const name={
    version:t("服务版本","Service version","服務版本","서비스 버전","サービスのバージョン"),
    loadedContext:t("实际加载窗口","Loaded context","實際載入視窗","로드된 컨텍스트","ロード時の長さ"),
    catalogLimit:t("初始目录上限","Initial catalog limit","初始目錄上限","초기 목록 한도","最初の一覧の上限"),
    others:t("其他驻留模型数","Other resident models","其他駐留模型數","다른 상주 모델 수","他のロード済みモデル数"),
    resident:t("目标模型","Target residency","目標模型","대상 모델","対象モデル"),
  };
  const state={
    consistent:t("读数一致","Consistent","讀值一致","일치","一致"),
    changed:t("发生变化","Changed","發生變化","변경됨","変化あり"),
    partial:t("观测不足","Limited readings","觀測不足","관측 부족","観測不足"),
    unknown:t("未观测到","Unobserved","未觀測到","관측되지 않음","未観測"),
    absent:t("未加载","Not loaded","未載入","로드 안 됨","未ロード"),
    loaded:t("已加载","Loaded","已載入","로드됨","ロード済み"),
  };
  return <>
    <p role="status">{t("原报告摘要匹配。先列预热后读数，再按档位列出结束读数。缺测用横线表示。","Report digest matches. Readings start after warm-up and follow each load level. Dashes mark missing data.","原報告摘要相符。先列預熱後讀值，再依序列出各檔結束讀值。橫線表示缺測。","원본 해시가 일치합니다. 예열 후와 각 단계 종료 시점의 값입니다. 누락은 대시로 표시합니다.","元のレポートとハッシュが一致しました。予熱後、各段階の終了時の順です。欠測は横線で示します。")}</p>
    <dl className={css.sheet}>
      {(["version","resident","loadedContext","catalogLimit","others"] as const).map(key=>{
        const values=samples.map(s=>!s ? "—" : key==="resident" ? s.resident==="unknown" ? "—" : state[s.resident] : s[key] ?? "—");
        return <div key={key} className={css.clock} data-reading={key} data-trend={result[key]}>
          <dt>{name[key]}{key==="catalogLimit" ? "" : " · " + state[result[key]]}</dt>
          <dd>{key==="catalogLimit" ? values.find(v=>v!=="—") ?? "—" : values.join(" → ")}</dd>
        </div>;
      })}
    </dl>
    {result.exceeds && <p role="alert">{t("加载读数超过目录上限，请检查服务配置。","Loaded context exceeds the catalog limit. Verify the service configuration.","載入讀值超出目錄上限，請檢查服務設定。","로드 값이 목록 한도를 초과합니다. 서비스 설정을 확인하세요.","ロード値が上限を超えています。設定を確認してください。")}</p>}
  </>;
}

export function LoadEnvironment({report,source}:{report:LocalLoad;source:string}) {
  const t=useInterfaceText();
  if (report.schema!==localLoadSchema) return null;
  return <details className={pane.row} data-load-environment="">
    <summary>{t("核对测试环境","Check test environment","核對測試環境","테스트 환경 확인","テスト環境の確認")}</summary>
    <p>{t("仅限同次测试的原始文件。重新保存、换行或添加 BOM 都会改变摘要。报告匹配不能证明服务身份。","Use originals from the same run. Line endings, BOM or edits change the digest. Matching files do not verify service identity.","僅限同次測試原檔。換行、BOM 或編輯都會改變摘要。檔案相符無法證明服務身分。","같은 실행의 원본을 사용하세요. 줄 바꿈, BOM, 수정은 해시를 바꿉니다. 일치해도 서비스 신원을 입증할 수 없습니다.","同じ実行の元ファイルを使用してください。改行、BOM、編集でハッシュが変わります。一致してもサービスの身元は確認できません。")}</p>
    <p>{t("下次短测可追加以下参数，指定新文件。","Add this option with a new filename on your next run.","下次短測可加入此參數並指定新檔案。","다음 테스트에서 새 파일명으로 이 옵션을 추가하세요.","次回はこのオプションで新規ファイルを指定できます。")}</p>
    <code className={css.command}>--environment NEW_ENV.json</code>
    <ImportReading key={source} label={t("读取环境文件","Read environment file","讀取環境檔","환경 파일 읽기","環境ファイルを読む")}
      parse={raw=>parseLoadEnvironment(raw,report,source)}>{samples=><Observations samples={samples}/>}</ImportReading>
  </details>;
}
