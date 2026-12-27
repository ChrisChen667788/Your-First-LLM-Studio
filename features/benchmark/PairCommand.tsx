import { useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { type LoadService } from "./local-load";
import { freshProbeFile } from "./probe-timing";
import css from "./ResponseTrace.module.css";
import controls from "./LocalLoadPanel.module.css";

type Props={service:LoadService;rounds:number;kind:"total"|"receipt"};
export function pairPlan({service,rounds,kind}:Props,file:string) {
  if(!/^total-pairs-[0-9a-f]{24}\.json$/.test(file))throw Error("Invalid output");
  const receipt=kind==="receipt";
  const base=file.slice(0,-5).replace("total-pairs-",receipt?"extraction-":"total-pairs-");
  const script=receipt?"extraction-probe":"compare-json-output";
  const seconds=receipt?300:180;
  return {first:base+"-a.json",second:base+"-b.json",minutes:seconds/30,requests:rounds*16,
    command:'node --import tsx scripts/'+script+'.ts '+service+' "MODEL_ID" --rounds '+rounds+' --timeout-ms '+
      (receipt?60000:45000)+' --budget-ms '+seconds*1000+' --format v2 --run --out '+base+'-a.json --pair-out '+base+'-b.json'};
}
export function PairCommand(props:Props) {
  const t=useInterfaceText();
  const [file,setFile]=useState<string|null>(null);
  const plan=file?pairPlan(props,file):null;
  const cost=props.kind==="total"?6:10;
  return <details className={css.instructions} data-pair-command="" onToggle={e=>{if(!e.currentTarget.open)setFile(null);}}>
    <summary>{t("连续复测两次","Run twice in sequence","連續複測兩次","연속 두 번 측정","2回続けて測定")}</summary>
    <p>{t("同一配置顺序执行。第一份中断就停止。","Same settings, one run at a time. If A stops, B will not start.","同一設定依序執行。第一份中斷即停止。","같은 설정으로 순서대로 실행합니다. A가 중단되면 B를 시작하지 않습니다.","同じ設定で順次実行。A が中断したら B は始めません。")}</p>
    <p>{t("请求上限","Max requests","請求上限","최대 요청","リクエスト上限")} {props.rounds*16} · {t("两份总预算","Combined budget","兩份總預算","전체 예산","合計予算")} {cost} min</p>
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
