"use client";

import { useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { ProbeReport } from "./json-probe";
import { freshProbeFile, initialBudget, prepareProbe, type BudgetKey } from "./probe-timing";
import ui from "./DeviceInsight.module.css";
import load from "./LocalLoadPanel.module.css";
import css from "./probe-timing.module.css";

type Props={report:ProbeReport;second?:ProbeReport};

export function ProbeBudget({report,second}:Props) {
  const t=useInterfaceText();
  const [open,expand]=useState(false);
  return <details className={css.section} data-probe-budget="" onToggle={e=>expand(e.currentTarget.open)}>
    <summary>{t("复测需要多久？","Plan a retest","複測需要多久？","재시험 시간 계획","再測定にかかる時間")}</summary>
    {open && <Retest report={report} second={second}/>}
  </details>;
}

function Retest({report,second}:Props) {
  const t=useInterfaceText();
  const defaults=()=>({report,second,fields:initialBudget(report),file:null as string|null});
  const [session,update]=useState(defaults);
  // A new report must not inherit the previous command's --run switch.
  if(session.report!==report || session.second!==second) {
    update(defaults());
    return null;
  }
  const {file,fields}=session;
  const edit=(key:BudgetKey,value:string)=>update({...session,fields:{...fields,[key]:value},file:null});
  const setup=prepareProbe(report,fields,file);
  const labels={
    rounds:t("轮数","Rounds","輪數","회차 수","回数"),
    timeoutMs:t("单次上限","Per attempt","單次上限","요청별 제한","1 回の上限")+" (ms)",
    budgetMs:t("总预算","Time budget","總預算","총 시간 제한","全体の上限")+" (ms)",
    port:t("本机端口","Local port","本機連接埠","로컬 포트","ローカルポート"),
  };
  const defaultPort={ollama:"11434","lm-studio":"1234",vllm:"8000"}[report.service];
  const requests=t("次请求","requests","次請求","요청","件");
  return <div className={css.flow}>
    <p>{t("沿用所选报告的服务协议、轮数和时限。报告不含实际端口、模型名、量化或上下文，请在本机核对。端口留空将使用默认值。",
      "Protocol, rounds and limits come from this report. Verify the port, model, quantization and context locally. They are absent from the file. Blank port uses the default.",
      "沿用所選報告的服務協定、輪數和時限。報告不含實際連接埠、模型名稱、量化或上下文，請在本機核對。留空使用預設連接埠。",
      "이 기록의 프로토콜, 회차 수, 시간 제한을 사용합니다. 기록에 없는 포트, 모델, 양자화, 컨텍스트는 직접 확인하세요. 포트를 비우면 기본값을 씁니다.",
      "この記録のプロトコル・回数・制限時間を使用します。記録にないポート・モデル・量子化・コンテキストは端末で確認してください。空欄なら既定ポートを使用します。")}
      {" · "}{report.service} / {defaultPort}</p>
    <div className={ui.box}>
      <label>{labels.rounds}
        <select data-budget-field="rounds" value={fields.rounds} onChange={e=>edit("rounds",e.target.value)}>
          {[1,2,3,4].map(n=><option key={n}>{n}</option>)}
        </select>
      </label>
      {(["timeoutMs","budgetMs","port"] as const).map(key=><label key={key}>{labels[key]}
        <input inputMode="numeric" data-budget-field={key} autoComplete="off" value={fields[key]}
          placeholder={key==="port"?defaultPort:undefined} aria-invalid={setup.invalid.includes(key)}
          onChange={e=>edit(key,e.target.value)}/>
      </label>)}
    </div>
    <div className={ui.flex}>
      <button type="button" className="analysis-action" data-budget-reset="" onClick={()=>update(defaults())}>
        {t("恢复原预算","Restore original limits","還原原始預算","기존 제한 복원","元の設定に戻す")}
      </button>
      {setup.changed && <span data-budget-changed="">{t("已改计划，需两次重测才能同条件对照。",
        "Plan changed. Collect two new runs for a matched comparison.",
        "計畫已變更，須重新測兩次才能同條件對照。",
        "계획을 변경했습니다. 같은 조건의 새 기록 두 건이 필요합니다.",
        "計画が変わりました。同じ条件で比較するには 2 回再測定してください。")}</span>}
    </div>
    {setup.selected && setup.command ? <>
      {setup.selected.rounds%2===1 && <p>{t("奇数轮不能均衡交换先后，建议选 2 轮或 4 轮。",
        "Odd rounds leave the order unbalanced. Choose 2 or 4.",
        "奇數輪無法平衡次序，建議選 2 輪或 4 輪。",
        "홀수 회차로는 순서를 균등하게 바꿀 수 없습니다. 2회 또는 4회를 선택하세요.",
        "奇数回では順序が偏ります。2 回または 4 回を推奨します。")}</p>}
      <div className={css.grid}>
        {setup.compare.map(option=><div key={option.rounds} className={css.card} data-budget-rounds={option.rounds}>
          <strong>{labels.rounds} {option.rounds} · {option.requests} {requests}</strong>
          <span>{t("总输出上限","Max. output","總輸出上限","총 출력 상한","総出力上限")} · {option.tokenCap} tokens</span>
          <span>{t("逐条跑满单次上限","Sum of attempt limits","各次上限加總","요청별 제한 합계","各回の上限の合計")} · {option.serialMs} ms</span>
          <span>{t("均分总预算","Budget per request","均分總預算","요청당 균등 배분","均等配分した時間")} · {option.averageBudgetMs} ms</span>
        </div>)}
      </div>
      <p className="analysis-note">{t("这是请求次数、输出和等待的上限。目录探测也占总预算，无法预测实际时长或电费。",
        "These are request, output and time limits. Discovery also uses the budget. Actual duration and energy cost are unknown.",
        "這些為請求數、輸出和等待上限。目錄查詢也占用總預算，無法預估實際時間或電費。",
        "요청 수, 출력량, 시간의 상한입니다. 목록 조회도 시간을 소비하므로 실제 소요 시간과 전기료는 알 수 없습니다.",
        "要求数・出力・時間の上限です。一覧取得にも時間を使うため、実際の時間や電気代は予測できません。")}</p>
      <p role="status" data-budget-summary="">
        {setup.selected.tasks} {t("对","pairs","對","쌍","組")} · {setup.selected.requests} {requests} · {fields.budgetMs} ms
        {setup.selected.tighter && " · "+t("总预算可能先耗尽","Run budget may expire first","總預算可能先用完","총 제한에 먼저 도달할 수 있음","全体の時間上限に先に達する可能性があります")}
      </p>
      <label className={ui.flex}>
        <input data-budget-run="" type="checkbox" checked={file!==null}
          onChange={e=>update({...session,file:e.target.checked?freshProbeFile():null})}/>
        {t("显示实测命令","Show run command","顯示實測指令","실행 명령 표시","実測コマンドを表示")}
      </label>
      <code data-budget-command="" className={load.command}>{setup.command}</code>
      {file && <div className={ui.flex}><button type="button" data-budget-new="" className="analysis-action"
        onClick={()=>update({...session,file:freshProbeFile()})}>
        {t("换一个文件名","New filename","換個檔名","새 파일 이름","ファイル名を変更")}
      </button>
        <span>{t("已有同名文件时停止写入。","An existing file will not be overwritten.","已有同名檔案時停止寫入。","기존 파일은 덮어쓰지 않습니다.","同名ファイルは上書きしません。")}</span>
      </div>}
      <p>{t('在项目目录替换 MODEL_ID，再手动执行。默认仅预览。此页面不连接模型、不上传文件。',
        'Replace MODEL_ID in the project directory and run manually. Preview by default. This page never contacts a model or uploads files.',
        '在專案目錄替換 MODEL_ID 後手動執行。預設僅預覽。本頁不連線模型、不上傳檔案。',
        '프로젝트 폴더에서 MODEL_ID를 바꾸고 직접 실행하세요. 기본값은 미리보기이며 이 페이지는 모델에 연결하거나 파일을 업로드하지 않습니다.',
        'プロジェクト内で MODEL_ID を置換して手動実行してください。既定はプレビューです。この画面はモデル接続やアップロードを行いません。')}</p>
    </> : <p role="alert">{t("请填整数。单次 100–300000 ms，总预算 1000–1800000 ms，端口 1024–65535 或留空。",
      "Enter integers. Attempt 100–300000 ms, total 1000–1800000 ms, port 1024–65535 or blank.",
      "請填整數。單次 100–300000 ms，總預算 1000–1800000 ms，連接埠 1024–65535 或留空。",
      "정수만 입력하세요. 개별 100–300000 ms, 전체 1000–1800000 ms, 포트 1024–65535 또는 빈칸.",
      "整数で入力。各回 100–300000 ms、全体 1000–1800000 ms、ポート 1024–65535 または空欄。")}</p>}
  </div>;
}
