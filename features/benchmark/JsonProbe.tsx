import { useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useShapeLabels } from "./ResponseTraceDetails";
import { PairCommand } from "./PairCommand";
import { ProbeWorkspace } from "./ProbeWorkspace";
import { freshProbeFile } from "./probe-timing";
import { summarizeProbe, type ProbeReport, type ProbeRow } from "./json-probe";
import { loadSums, services, type LoadOutcome, type LoadService } from "./local-load";
import pane from "./DeviceInsight.module.css";
import css from "./ResponseTrace.module.css";
import controls from "./LocalLoadPanel.module.css";

const runtimes={"lm-studio":"LM Studio",ollama:"Ollama",vllm:"vLLM*"};
type Labels={labels:Record<LoadOutcome,string>};

function Comparison({report,labels}:{report:ProbeReport}&Labels) {
  const t=useInterfaceText();
  const [filter,setFilter]=useState("all");
  const view=summarizeProbe(report);
  const shapes=useShapeLabels();
  const outcome={...labels,rejected:t("请求被拒绝","Request rejected","請求遭拒","요청 거부","要求を拒否")};
  const arm={prompt:t("仅提示","Prompt only","僅提示","프롬프트만","指示のみ"),
    schema:t("加约束","With schema","加上約束","스키마 추가","スキーマあり")};
  const changes={
    fixed:t("仅加约束后正确","Only schema passed","僅加上約束後正確","스키마만 정답","スキーマありのみ正解"),
    lost:t("仅提示时正确","Only prompt passed","僅提示時正確","프롬프트만 정답","指示のみで正解"),
    both:t("均正确","Both passed","均正確","모두 정답","両方正解"),
    neither:t("均未通过","Both missed","均未通過","모두 실패","両方不合格"),
    missing:t("未成对","Incomplete","未成對","미완료","未完了"),
  };
  const brief=(r?:ProbeRow|null)=>r?outcome[r.outcome]+" · "+r.ms+" ms":
    t("未运行","Not run","未執行","미실행","未実行");
  const rows=view.pairs.filter(row=>filter==="all"||row.change===filter);
  return <div className={controls.sheet+" "+css.comparison} data-probe-results="">
    <span className="analysis-note">{t("导入记录","Imported run","匯入紀錄","가져온 기록","読み込んだ記録")} · {report.rounds} × 4 × 2 · {t("单次上限","Per attempt","單次上限","개별 제한","1回の上限")} {report.timeoutMs} ms · {t("总预算","Budget","總預算","총 제한","全体の上限")} {report.budgetMs} ms</span>
    <div className={css.heading}>
      <strong>{runtimes[report.service]} · {t("已配对","Paired","已配對","완료한 쌍","完了したペア")} {view.paired} / {view.planned}</strong>
      <span>{t("首个约束请求","First schema request","首個約束請求","첫 스키마 요청","最初のスキーマ要求")} · {brief(view.schema.first)}</span>
    </div>
    {report.stopped && <p role="status">{outcome[report.stopped]} · {t("已停止，保留原计划分母。","Stopped. Counts use planned trials.","已停止，保留原計畫分母。","중지됨. 계획한 횟수를 유지합니다.","停止。分母は計画した件数です。")}</p>}
    <div className={css.cards} data-probe-counts="">
      {(["prompt","schema"] as const).map(k=><div key={k}>
        <span>{arm[k]} · {t("格式与数值均正确","Format and value correct","格式與數值均正確","형식과 값 일치","形式と数値が正解")}</span>
        <strong className={css.tally}>{view[k].correct} / {view.planned}</strong>
        <span>{t("已返回","Returned","已傳回","응답","応答")} {view[k].complete} · {t("仅多代码块","Fence only","僅多程式碼區塊","코드 블록만 초과","コード枠のみ余分")} {view[k].fenced}</span>
      </div>)}
    </div>
    <p className={css.note} data-probe-limit="">{view.modeConflict?
      t("服务回报的思考模式有变化。请固定模式后再测。","Reported thinking modes differ. Pin one mode and retest.","服務回報的思考模式有變化。請固定模式後再測。","응답의 사고 모드가 다릅니다. 하나로 고정한 뒤 다시 측정하세요.","応答の思考モードが異なります。モードを固定して再測定してください。"):view.comparable?
      t("同题交换顺序。结果仅描述这次表现，无法证明服务执行了约束。","Order reversed per task. The results do not prove schema enforcement.","同題交換順序。結果只描述這次表現，無法證明服務執行了約束。","문항별 순서를 바꿨습니다. 결과만으로 제약 적용을 입증할 수 없습니다.","各問の順序を入れ替えました。結果だけでは制約の適用を証明できません。"):
      t("请求不完整、未回传模型名或顺序不均衡。仅列出记录。","Incomplete, unconfirmed model name or unbalanced order. Inspect records only.","請求不完整、未傳回模型名稱或順序不均。僅列出紀錄。","요청 누락, 모델명 미확인 또는 순서 불균형으로 기록만 표시합니다.","未完了、モデル名未確認または順序に偏りがあります。記録のみ表示します。")}</p>
    <div className={pane.box}>
      <label>{t("逐题变化","By task","逐題變化","문항별 변화","設問別の変化")}
        <select value={filter} onChange={e=>setFilter(e.target.value)}>
          <option value="all">{t("全部","All","全部","전체","すべて")} · {view.planned}</option>
          {Object.entries(changes).map(([k,v])=><option key={k} value={k}>{v} · {view[k as keyof typeof changes]}</option>)}
        </select>
      </label>
      <span role="status">{t("仅约束通过 / 仅提示通过","Schema only / Prompt only","僅約束通過 / 僅提示通過","스키마만 / 프롬프트만","制約のみ / 指示のみ")} · {view.fixed} / {view.lost}</span>
    </div>
    {!rows.length && <p role="status">{t("没有匹配项","No matches","沒有相符項目","일치 항목 없음","該当なし")}</p>}
    {rows.map(r=><details className={pane.row} key={r.round+"-"+r.task} data-pair={r.change}>
      <summary>{t("轮次","Round","輪次","회차","ラウンド")} {r.round} · #{r.task}　{loadSums[r.task-1].join(" + ")} · {changes[r.change]}</summary>
      <dl className={css.properties}>{([r.arm,r.arm==="prompt"?"schema":"prompt"] as const).map((k,i)=>{
        const item=r[k];
        return <div key={k}><dt>{i+1}. {arm[k]}</dt><dd>{brief(item)}{item?.detail && " · "+shapes[item.detail.shape]+" / "+item.detail.finish}</dd></div>;
      })}</dl>
    </details>)}
  </div>;
}

