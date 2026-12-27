"use client";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { LocalFilePicker } from "@/components/layout/LocalFilePicker";
import type { UpgradeDetail } from "./upgrade-session";
import { confirmReturn, markerKey, readMarker, rememberComparison, type ReturnMarker } from "./return-evidence";
import { FollowUpNotes } from "./FollowUpNotes";
import { useEffect, useState, useRef } from "react";
import {
  insight,
  issues,
  receiptSchema,
  trialSchema,
  steps,
  summarizeObservations,
  type FirstUseReceipt,
} from "./first-use";

import { correctTime, markStep, resumeClock, timerLimit, timingProblem, undoStep } from "./first-timing";
import { inspectReceipts } from "./return-audit";
import { ReportCheck } from "./ReportCheck";

const key = "studio.first-use.v1";
type Trial = FirstUseReceipt & { started: number };
const style = "rounded-lg border border-white/20 bg-slate-900 px-3 py-2 disabled:opacity-50";
export function FirstUseNotes({ detail }: { detail?: UpgradeDetail | null }) {
  const ui = useInterfaceText();
  const stepNames = [
    ui(steps[0], "Received", "取得安裝包", "패키지 수령", "パッケージ入手"),
    ui(steps[1], "Opened", "啟動", "앱 실행", "起動"),
    ui(steps[2], "Tasks imported", "匯入任務", "문제 가져오기", "課題の読み込み"),
    ui(steps[3], "First comparison", "首次比較", "첫 비교", "初回比較"),
    ui(steps[4], "Answer found", "找到原答", "원본 답변 확인", "元の回答を確認"),
  ];
  const problems = [
    ui(issues[0], "None", "無", "없음", "なし"),
    ui(issues[1], "Missing dependency", "缺少相依套件", "필수 구성 요소 누락", "依存関係の不足"),
    ui(issues[2], "Folder or port", "目錄或連接埠", "폴더 또는 포트", "フォルダーまたはポート"),
    ui(issues[3], "Task import", "不知如何匯入", "가져오기 방법을 모름", "読み込み方法が不明"),
    ui(issues[4], "Model connection", "無法連線至模型", "모델 연결 실패", "モデルに接続できない"),
    ui(issues[5], "Unclear recommendation", "不理解結論", "결론 이해 어려움", "結論がわからない"),
    ui(issues[6], "Original answer not found", "找不到原答", "원본 답변을 찾지 못함", "元の回答が見つからない"),
    ui(issues[7], "Other", "其他", "기타", "その他"),
  ];
  const outcomes = [
    ui(insight[0], "Unsure", "尚未判斷", "판단 전", "未判断"),
    ui(insight[1], "Can point to an answer", "能指出一條原答", "원본 답변을 제시할 수 있음", "元の回答を示せる"),
    ui(insight[2], "Can explain a gap", "能說明缺口", "부족한 근거를 설명할 수 있음", "不足している根拠を説明できる"),
  ];
  const [marker, setMarker] = useState<ReturnMarker | null>(null);
  const [unreadable, setUnreadable] = useState(false);
  const [binding, setBinding] = useState(false);
  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        if (detail?.evaluation) await confirmReturn(localStorage, detail);
        if (active) {
          setMarker(readMarker(localStorage));
          setUnreadable(false);
        }
      } catch {
        if (active) {
          setMarker(null);
          setUnreadable(true);
        }
      }
    }
    void refresh();
    const sync = (event: StorageEvent) => {
      if (!event.key || event.key === markerKey) void refresh();
    };
    window.addEventListener("storage", sync);
    return () => {
      active = false;
      window.removeEventListener("storage", sync);
    };
  }, [detail]);
  const [row, set] = useState<Trial | null>(null);
  const [readError, setReadError] = useState(false);
  const recorded = row?.attempt === "first" && marker?.first.participant === row.participant;
  const [message, show] = useState("");
  const [clockError, setClockError] = useState(false);
  const invalidTime = row ? timingProblem(row) : -1;
  const summaryTicket = useRef(0);
  const [results, display] = useState("");
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(key);
      if (raw) {
        const current = trialSchema.parse(JSON.parse(raw));
        if (current.seconds[0] !== 0) throw Error();
        set(current);
      }
    } catch {
      setReadError(true);
    }
  }, []);
  function save(next: Trial | null) {
    set(next);
    setClockError(false);
    setReadError(false);
    show("");
    try {
      if (next) sessionStorage.setItem(key, JSON.stringify(next));
      else sessionStorage.removeItem(key);
    } catch {
      show(ui("浏览器无法保存，请先导出记录。", "Browser storage unavailable. Export a copy.", "瀏覽器無法儲存，請先匯出記錄。", "브라우저에 저장할 수 없습니다. 기록을 내보내세요.", "ブラウザに保存できません。記録を先に出力してください。"));
    }
  }
  function start(previous?: Trial) {
    save({
      schema: key,
      started: Date.now(),
      participant: previous?.participant ?? crypto.randomUUID(),
      kind: previous?.kind ?? "internal",
      attempt: previous ? "retest" : "first",
      seconds: [0],
      blockedAt: null,
      problem: "无",
      helped: false,
      outcome: insight[0],
    });
  }
  async function remember(trial: Trial) {
    if (!detail || binding) return;
    setBinding(true);
    try {
      const { started: _started, ...receipt } = trial;
      setMarker(await rememberComparison(localStorage, receipt, detail));
      show("");
    } catch (error) {
      show(
        ui(
          error instanceof Error && error.name === "Error" ? error.message : "无法保存，请改用手动复访。",
          "Could not link the first record. Check browser storage and use a completed comparison with verified, grouped personal tasks.",
          "無法關聯首次記錄。請檢查瀏覽器儲存空間，使用已完成比較且已驗證分組的個人任務。",
          "첫 기록을 연결하지 못했습니다. 브라우저 저장 공간과 검증된 개인 문제가 있는 완료된 비교를 확인하세요.",
          "初回記録を関連付けられません。ブラウザの保存領域と、出典グループを確認済みの個人課題を含む完了済み比較を確認してください。",
        ),
      );
    } finally {
      setBinding(false);
    }
  }
  function clear() {
    try {
      localStorage.removeItem(markerKey);
      setMarker(null);
      setUnreadable(false);
      if (recorded) save(null);
      summaryTicket.current++;
      display("");
    } catch {
      setUnreadable(true);
    }
  }
  function download(trial: Trial) {
    const { started: _started, ...receipt } = trial;
    const checked = receiptSchema.safeParse(receipt);
    if (!checked.success) {
      show(
        ui("请检查受阻步骤与原因，按顺序记录用时。指出原答前需完成最后一步。", "Check the blocked step, reason and elapsed times. Record the last step before confirming an answer.", "請檢查受阻步驟與原因，按順序記錄用時。指出原答前需完成最後一步。", "문제가 발생한 단계와 원인을 확인하고 시간을 순서대로 기록하세요. 원본 답변을 지정하려면 마지막 단계를 완료하세요.", "つまずいた手順と理由を確認し、所要時間を順番に記録してください。元の回答を指定するには最後の手順を完了してください。"),
      );
      return;
    }
    try {
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(checked.data, null, 2)], { type: "application/json" }),
      );
      try {
        const link = document.createElement("a");
        link.href = url;
        link.download = "first-use-" + trial.attempt + ".json";
        link.click();
        return true;
      } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
    } catch {
      show(ui("下载未启动。记录已保留，请检查下载权限。", "Download failed. Check permissions. The trial is still here.", "下載未啟動，記錄已保留。請檢查下載權限。", "다운로드 권한을 확인하세요. 기록은 유지됩니다.", "ダウンロード権限を確認してください。記録は残っています。"));
      return false;
    }
  }
  return (
    <>
      <details data-first-trial="" className="rounded-xl border border-white/10 p-3 text-sm">
        <summary className="cursor-pointer text-slate-300">
          {ui("自愿记录首次体验", "Record first use (optional)", "自願記錄首次體驗", "첫 사용 기록(선택)", "初回利用を記録（任意）")}
        </summary>
        <div className="mt-3 space-y-3">
          <p>
            {ui("从收到安装包开始计时，可补填累计秒数。请在关闭标签页前导出记录。正式参与者请选择「外部参与者」，内部演练单列。记录不含姓名、设备、模型或题目。", "Start at download or enter elapsed seconds. Export before closing the tab. Choose External participant for an independent trial. Names, hardware, models and prompts are excluded.", "從收到安裝包開始計時，可補填累計秒數。請在關閉分頁前匯出記錄。正式參與者請選擇「外部參與者」，內部演練單列。記錄不含姓名、裝置、模型或題目。", "설치 패키지를 받은 시점부터 시간을 재고 경과 초를 입력할 수 있습니다. 탭을 닫기 전에 내보내세요. 실제 참여자는 외부 참여자를 선택하세요. 내부 연습은 별도 집계합니다. 이름, 기기, 모델, 문제는 기록하지 않습니다.", "インストール用ファイルを受け取った時点からの経過秒数を記録します。後から入力もできます。タブを閉じる前に出力してください。正式な参加者は「外部参加者」を選択します。内部練習は別集計です。氏名、機器、モデル、課題は記録しません。")}
          </p>
          {!row ? (
            <button className={style} onClick={() => start()}>
              {ui("开始记录", "Start recording", "開始記錄", "기록 시작", "記録開始")}
            </button>
          ) : (
            <>
              <fieldset disabled={recorded || binding} className="min-w-0 space-y-3 disabled:opacity-75">
                <div className="flex flex-wrap items-center gap-3">
                  <label>
                    {ui("类型", "Type", "類型", "유형", "種類")}{" "}
                    <select
                      className={style}
                      value={row.kind}
                      disabled={row.attempt === "retest" || marker?.first.participant === row.participant}
                      onChange={(e) => save({ ...row, kind: e.target.value as Trial["kind"] })}
                    >
                      <option value="internal">{ui("内部演练", "Internal rehearsal", "內部演練", "내부 연습", "内部練習")}</option>
                      <option value="participant">{ui("外部参与者", "External participant", "外部參與者", "외부 참여자", "外部参加者")}</option>
                    </select>
                  </label>
                  <span>
                    {row.attempt === "first"
                      ? ui("初测", "First trial", "初測", "첫 평가", "初回")
                      : ui("同一参与者复测", "Retest for the same person", "同一參與者復測", "동일 참여자 재평가", "同一参加者の再評価")}
                  </span>
                  {stepNames.map((step, i) =>
                    i < row.seconds.length ? (
                      <label key={step}>
                        {step}{" "}
                        <input
                          type="number"
                          aria-label={step + ui("累计秒数", " elapsed seconds", "累計秒數", "누적 초", "経過秒数")}
                          className={style + " w-24"}
                          min="0"
                          step="1"
                          max={timerLimit}
                          aria-invalid={invalidTime === i}
                          value={row.seconds[i]}
                          disabled={i === 0}
                          onChange={(e) => {
                            const next = correctTime(row, i, e.target.valueAsNumber);
                            if (next) save(next);
                            else show(ui("请填 0 到 604800 的整数秒。", "Use whole seconds from 0 to 604800.", "請填 0 至 604800 的整數秒。", "0~604800 사이의 정수 초를 입력하세요.", "0〜604800 の整数秒を入力してください。"));
                          }}
                        />{" "}
                        {ui("秒", "s", "秒", "초", "秒")}
                      </label>
                    ) : i === row.seconds.length ? (
                      <button
                        key={step}
                        className={style}
                        data-mark-step={i}
                        disabled={invalidTime >= 0 || clockError}
                        onClick={() => {
                          const next = markStep(row, Date.now());
                          if (next) save(next);
                          else setClockError(true);
                        }}
                      >
                        {ui("记录", "Record ", "記錄", "기록", "記録")}
                        {step}
                      </button>
                    ) : null,
                  )}
                </div>
                <div data-trial-progress className="flex flex-wrap items-center gap-2 text-xs leading-5">
                  <span>{row.seconds.length} / {steps.length} · {stepNames[row.seconds.length - 1]}</span>
                  {invalidTime < 0 && row.seconds.length > 1 && <span>
                    {ui("本步耗时", "Last step", "本步耗時", "이번 단계 소요 시간", "今回の所要時間")} {row.seconds.at(-1)! - row.seconds.at(-2)!} s
                  </span>}
                  {row.seconds.length > 1 && <button type="button" className="analysis-action"
                    onClick={() => save(undoStep(row))}>
                    {ui("撤销上一步", "Undo last step", "復原上一步", "마지막 단계 취소", "直前の手順を取り消す")}
                  </button>}
                  {invalidTime >= 0 && <p role="alert">{stepNames[invalidTime]} · {ui("累计用时不能早于前一步。", "Elapsed time cannot go backwards.", "累計時間不能早於前一步。", "누적 시간은 이전 단계보다 짧을 수 없습니다.", "累計時間は前の手順以上にしてください。")}</p>}
                  {clockError && <div role="alert">
                    {ui("时钟回退或累计超过七天。可从最后记录续计，间隔不计入。", "Clock changed or seven days elapsed. Resume from the last mark, excluding the gap.", "時鐘回退或累計超過七天。可從最後記錄續計，不計間隔。", "시계가 바뀌었거나 7일이 지났습니다. 공백을 제외하고 마지막 기록부터 계속할 수 있습니다.", "時計の変更または7日超過です。空白時間を除き、最後の記録から再開できます。")}
                    <button type="button" className="analysis-action" onClick={() => save(resumeClock(row, Date.now()))}>
                      {ui("从上一步续计", "Resume timer", "從上一步續計", "타이머 재개", "計時を再開")}
                    </button>
                  </div>}
                </div>
                <div className="flex flex-wrap gap-3">
                  <label>
                    {ui("受阻步骤", "Blocked step", "受阻步驟", "막힌 단계", "つまずいた手順")}{" "}
                    <select
                      className={style}
                      value={row.blockedAt ?? ""}
                      onChange={(e) =>
                        save({
                          ...row,
                          blockedAt: e.target.value === "" ? null : Number(e.target.value),
                          problem: e.target.value === "" ? "无" : row.problem,
                        })
                      }
                    >
                      <option value="">{ui("无", "None", "無", "없음", "なし")}</option>
                      {stepNames.map((s, i) => (
                        <option key={s} value={i} disabled={i > row.seconds.length}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {ui("原因", "Reason", "原因", "이유", "理由")}{" "}
                    <select
                      className={style}
                      disabled={row.blockedAt === null}
                      value={row.problem}
                      onChange={(e) => save({ ...row, problem: e.target.value as Trial["problem"] })}
                    >
                      {issues.map((s, index) => (
                        <option key={s} value={s}>
                          {problems[index]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {ui("理解程度", "Understanding", "理解程度", "이해도", "理解度")}{" "}
                    <select
                      className={style}
                      value={row.outcome}
                      onChange={(e) => save({ ...row, outcome: e.target.value as Trial["outcome"] })}
                    >
                      {insight.map((s, index) => (
                        <option key={s} value={s} disabled={index === 1 ? row.seconds.length < 5 : index === 2 && row.seconds.length < 4}>
                          {outcomes[index]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={row.helped}
                      onChange={(e) => save({ ...row, helped: e.target.checked })}
                    />{" "}
                    {ui("曾请求帮助", "Asked for help", "曾請求幫助", "도움을 요청함", "助けを求めた")}
                  </label>
                </div>
              </fieldset>
              {recorded && (
                <p className="text-xs text-slate-400">
                  {ui("首次记录已固定。现在可以导出，复测时会沿用同一编号。清除本机复用记录也会清除此页的首次记录。", "First-use record saved. Retests use the same ID. Clearing follow-up also clears this first-use entry.", "首次記錄已固定。現在可以匯出，復測時會沿用同一編號。清除本機復用記錄也會清除此頁的首次記錄。", "첫 기록이 확정되었습니다. 지금 내보낼 수 있으며 재평가 시 같은 ID가 사용됩니다. 로컬 재사용 기록을 지우면 이 페이지의 첫 기록도 지워집니다.", "初回記録を確定しました。今すぐ出力できます。再評価では同じ ID を使います。ローカル再利用記録を消すと、この初回記録も消去されます。")}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <button className={style} disabled={binding || invalidTime >= 0} onClick={() => download(row)}>
                  {ui("导出本轮记录", "Export this trial", "匯出本輪記錄", "이번 기록 내보내기", "今回の記録を出力")}
                </button>
                <button
                  className={style}
                  disabled={binding || invalidTime >= 0}
                  onClick={() => {
                    if (download(row)) start(row);
                  }}
                >
                  {ui("导出并开始复测", "Export and start retest", "匯出並開始復測", "내보내고 재평가 시작", "出力して再評価を開始")}
                </button>
                <button className={style} disabled={binding} onClick={() => save(null)}>
                  {ui("清除本页记录", "Clear this trial", "清除本頁記錄", "이 페이지 기록 지우기", "このページの記録を消去")}
                </button>
              </div>
            </>
          )}
          {!marker && !unreadable && row?.attempt === "first" && (
            <div className="space-y-2 border-t border-white/10 pt-3">
              <p>
                {ui("可选。先核对首次记录，保存后这些信息会固定。匿名记录和报告摘要只留在此浏览器，不含题目或回答。", "Optional. Check the first-use entry before saving. This browser stores only an anonymous record and report summary, without tasks or answers.", "可選。先核對首次記錄，儲存後這些資訊會固定。匿名記錄和報告摘要只留在此瀏覽器，不含題目或回答。", "선택 사항입니다. 첫 기록을 저장하면 변경할 수 없습니다. 익명 기록과 보고서 요약은 브라우저에만 남으며 문제와 답변은 포함되지 않습니다.", "任意です。初回記録は保存すると変更できません。匿名記録と概要はこのブラウザだけに保存し、課題や回答は含みません。")}
              </p>
              {row.seconds.length >= 4 && <ReportCheck detail={detail} />}
              {detail?.evaluation && row.seconds.length >= 4 ? (
                <button type="button" disabled={binding || invalidTime >= 0} className={style} onClick={() => void remember(row)}>
                  {ui("在本机保留复用记录", "Save first comparison in this browser", "在本機保留復用記錄", "이 기기에 재사용 기록 보관", "このデバイスに再利用記録を保持")}
                </button>
              ) : (
                <p className="text-xs text-slate-400">
                  {ui("在已完成的报告中记录到「首次比较」后即可保留。", "Record the first comparison in a completed report to link it.", "在已完成的報告中記錄到「首次比較」後即可保留。", "완료된 보고서에서 첫 비교까지 기록한 후 보관할 수 있습니다.", "完了したレポートで「初回比較」まで記録すると保持できます。")}
                </p>
              )}
            </div>
          )}
          <LocalFilePicker
            label={ui("本地汇总匿名记录", "Summarize anonymous trials", "本地匯總匿名記錄", "익명 기록 로컬 집계", "匿名記録をローカルで集計")}
            multiple
            onFiles={async (files) => {
              const ticket = ++summaryTicket.current;
              display("");
              try {
                const rows = await inspectReceipts(files);
                if (summaryTicket.current !== ticket) return;
                const r = summarizeObservations(rows.map(({record}) => {
                  if (!record || "schema" in record) throw Error("expected first-use receipts");
                  return record.first;
                }));
                const counts = [
                  [ui("非作者初测", "First trials", "非作者初測", "외부 첫 평가", "外部初回評価"), r.participants],
                  [ui("完成", "Completed", "完成", "완료", "完了"), r.completed],
                  [ui("能解释", "Explained", "能解釋", "설명 가능", "説明可"), r.explained],
                  [ui("曾求助", "Asked for help", "曾求助", "도움 요청", "支援を依頼"), r.helped],
                  [ui("复测", "Retests", "復測", "재평가", "再評価"), r.retests],
                ].map(([label, count]) => label + " " + count);
                const next = r.fixes.length
                  ? ui("优先修复 ", "Fix first ", "優先修正 ", "우선 수정 ", "優先修正 ") +
                    r.fixes.map(x => stepNames[steps.indexOf(x.name)] + " (" + x.count + ")").join(", ")
                  : r.participants < 3
                    ? ui("先收集 3 位独立参与者。", "Collect three independent first trials.", "先收集 3 位獨立參與者。", "독립 참여자 3명의 첫 평가를 수집하세요.", "独立した3人の初回記録を集めてください。")
                    : ui("未出现两人同一步受阻。", "No shared blocker.", "沒有兩人在同一步受阻。", "같은 단계에서 막힌 두 명이 없습니다.", "同じ手順でつまずいた人は2人未満です。");
                display([...counts, next].join(" · "));
              } catch {
                if (summaryTicket.current !== ticket) return;
                display(
                  ui("记录格式不符、文件过大或同一参与者的初测记录冲突。请只选择有效的最终记录。", "Invalid, oversized or conflicting records. Select one final version per person.", "記錄格式不符、檔案過大或同一參與者的初測記錄衝突。請只選擇有效的最終記錄。", "형식 오류, 파일 크기 초과 또는 동일 참여자의 첫 기록 충돌입니다. 유효한 최종 기록만 선택하세요.", "形式の不一致、サイズ超過、同一参加者の初回記録の競合があります。有効な最終記録だけを選んでください。"),
                );
              }
            }}
          />
          <p role="status">
            {readError && ui("当前浏览器未保留计时，请使用导出记录。", "Timer unavailable. Use an exported file.", "當前瀏覽器未保留計時，請使用匯出記錄。", "현재 브라우저에 시간 기록이 없습니다. 내보낸 기록을 사용하세요.", "このブラウザに計時記録がありません。出力済みの記録を使用してください。")}{" "}
            {message} {results}
          </p>
        </div>
      </details>
      {(marker || unreadable) && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <p role="status">
            {unreadable
              ? ui("无法读取复用记录，请检查浏览器存储。", "Check browser storage to read your follow-up.", "無法讀取復用記錄，請檢查瀏覽器存儲。", "재사용 기록을 읽을 수 없습니다. 브라우저 저장소를 확인하세요.", "再利用記録を読み込めません。ブラウザのストレージを確認してください。")
              : marker?.pair
                ? ui("已核对两次评测。可在下方导出复用凭据。", "Both runs verified. You can export a follow-up below.", "已核對兩次評測。可在下方匯出復用憑據。", "두 평가를 확인했습니다. 아래에서 재사용 증빙을 내보내세요.", "2回の評価を確認できました。以下で再利用の記録を出力できます。")
                : marker?.next && detail?.evaluation
                  ? ui("沿用系列，尚未核实双次实测。请核对新候选、共同私题来源和两侧原答。也可手动记录。", "Series reused. Check the new candidate and both answers on a shared personal task, or record a self-report.", "沿用系列，尚未覈實雙次實測。請核對新候選、共同私題來源和兩側原答。也可手動記錄。", "시리즈는 재사용했지만 두 실행은 미확인입니다. 새 후보, 공통 개인 문제 출처와 두 원본 답변을 확인하거나 수동으로 기록하세요.", "シリーズを引き継ぎましたが2回の実測は未確認です。新しい候補、共通課題の出典、両方の原回答を確認するか、手動で記録してください。")
                  : ui("已保留首次记录。从原报告沿用题包，换一个新候选完成正式评测。", "First comparison saved. Reuse its tasks with a new candidate.", "已保留首次記錄。從原報告沿用題包，換一個新候選完成正式評測。", "첫 기록이 저장되었습니다. 원래 보고서에서 같은 문제로 새 후보의 본 평가를 완료하세요.", "初回記録を保存しました。元のレポートから同じ課題で新しい候補の本評価を完了してください。")}
            {marker?.first.kind === "internal" && ui("（内部演练）", " (Internal rehearsal)", "（內部演練）", "(내부 연습)", "（内部練習）")}
          </p>
          <p className="text-xs text-slate-400">
            {ui("清除后停止本机关联。原报告、个人决定和已导出的文件保留。", "Clearing stops local follow-up. Reports, personal decisions and exported files remain available.", "清除後停止本機關聯。原報告、個人決定和已匯出的檔案保留。", "지우면 이 기기에서 연결이 중지됩니다. 기존 보고서, 선택과 내보낸 파일은 유지됩니다.", "消去するとこのデバイスでの関連付けを停止します。元のレポート、選択、出力したファイルは残ります。")}
          </p>
          {marker && <ReportCheck detail={detail} marker={marker} />}
          <button type="button" className={style} disabled={binding} onClick={clear}>
            {ui("清除本机复用记录", "Clear local follow-up", "清除本機復用記錄", "로컬 재사용 기록 지우기", "ローカル再利用記録を消去")}
          </button>
        </div>
      )}
      <FollowUpNotes
        key={marker ? marker.first.participant + (marker.pair ? "-linked" : "") : "manual"}
        marker={marker}
        detail={detail}
      />
    </>
  );
}
