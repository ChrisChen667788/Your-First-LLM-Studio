import { useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import pane from "./DeviceInsight.module.css";
import {pairCost,pairPlan,type PairOptions} from "./pair-plan";
import { freshProbeFile } from "./probe-timing";
import css from "./ResponseTrace.module.css";
import controls from "./LocalLoadPanel.module.css";

export function PairCommand(props:PairOptions) {
  const t=useInterfaceText();
  const [file,setFile]=useState<string|null>(null);
  const [extended,setExtended]=useState(false);
  const [progress,setProgress]=useState(false);
  const plan=file?pairPlan(props,file,extended,progress):null;
  const cost=pairCost(props,extended);
  return <details className={css.instructions} data-pair-command="" onToggle={e=>{if(!e.currentTarget.open){setFile(null);setExtended(false);setProgress(false);}}}>
    <summary>{t("连续复测两次","Run twice in sequence","連續複測兩次","연속 두 번 측정","2回続けて測定")}</summary>
    <p>{t("同一配置顺序执行。第一份中断就停止。","Same settings, one run at a time. If A stops, B will not start.","同一設定依序執行。第一份中斷即停止。","같은 설정으로 순서대로 실행합니다. A가 중단되면 B를 시작하지 않습니다.","同じ設定で順次実行。A が中断したら B は始めません。")}</p>
    <div className={pane.box}>
      <label>{t("单次等待上限","Request timeout","單次等候上限","요청 제한 시간","1件の待機上限")}
        <select data-wait-choice="" value={extended?"extended":"normal"} onChange={e=>{
          setExtended(e.target.value==="extended");setFile(null);
        }}>
          <option value="normal">{t("常规","Standard","一般","기본","通常")} · {pairCost(props).attempt} s</option>
          <option value="extended">{t("首次加载较慢","Slow first load","首次載入較慢","첫 로드 지연","初回ロードが遅い")} · 120 s</option>
        </select>
      </label>
      <label className={pane.flex}>
        <input type="checkbox" data-pair-progress="" checked={progress} onChange={e=>setProgress(e.target.checked)}/>
        {t("终端显示等待进度","Show terminal progress","終端顯示等候進度","터미널에 진행 표시","端末に進捗を表示")}
      </label>
    </div>
    <p role="status" data-pair-cost="">{t("请求上限","Max requests","請求上限","최대 요청","リクエスト上限")} {cost.requests} · {t("两份总预算","Combined budget","兩份總預算","전체 예산","合計予算")} {cost.minutes} min · {t("平均可用","Per request on average","平均可用","요청당 평균","1件平均")} {cost.perRequest} ms</p>
    {progress&&<p>{t("每 5 秒报告当前阶段和余量。等待回答包含加载和排队，无法单独计时。",
    "Stage and time left every 5 seconds. Waiting includes any loading and queue time.",
    "每 5 秒顯示階段與餘額。等候回答包含載入及排隊，無法分開計時。",
    "5초마다 단계와 남은 시간을 표시합니다. 로드와 대기는 따로 측정하지 않습니다.",
    "5秒ごとに段階と残り時間を表示します。待機にはロードやキュー時間も含まれます。")}</p>}
    <button type="button" data-pair-prepare="" className="analysis-action" onClick={()=>setFile(freshProbeFile())}>
      {file?t("换一组文件名","Use fresh filenames","更換檔名","새 파일 이름","別のファイル名を使う"):
        t("生成双份命令","Prepare paired command","產生配對指令","페어 명령 생성","ペアコマンドを作成")}
    </button>
    {plan && <div role="status">
      <code data-pair-text="" dir="ltr" className={controls.command}>{plan.command}</code>
      <p>{t("按文件名末尾的 a、b 导入。报告含关联编号，仅用于核对本次顺序。","Import by the a and b suffixes. The shared ID checks this pair and its order only.","依檔名結尾 a、b 匯入。共用編號僅供核對本次順序。","파일명 끝의 a, b 순으로 불러오세요. 공유 번호는 순서 확인에만 씁니다.","末尾の a、b 順に読み込みます。共通番号はこの組と順序の確認専用です。")}</p>
    </div>}
  </details>;
}