export function JsonProbe({labels}:Labels) {
  const t=useInterfaceText();
  const [service,setService]=useState<LoadService>("ollama");
  const [rounds,setRounds]=useState(2);
  const [out,setOut]=useState<string|null>(null);
  return <details className={pane.row+" "+css.root} data-json-probe="">
    <summary>{t("同题对照 · JSON 输出约束","Same tasks · JSON schema comparison","同題對照 · JSON 輸出約束","동일 문항 · JSON 스키마 비교","同じ設問で JSON 制約を比較")}</summary>
    <p>{t("固定四道加法题。同一模型分别用普通提示和 JSON Schema 回答，逐题交换先后。","Four fixed sums on one model. Alternate the order of prompt-only and JSON Schema requests.","固定四道加法題。同一模型分別用普通提示與 JSON Schema 回答，逐題交換先後。","같은 모델에서 덧셈 네 문제의 일반 요청과 JSON 스키마 요청 순서를 바꿉니다.","同じモデルで加算4問を使い、指示のみと JSON Schema の順序を交替します。")}</p>
    <details className={css.instructions} data-probe-setup="">
      <summary>{t("生成本机测试命令","Prepare a local test","產生本機測試指令","로컬 테스트 명령 만들기","ローカル検証コマンドを作成")}</summary>
    <div className={pane.box}>
      <label>{t("服务协议","Protocol","服務協定","서비스 프로토콜","サービスの種類")}
        <select value={service} onChange={e=>{setService(e.target.value as LoadService);setOut(null);}}>
          {services.map(s=><option key={s} value={s}>{runtimes[s]}</option>)}
        </select>
      </label>
      <label>{t("轮次","Rounds","輪次","회차","ラウンド")}
        <select value={rounds} onChange={e=>{setRounds(Number(e.target.value));setOut(null);}}>
          {[2,4].map(n=><option key={n} value={n}>{n} · {8*n} {t("次请求","requests","次請求","요청","件")}</option>)}
        </select>
      </label>
    </div>
    <p>{t("在项目根目录替换 MODEL_ID 后执行。默认只预览，生成命令不会连接模型。","Replace MODEL_ID at the project root. Preview by default. This page never contacts the model.","在專案根目錄替換 MODEL_ID 後執行。預設只預覽，產生命令不會連線模型。","프로젝트 루트에서 MODEL_ID를 바꾸세요. 기본은 미리보기이며 페이지는 모델에 연결하지 않습니다.","プロジェクト直下で MODEL_ID を置換します。既定はプレビューで、この画面はモデルに接続しません。")}</p>
    <label className={pane.flex}><input type="checkbox" checked={!!out} onChange={e=>setOut(e.target.checked?freshProbeFile():null)}/>
      {t("显示实测命令 · 最长 3 分钟","Show run command · 3 min budget","顯示實測指令 · 最長 3 分鐘","실행 명령 표시 · 3분 제한","実測コマンドを表示 · 上限3分")}
    </label>
    <code className={controls.command}>{'node --import tsx scripts/compare-json-output.ts '+service+' "MODEL_ID" --rounds '+rounds+' --timeout-ms 45000 --budget-ms 180000'+(out?' --run --out '+out:'')}</code>
      {out && <PairCommand kind="total" service={service} rounds={rounds}/>}
    </details>
    <ProbeWorkspace labels={labels} render={data=><Comparison report={data} labels={labels}/>}/>
  </details>;
}
