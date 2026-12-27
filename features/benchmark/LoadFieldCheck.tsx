import { useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { LocalFilePicker } from "@/components/layout/LocalFilePicker";
import { minimumOpportunities } from "./follow-up";
import type { LocalLoad } from "./local-load";
import type { RetryMode } from "./load-handoff";
import { loadTrial, reviewedReturns } from "./load-field";
import { auditBatch, inspectReceipts, type BatchAudit } from "./return-audit";
import styles from "./DeviceInsight.module.css";
import css from "./LocalLoadPanel.module.css";

function FollowUpCheck() {
  const t = useInterfaceText();
  const request = useRef(0);
  const [audit,setAudit] = useState<BatchAudit|null>(null);
  const [checked,setChecked] = useState<number[]>([]);
  const [distinct,setDistinct] = useState(false);
  const [status,setStatus] = useState<"idle"|"reading"|"invalid">("idle");
  const view = audit && reviewedReturns(audit,checked,distinct);
  function clear() {
    request.current++;
    setStatus("idle"); setAudit(null); setChecked([]); setDistinct(false);
  }
  async function read(files:File[]) {
    clear();
    const id = request.current;
    setStatus("reading");
    try {
      const batch = auditBatch(await inspectReceipts(files));
      if (id !== request.current) return;
      if (!batch.summary) throw Error("conflicting batch");
      setAudit(batch); setStatus("idle");
    } catch {
      if (id === request.current) setStatus("invalid");
    }
  }
  const labels = {
    self:t("主动复用","Voluntary reuse","主動重用","자발적 재사용","自発的に再利用"),
    reminded:t("提醒后复用","Prompted","提醒後重用","알림 후 재사용","通知後に再利用"),
    assisted:t("他人代跑","Assisted","他人代跑","대리 실행","代理実行"),
    none:t("未遇到换模机会","No opportunity","未遇到換模機會","기회 없음","機会なし"),
    lost:t("未回复","No reply","未回覆","미응답","未回答"),
    declined:t("未复用","Did not reuse","未重用","재사용하지 않음","再利用なし"),
  };
  return <div className={styles.group} data-load-returns="">
    <p>{t("另行询问下次换模时是否自己重新打开并沿用题单。短测和提醒后的重跑不计作主动复用。",
      "Ask whether the person reopened Studio and reused their tasks for a later model choice. Exclude drills and prompted retries from voluntary reuse.",
      "另行詢問下次換模型時是否自行重開並沿用題組。短測與提醒後的重跑不算主動重用。",
      "다음 모델 선택 시 스스로 다시 열어 문제를 재사용했는지 확인하세요. 단기 테스트와 알림 후 재실행은 제외합니다.",
      "次のモデル選択時に自分で開き直して問題を再利用したか確認します。練習や通知後の再実行は自発的な再利用に含めません。")}</p>
    <a href="/benchmarks/upgrade#experience" target="_blank" rel="noopener noreferrer" className={css.followLink}>
      {t("在新标签页记录首次比较与复访","Record a comparison or follow-up in a new tab","在新分頁記錄首次比較與回訪","새 탭에서 첫 비교 및 재방문 기록","新規タブで初回比較と再訪を記録")}
    </a>
    <div className={styles.flex}>
      <LocalFilePicker multiple label={t("核对复访记录","Review follow-up files","核對回訪記錄","재방문 기록 확인","再訪記録を確認")} onFiles={read}/>
      {(audit || status!=="idle") && <button type="button" className={css.button} data-return-clear="" onClick={clear}>
        {t("清除复访记录","Clear follow-ups","清除回訪記錄","재방문 기록 지우기","再訪記録を消去")}
      </button>}
    </div>
    {status==="reading" && <p role="status">{t("正在核对…","Checking…","正在核對…","확인 중…","確認中…")}</p>}
    {status==="invalid" && <p role="alert">{t("请选择 1–100 份无冲突的首用或复访记录，每份不超过 8 KiB。短测文件不能用于复访统计。",
      "Choose 1–100 consistent first-use or follow-up files up to 8 KiB each. Short runs are excluded.",
      "選擇 1–100 份無衝突的首次使用或回訪記錄，每份最多 8 KiB。短測檔案不計入。",
      "충돌 없는 첫 사용 또는 재방문 파일 1~100개를 선택하세요. 각 8 KiB 이하이며 단기 테스트는 제외됩니다.",
      "矛盾のない初回利用・再訪ファイルを 1～100 件選んでください。各 8 KiB まで。短時間テストは対象外です。")}</p>}
    {audit && view && <>
      <p role="status">{t("已逐人核实","People checked","已逐人核實","개별 확인","個別確認済み")} {view.verified} / {view.eligible.length}
        {" · "}{t("重复文件","Duplicate files","重複檔案","중복 파일","重複ファイル")} {audit.duplicates.length}</p>
      {view.eligible.map(row=><label key={row.index} className={css.checkLine}>
        <input type="checkbox" checked={checked.includes(row.index)} onChange={e=>{
          setDistinct(false);
          setChecked(e.target.checked ? [...checked,row.index] : checked.filter(i=>i!==row.index));
        }}/>
        #{row.index} · {labels[row.result]} · {t("已确认真实换模机会","Real choice confirmed","已確認真實換模機會","실제 선택 기회 확인","実際の選択機会を確認")}
      </label>)}
      {view.eligible.length >= minimumOpportunities && <label className={css.checkLine}>
        <input type="checkbox" data-distinct="" disabled={!view.all} checked={distinct} onChange={e=>setDistinct(e.target.checked)}/>
        {t("已确认是不同的参与者，且复用方式准确","Distinct participants and reuse categories verified","已確認是不同參與者且重用方式正確","서로 다른 참여자와 재사용 유형 확인","別々の参加者と再利用区分を確認済み")}
      </label>}
      {view.rate===null ? <p>{t("至少 5 人且整批核实后才显示比例。","Rates require at least five people and a fully verified batch.","至少 5 人且整批核實後才顯示比例。","최소 5명과 전체 기록을 확인한 후에만 비율을 표시합니다.","5 人以上で全件確認した後に割合を表示します。")}</p>
        : <p role="status" data-return-rate="">{t("本批自报主动复用","Self-reported voluntary reuse in this batch","本批自報主動重用","이 집단의 자발적 재사용 자기 보고","この集団で自発的に再利用したと回答")} · {view.voluntary} / {view.verified} · {(100*view.rate).toFixed(1)}%</p>}
    </>}
  </div>;
}

export function LoadFieldCheck({reports, previews}: {
  reports: LocalLoad[]; previews: Partial<Record<number,RetryMode>>;
}) {
  const t = useInterfaceText();
  const [phase,setPhase] = useState("");
  const [help,setHelp] = useState("");
  const [open,setOpen] = useState(false);
  const trial = loadTrial(reports,previews);
  const phases = {
    before:t("预热前","Before warm-up","預熱前","예열 전","予熱前"),
    warm:t("预热中","During warm-up","預熱中","예열 중","予熱中"),
    beforeLevel:t("首档前","Before the first level","首組前","첫 단계 전","初回の段階の前"),
    during:t("档位内","During a level","組內","단계 실행 중","段階の途中"),
    between:t("档位间","Between levels","組別之間","단계 사이","段階の間"),
  };
  const finished = trial.first >= 0 && trial.stage && phase===trial.stage && trial.selected && help;
  const marker = (index:number) => index===0 ? "A" : "B";
  return <details className={styles.row} data-field-load="" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>{t("试用记录与回访","Trial and follow-up","試用記錄與回訪","체험 및 후속 확인","試用と再訪")}</summary>
    {open && <div className={styles.group}>
      <p>{t("用一轮四题熟悉流程，再找出另一次运行停在哪里。这里只核对操作，不判断是否换模。",
        "Run four tasks and locate the stop in a separate report. This checks the workflow, not a model choice.",
        "用一輪四題熟悉流程，再找出另一次執行停在哪裡。此處僅核對操作，不判斷是否換模型。",
        "문제 네 개를 실행하고 별도 기록에서 중단 지점을 찾으세요. 모델 교체가 아닌 절차를 확인합니다.",
        "4 問を実行し、別の記録の停止箇所を探します。ここでは操作手順だけを確認します。")}</p>
      <div className={css.checkpoints}>
        <div>1 · {t("单路四题","Four tasks, concurrency 1","單路四題","동시 요청 1개, 4문제","同時実行 1、4 問")}</div>
        {trial.first < 0 ? <p>{t("在命令预览选 1 路、1 轮。运行后导入已完成的 v2/v3 报告。",
          "Preview one level at 1 and one round. Import the completed v2/v3 report.",
          "在指令預覽選 1 路、1 輪。執行後匯入已完成的 v2/v3 報告。",
          "동시 요청 1개, 1회로 실행하고 완료된 v2/v3 보고서를 가져오세요.",
          "同時実行 1、1 回で実行後、完了した v2/v3 を読み込みます。")}</p>
          : <strong data-trial-score="">{marker(trial.first)} · {t("答对","Correct","答對","정답","正解")} {trial.correct} / 4</strong>}
        <div>2 · {t("中断报告","Interrupted report","中斷報告","중단 보고서","中断した記録")}</div>
        {trial.stop < 0 ? <p>{t("用另一个位置导入中断的 v2/v3 报告。没有记录可跳过，无需人为中断。",
          "Import an interrupted v2/v3 run in the other slot. Skip if unavailable. No need to force a stop.",
          "在另一個位置匯入中斷的 v2/v3 報告。若沒有可略過，無須刻意中斷。",
          "다른 칸에 중단된 v2/v3 기록을 가져오세요. 없으면 건너뛰세요. 일부러 중단하지 마세요.",
          "もう一方に中断した v2/v3 を読み込みます。なければスキップでき、中断させる必要はありません。")}</p>
          : <strong>{marker(trial.stop)} · {t("已导入","Imported","已匯入","가져옴","読み込み済み")}</strong>}
        <div>3 · {t("定位与重跑","Locate and retry","定位與重跑","위치 확인 및 재실행","停止箇所と再実行")}</div>
        {!trial.selected ? <p>{t("打开中断报告里的重跑预览，选择整档或最小诊断。",
          "Open the retry preview in the interrupted report and choose a full level or minimal diagnostic.",
          "開啟中斷報告的重跑預覽，選擇整組或最小診斷。",
          "중단 기록의 재실행 미리 보기에서 전체 단계나 최소 진단을 선택하세요.",
          "中断記録の再実行プレビューで段階全体か最小診断を選びます。")}</p> :
          <strong data-trial-choice="">{trial.selected==="level" ? t("整档预览","Full level preview","整組預覽","전체 단계 미리 보기","段階全体を確認")
            : t("最小诊断预览","Minimal diagnostic preview","最小診斷預覽","최소 진단 미리 보기","最小診断を確認")}</strong>}
      </div>
      {trial.stage && <div className={styles.box}>
        <label>{t("停止位置","Where did it stop?","停止位置","중단 위치","停止箇所")}
          <select value={phase} data-stop-phase="" onChange={e=>{setPhase(e.target.value);setHelp("");}}>
            <option value="">—</option>
            {Object.entries(phases).map(([key,label])=><option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        {phase===trial.stage && <label>{t("完成方式","How was it done?","完成方式","진행 방식","操作方法")}
          <select value={help} data-stop-help="" onChange={e=>setHelp(e.target.value)}>
            <option value="">—</option>
            <option value="alone">{t("自行完成","Without help","自行完成","혼자 완료","自力で完了")}</option>
            <option value="helped">{t("有人协助","With help","有人協助","도움 받음","支援あり")}</option>
            <option value="internal">{t("内部演练","Internal drill","內部演練","내부 연습","内部テスト")}</option>
          </select>
        </label>}
      </div>}
      {!!phase && phase!==trial.stage && <p role="status">{t("与报告不符，请检查预热和最后一档。","Check the warm-up and the final level again.","與報告不符，請檢查預熱與最後一組。","예열과 마지막 단계를 다시 확인하세요.","予熱と最後の段階を確認してください。")}</p>}
      {!!finished && <p role="status" data-trial-ready="">{t("已核对停止位置和重跑方案。操作方式为自述，不计入复访。","Stop and retry plan checked. Assistance is self-reported. This is not counted as a return.",
        "已核對停止位置與重跑方案。操作方式為自述，不計入回訪。","중단 위치와 재실행 계획 확인 완료. 도움 여부는 자기 보고이며 재방문으로 집계하지 않습니다.",
        "停止箇所と再実行計画を確認しました。支援の有無は自己申告で、再訪には数えません。")}</p>}
      <FollowUpCheck/>
    </div>}
  </details>;
}
