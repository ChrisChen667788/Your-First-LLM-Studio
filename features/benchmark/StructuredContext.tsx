import { useInterfaceText } from "@/components/layout/LocaleProvider";
import {metaDifferences,observedValues,type MetaDifference,type StructuredMeta} from "./structured-report";
import pane from "./DeviceInsight.module.css";
import shared from "./ResponseTrace.module.css";
import css from "./ProbeStability.module.css";

function Profile({info}:{info:StructuredMeta}) {
  const t=useInterfaceText(), c=info.catalog, obs=info.observations;
  const values=observedValues(obs.map(o=>o.context));
  const yes=t("有","Yes","有","있음","あり");
  const protocol={"ollama":"Ollama","lm-studio":"LM Studio","vllm":"vLLM"};
  const count=(k:"revision"|"quantization"|"inputCut"|"submitted"|"mode"|"context")=>
    obs.length ? obs.filter(o=>o[k]!=null && (k!=="revision"&&k!=="quantization"||o[k])).length+" / "+obs.length:"—";
  const metrics=[
    [t("目录上限","Catalog maximum","目錄上限","카탈로그 한도","カタログ上限"),c?.maximum??"—"],
    [t("已加载上下文","Loaded context","已載入上下文","로드된 컨텍스트","ロード時の長さ"),c?.loaded??"—"],
    [t("实际窗口 · 有回传","Effective limit · reported","實際視窗 · 已回傳","실제 한도 · 보고","実効上限 · 報告"),(values.join(", ")||"—")+" · "+count("context")],
    [t("制品版本 · 目录 / 响应","Revision · catalog / replies","製品版本 · 目錄 / 回應","리비전 · 목록 / 응답","版 · 一覧 / 応答"),(c?.revision?yes:"—")+" · "+count("revision")],
    [t("量化 · 目录 / 响应","Quantization · catalog / replies","量化 · 目錄 / 回應","양자화 · 목록 / 응답","量子化 · 一覧 / 応答"),(c?.quantization?yes:"—")+" · "+count("quantization")],
    [t("思考模式已回传","Mode reported","思考模式已回傳","사고 모드 보고","思考モード報告"),count("mode")],
    [t("已回传输入长度","Input length reported","已回傳輸入長度","입력 길이 보고","入力長の報告"),count("submitted")],
    [t("已回传截断标记","Truncation flag reported","已回傳截斷標記","잘림 표시 보고","切り詰め有無の報告"),count("inputCut")],
  ];
  return <div className={css.arm} data-profile={info.batch?.side??"single"}>
    <strong>{protocol[info.protocol]} · {info.batch?.side??t("单次","Single","單次","단독","単発")}</strong>
    <dl className={shared.properties}>{metrics.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
  </div>;
}
export function StructuredContext({first,second}:{first:StructuredMeta|null;second?:StructuredMeta|null}) {
  const t=useInterfaceText();
  const errors:Record<MetaDifference,string>={
    format:t("报告版本不同","Different report versions","報告版本不同","보고서 버전 다름","形式が異なります"),
    protocol:t("服务协议不同","Different protocols","服務協定不同","프로토콜 다름","接続方式が異なります"),
    unlinked:t("请选择同一批的两份文件","Select files from the same batch","請選同批次的兩份檔案","같은 묶음의 파일을 선택하세요","同じ組のファイルを選択"),
    order:t("按 A、B 顺序放置文件","Put A first, B second","依 A、B 順序放置檔案","A, B 순서로 배치하세요","A、B の順に設定"),
    loaded:t("已加载上下文不同","Loaded context changed","已載入上下文不同","로드된 길이 변경","ロード時の長さが異なります"),
    maximum:t("目录上限不同","Catalog limits differ","目錄上限不同","카탈로그 한도 다름","カタログ上限が異なります"),
    effective:t("实际上下文窗口变化","Effective window changed","實際上下文視窗變化","실제 길이 변경","実効長が変わりました"),
    thinking:t("思考模式变化","Thinking mode changed","思考模式變更","사고 모드 변경","思考モードが変わりました"),
    cut:t("服务报告输入被截断","Input was truncated","服務回報輸入遭截斷","입력 잘림","入力が切り詰められました"),
  };
  const issues=second===undefined?[]:metaDifferences(first,second);
  if(!first&&!second)return null;
  const linked=!!first?.batch&&second?.batch?.id===first.batch.id&&first.batch.side==="A"&&second.batch.side==="B";
  const cut=[first,second].some(s=>s?.rejectedInput||s?.observations.some(o=>o.inputCut));
  return <div data-structured-context="" className={css.main}>
    {(issues.length>0||cut)&&<div className={css.issue} role="status" data-runtime-conflict="">
      {(issues.length?issues:["cut" as const]).map(k=><div key={k} data-meta-reason={k}>{errors[k]}</div>)}
    </div>}
    <details className={pane.row}>
      <summary>{t("运行条件","Run conditions","執行條件","실행 조건","実行条件")} · v2
        {linked?" · "+t("同批次","Same batch","同批次","같은 묶음","同じ組"):""}</summary>
      <div className={css.arms}>{first&&<Profile info={first}/>}{second&&<Profile info={second}/>}</div>
      <p>{t("横线表示未知。目录上限不能代替实际窗口。关联编号只能配对，不能证明权重相同。",
        "A dash means unknown. The catalog limit may differ from the active window. A batch ID cannot verify weights.",
        "橫線表示未知。目錄上限無法代替實際視窗。關聯編號只供配對，無法證明權重相同。",
        "대시는 미확인입니다. 목록 한도와 실제 창은 다를 수 있습니다. 묶음 번호로 가중치는 확인할 수 없습니다.",
        "横線は不明です。カタログ上限と実効長は別です。共通番号では重みを確認できません。")}</p>
    </details>
  </div>;
}
