"use client";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { LocalFilePicker } from "@/components/layout/LocalFilePicker";

import { useEffect, useMemo, useRef, useState } from "react";
import { auditBatch, inspectReceipt, inspectReceipts, type AuditRow } from "./return-audit";
import { ReturnInterruption } from "./ReturnInterruption";
import type {Interruption} from "./stop-review";
import {attachInterruption} from "./follow-up";
import { FieldReview } from "./FieldReview";
import { ReturnAuditPanel } from "./ReturnAuditPanel";
import {
  linkedRecord,
  markerKey,
  readMarker,
  verifiedDecisions,
  type ReturnDecision,
  type ReturnMarker,
} from "./return-evidence";
import type { UpgradeDetail } from "./upgrade-session";
import {
  followUpLabels,
  feedbackLabels,
  feedbackOptions,
  minimumOpportunities,
  readObservation,
  reuseDecision,
  makeFollowUp,
  withFeedback,
  type Feedback,
  type FollowUpResult,
} from "./follow-up";

const style = "max-w-full rounded-lg border border-white/20 bg-slate-900 px-3 py-2 disabled:opacity-50";
const outcomes = Object.keys(followUpLabels) as FollowUpResult[];

export function FollowUpNotes({
  marker,
  detail,
}: {
  marker?: ReturnMarker | null;
  detail?: UpgradeDetail | null;
}) {
  const ui = useInterfaceText();
  const labels: Record<FollowUpResult, string> = {
    self: ui(followUpLabels.self, "Returned on my own", "主動重用", "스스로 재사용", "自分から再利用"),
    reminded: ui(followUpLabels.reminded, "Returned after a reminder", "提醒後重用", "알림 후 재사용", "通知後に再利用"),
    assisted: ui(followUpLabels.assisted, "Someone ran it for me", "他人代為執行", "다른 사람이 대신 실행", "代理で実行"),
    declined: ui(followUpLabels.declined, "Had a chance, did not reuse", "有機會但未重用", "기회가 있었지만 미사용", "機会はあったが再利用せず"),
    none: ui(followUpLabels.none, "No chance to switch", "沒有換模機會", "교체 기회 없음", "切替機会なし"),
    lost: ui(followUpLabels.lost, "Unable to reach", "未能聯絡", "연락 불가", "連絡不能"),
  };
  const feedbackNames: Record<Feedback, string> = {
    changed: ui(feedbackLabels.changed, "Changed my choice", "舊錯改變了選擇", "이전 오답으로 선택 변경", "過去の誤答により選択を変更"),
    confirmed: ui(feedbackLabels.confirmed, "Confirmed my choice", "舊錯印證了原先的選擇", "이전 오답으로 선택 확인", "過去の誤答により選択を確認"),
    unrelated: ui(feedbackLabels.unrelated, "No impact on my choice", "舊錯沒有影響選擇", "선택에 영향 없음", "選択に影響なし"),
    untested: ui(feedbackLabels.untested, "Did not retest", "這次沒有復測舊錯", "이전 오답 재평가 안 함", "過去の誤答は再評価せず"),
    find: ui(feedbackLabels.find, "Could not find the report", "找不到上次的報告", "이전 보고서를 찾지 못함", "前回のレポートが見つからない"),
    open: ui(feedbackLabels.open, "Could not open the report", "無法開啟舊報告", "이전 보고서 열기 실패", "前回のレポートを開けない"),
    update: ui(feedbackLabels.update, "Updating tasks was too hard", "維護題組太麻煩", "문제 갱신이 어려움", "課題の更新が難しい"),
    explain: ui(feedbackLabels.explain, "Unclear recommendation", "上次的結論難理解", "이전 결론이 불분명함", "前回の結論がわかりにくい"),
    setup: ui(feedbackLabels.setup, "Setup problem", "模型或環境尚未設好", "모델 또는 환경 설정 미완료", "モデルまたは環境の設定に問題"),
    time: ui(feedbackLabels.time, "No time", "沒時間復測", "시간 부족", "再評価の時間がない"),
    interrupted: ui(feedbackLabels.interrupted, "Interrupted before finishing", "復測中斷，未能完成", "재평가 중단", "再評価が途中で中断"),
    abandoned: ui(feedbackLabels.abandoned, "Stopped by choice", "開始後主動放棄", "시작 후 스스로 중단", "開始後に自分で中止"),
    other: ui(feedbackLabels.other, "Other", "其他原因", "기타", "その他"),
  };
  const [selected, select] = useState<Awaited<ReturnType<typeof readObservation>>>();
  const first = selected?.first ?? marker?.first;
  const pair = selected ? ("pair" in selected ? selected.pair : undefined) : marker?.pair;
  const [result, setResult] = useState<FollowUpResult | "">("");
  const [feedback, setFeedback] = useState<Feedback | "">("");
  const options = feedbackOptions(result);
  const [consented,setConsented]=useState<{scope:string;info:Interruption}>();
  const scope=first&&first.kind==="participant"&&first.attempt==="first"&&first.seconds.length>=4&&options?first.participant+"."+result:"";
  // Restoring an earlier batch is synchronous. Reset file/group filters and
  // focus targets on every revision, even if no loading frame was rendered.
  const [{batch, revision}, updateBatch] = useState<{batch: AuditRow[]; revision: number}>({batch:[], revision:0});
  function setBatch(next: AuditRow[]) {
    updateBatch(previous => ({batch:next, revision:previous.revision+1}));
  }
  const [prior, setPrior] = useState<AuditRow[]>();
  const audit = useMemo(() => batch.length ? auditBatch(batch) : null, [batch]);
  const summary = audit?.summary;
  const verification = useRef<HTMLFieldSetElement>(null);
  const focusFile = (index:number) =>
    verification.current?.querySelector<HTMLInputElement>(`[data-reply-file="${index}"]`)?.focus();
  const ticket = useRef(0);
  const filesRef = useRef<HTMLDivElement>(null);
  const returnToPicker = () => requestAnimationFrame(() => filesRef.current?.querySelector("input")?.focus());
  const [attested, setConfirmed] = useState(false);
  const [review, setReview] = useState<{batch: AuditRow[]; checked: number[]}>();
  const checked = review?.batch === batch ? review.checked : [];
  const missing = Math.max(0, minimumOpportunities - checked.length);
  const ready = !!summary && summary.opportunities >= minimumOpportunities &&
    audit?.opportunities.length === summary.opportunities && audit.opportunities.every(row => checked.includes(row.index));
  const confirmed = ready && attested;
  const decision = summary && reuseDecision(summary, confirmed, ui);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [choices, setChoices] = useState<ReturnDecision[]>([]);
  const [approved, setApproved] = useState<ReturnDecision>();
  const coverage = pair?.coverage;
  // Only inspect local choices for the report currently being reviewed. A file
  // brought in by the reviewer cannot opt a participant in to sharing a choice.
  useEffect(() => {
    let revision = 0;
    function refresh() {
      const token = ++revision;
      setApproved(undefined);
      setChoices([]);
      if (!expanded || selected || !marker?.pair?.coverage || !detail?.evaluation) return;
      try {
        void verifiedDecisions(localStorage, marker, detail).then(
          (rows) => {
            if (token === revision) setChoices(rows);
          },
          () => {
            /* The optional decision remains unlinked. */
          },
        );
      } catch {
        /* Browser storage unavailable. */
      }
    }
    function onStorage(event: StorageEvent) {
      if (!event.key || event.key === markerKey || event.key.startsWith("personal-decision.v1.")) refresh();
    }
    refresh();
    window.addEventListener("studio:personal-decision", refresh);
    window.addEventListener("storage", onStorage);
    return () => {
      revision++;
      window.removeEventListener("studio:personal-decision", refresh);
      window.removeEventListener("storage", onStorage);
    };
  }, [marker, detail, expanded, selected]);

  async function replace(index: number, file: File) {
    const token = ++ticket.current;
    setBusy(true);
    setConfirmed(false); setReview(undefined);
    const row = await inspectReceipt(file, index);
    if (ticket.current !== token) return;
    setPrior(batch);
    setBatch(batch.map(item => item.index === index ? row : item));
    setBusy(false);
    returnToPicker();
  }

  async function load(files: File[], mode: "single" | "batch") {
    if (!files.length) return;
    const token = ++ticket.current;
    setError("");
    setBusy(true);
    if (mode === "single") {
      setApproved(undefined);
      select(undefined);
      setResult("");
      setFeedback(""); setConsented(undefined);
    } else {
      setBatch([]);
      setPrior(undefined);
      setConfirmed(false); setReview(undefined);
    }
    try {
      if (mode === "batch") {
        const items = await inspectReceipts(files);
        if (ticket.current === token) setBatch(items);
      } else {
        if (files.length !== 1 || files[0].size > 8192) throw new Error();
        const { record: previous } = await inspectReceipt(files[0], 1);
        if (!previous) throw new Error();
        if (ticket.current !== token) return;
        if (previous.first.attempt !== "first") throw new Error();
        select(previous);
        setResult(previous.result ?? "");
        setFeedback(previous.feedback ?? "");
      }
    } catch {
      if (ticket.current !== token) return;
      setError(
        mode === "single"
          ? ui("请选首次记录或复访记录，单个文件不超过 8 KiB。", "Select one first-use or follow-up file, up to 8 KiB.", "請選首次記錄或復訪記錄，單個檔案不超過 8 KiB。", "첫 기록 또는 재방문 기록을 선택하세요. 파일당 최대 8 KiB입니다.", "初回または再訪記録を選択してください。各ファイルは8 KiBまでです。")
          : ui("文件格式、大小或结果有冲突。每人只保留一份最终记录，每次最多 100 份，每份不超过 8 KiB。", "Invalid or conflicting records. Keep one final version per person, up to 100 files of 8 KiB each.", "檔案格式、大小或結果有衝突。每人只保留一份最終記錄，每次最多 100 份，每份不超過 8 KiB。", "기록 형식, 크기 또는 결과가 충돌합니다. 참여자별 최종 기록 하나, 한 번에 최대 100개, 파일당 8 KiB까지입니다.", "形式、サイズまたは結果に矛盾があります。1人1件の最終記録、1回100件、各8 KiBまでです。"),
      );
    } finally {
      if (ticket.current === token) setBusy(false);
    }
  }

  async function download() {
    if (!first || (!result && !pair)) return;
    setError("");
    setBusy(true);
    try {
      const value =
        pair && (!result || result === "self" || result === "assisted" || result === "reminded")
          ? await linkedRecord(
              { first, pair },
              result || null,
              !selected && approved && detail ? { storage: localStorage, detail, selected: approved } : undefined,
            )
          : result
            ? makeFollowUp(first, result)
            : null;
      if (!value) return;
      if (!selected && JSON.stringify(readMarker(localStorage)) !== JSON.stringify(marker)) throw Error();
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(attachInterruption(withFeedback(value, feedback),scope && consented?.scope===scope?consented.info:undefined), null, 2)], { type: "application/json" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = "follow-up.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setApproved(undefined);
      setError(
        ui("导出失败，请核对本机记录、选择及下载权限后再试。", "Check the local record, your decision and download permission, then try again.", "匯出失敗，請核對本機記錄、選擇及下載權限後再試。", "내보내지 못했습니다. 로컬 기록, 선택 및 다운로드 권한을 확인하세요.", "出力できません。ローカル記録、選択内容、ダウンロード権限を確認してください。"),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <details data-return-notes=""
      onToggle={(event) => setExpanded(event.currentTarget.open)}
      className="rounded-xl border border-white/10 p-3 text-sm"
    >
      <summary className="cursor-pointer text-slate-300">
        {ui("记录第二次换模", "Record a second comparison", "記錄第二次換模", "두 번째 모델 교체 기록", "2回目のモデル切替を記録")}
      </summary>
      <div className="mt-3 space-y-3">
        <p>
          {ui("仅在本机处理。导出含匿名编号、首次体验、复访结果及选填反馈。实测摘要不含题目或原答。", "Processed locally. Exports include an anonymous ID, first-use record, follow-up and optional feedback. Summaries exclude tasks and answers.", "僅在本機處理。匯出含匿名編號、首次體驗、復訪結果及選填反饋。實測摘要不含題目或原答。", "이 기기에서만 처리합니다. 내보내기에는 익명 ID, 첫 사용, 재방문 결과와 선택적 의견이 포함됩니다. 요약에는 문제와 답변을 포함하지 않습니다.", "ローカルでのみ処理します。匿名 ID、初回利用、再訪結果、任意の意見を出力します。実測概要に課題や元の回答は含みません。")}
        </p>
        <LocalFilePicker
          label={ui("导入一份首次或复访记录", "Import one first-use or follow-up file", "匯入一份首次或復訪記錄", "첫 사용 또는 재방문 기록 한 개 가져오기", "初回または再訪記録を1件読み込む")}
          disabled={busy}
          onFiles={(files) => load(files, "single")}
        />
        {selected && marker && (
          <button
            type="button"
            className={style}
            onClick={() => {
              select(undefined);
              setResult("");
              setFeedback(""); setConsented(undefined);
              setError("");
            }}
          >
            {ui("改用本机记录", "Use local record", "改用本機記錄", "로컬 기록 사용", "ローカル記録を使用")}
          </button>
        )}
        {first && (
          <p className="text-xs text-slate-400">
            {pair
              ? ui(
                  "已关联两份报告，共同实测 " + pair.common + " 题。是否主动复用由参与者说明。",
                  "Two reports share " + pair.common + " measured tasks. Initiative is self-reported.",
                  `已關聯兩份報告，共同實測 ${pair.common} 題。是否主動重用由參與者說明。`,
                  `두 보고서에서 ${pair.common}문제를 공통으로 평가했습니다. 자발적 재사용 여부는 참여자가 직접 보고합니다.`,
                  `2件のレポートで${pair.common}問を共通で実測しました。自発性は自己申告です。`,
                )
              : ui("仅记录自报结果，尚无关联的运行凭据。", "Self-report only. No paired run record.", "僅記錄自報結果，尚無關聯的執行憑據。", "직접 보고한 결과만 기록되며 연결된 실행 증빙은 없습니다.", "自己申告のみで実行記録は未連携です。")}
          </p>
        )}
        {pair && coverage && (
          <div className="space-y-2 rounded-lg bg-white/5 p-3 text-sm">
            <p>
              {pair.before.pack === pair.after.pack ? ui("沿用原包", "Same pack", "沿用原包", "기존 묶음 재사용", "元のセットを再利用") : ui("同系列修订", "Revised pack", "同系列修訂", "동일 시리즈 수정본", "同じシリーズの改訂版")}
              {" · "}
              {ui("共同私题", "Shared personal tasks", "共同私題", "공통 개인 문제", "共通の個人課題")} {coverage.privateCommon}
              {" · "}
              {coverage.required
                ? ui("可核实的必测旧错", "Required retests verified", "可覈實的必測舊錯", "검증 가능한 필수 오답", "確認可能な必須の過去の誤答") +
                  " " +
                  coverage.covered +
                  " / " +
                  coverage.required
                : ui("无适用旧错", "No applicable failures", "無適用舊錯", "해당 오답 없음", "該当する誤答なし")}
            </p>
            {selected ? (
              <p>{ui("重新导出导入文件时不附个人决定。", "Imported decisions are omitted on re-export.", "重新匯出匯入檔案時不附個人決定。", "가져온 파일을 다시 내보낼 때 개인 결정은 포함하지 않습니다.", "読み込んだファイルを再出力する場合、個人の決定は含みません。")}</p>
            ) : choices.length ? (
              <label className="block">
                {ui("自愿关联本轮最终决定", "Optionally link a final decision", "自願關聯本輪最終決定", "이번 최종 결정 연결(선택)", "今回の最終決定を関連付ける（任意）")}
                <select
                  className={style + " block mt-1"}
                  disabled={busy}
                  value={approved?.index ?? ""}
                  onChange={(e) => setApproved(choices.find((c) => String(c.index) === e.target.value))}
                >
                  <option value="">{ui("不关联", "Do not link", "不關聯", "연결 안 함", "関連付けない")}</option>
                  {choices.map((c) => (
                    <option key={c.index} value={c.index}>
                      {c.scenario} ·{" "}
                      {c.choice === 1
                        ? ui("换用候选", "Switch", "換用候選", "후보로 교체", "候補に切り替え")
                        : c.choice === 2
                          ? ui("保留当前", "Keep current", "保留當前", "현재 모델 유지", "現状を維持")
                          : ui("两者都不用", "Neither", "兩者都不用", "둘 다 사용하지 않음", "どちらも使わない")}
                      {c.pairId && ui(" · 已指定影响题", " · Task selected", " · 已指定影響題", " · 결정에 영향을 준 문제 지정됨", " · 決定に影響した課題を指定済み")}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p>
                {ui("在本次报告中，为有共同私题的场景保存最终决定后，可自愿关联。", "Open the second report and save a final decision for a scenario with a shared personal task to link it.", "在本次報告中，為有共同私題的場景儲存最終決定後，可自願關聯。", "공통 개인 문제가 있는 시나리오에서 최종 결정을 저장한 후 연결할 수 있습니다.", "共通の個人課題がある場面で最終決定を保存後、任意で関連付けられます。")}
              </p>
            )}
            {approved && (
              <p className="text-xs text-slate-300">
                {ui("只导出已作决定和是否指定影响题。选项、场景与题号不会导出。选择「不关联」即可撤回本次授权。", "Only the presence of a decision and of a selected task are shared. The choice, scenario and task ID stay local. Select Do not link to withdraw.", "只匯出已作決定和是否指定影響題。選項、場景與題號不會匯出。選擇「不關聯」即可撤回本次授權。", "결정 여부와 영향 문제 지정 여부만 내보냅니다. 선택, 시나리오, 문제 번호는 제외합니다. 연결 안 함을 선택해 동의를 철회할 수 있습니다.", "決定と影響課題指定の有無のみ出力します。選択内容、場面、問題番号は除外します。「関連付けない」で同意を撤回できます。")}
              </p>
            )}
          </div>
        )}
        {first && (
          <div className="flex flex-wrap items-center gap-3">
            <span>
              {first.kind === "participant" ? ui("参与者", "Participant", "參與者", "참여자", "参加者") : ui("内部演练", "Internal rehearsal", "內部演練", "내부 연습", "内部練習")} ·{" "}
              {first.participant.slice(0, 8)}
            </span>
            <label>
              {ui("复访结果", "Follow-up outcome", "復訪結果", "재방문 결과", "再訪結果")}{" "}
              <select
                className={style}
                value={result}
                disabled={busy}
                onChange={(e) => {
                  setResult(e.target.value as FollowUpResult | "");
                  setFeedback(""); setConsented(undefined);
                }}
              >
                <option value="">{pair ? ui("未说明", "Not stated", "未說明", "미기재", "記載なし") : ui("请选择", "Choose", "請選擇", "선택하세요", "選択してください")}</option>
                {outcomes
                  .filter((k) => !pair || ["self", "reminded", "assisted"].includes(k))
                  .map((k) => (
                    <option key={k} value={k}>
                      {labels[k]}
                    </option>
                  ))}
              </select>
            </label>
            {options && (
              <label>
                {result === "declined"
                  ? ui("未复用的原因", "Reason for not returning", "未復用的原因", "재사용하지 않은 이유", "再利用しなかった理由")
                  : ui("旧错的影响", "Effect of past failures", "舊錯的影響", "이전 오답의 영향", "過去の誤答の影響")}
                {ui("（可选）", " (optional)", "（可選）", "(선택)", "（任意）")}{" "}
                <select
                  className={style}
                  value={feedback}
                  disabled={busy}
                  onChange={(e) => setFeedback(e.target.value as Feedback | "")}
                >
                  <option value="">{ui("不填写", "Skip", "不填寫", "입력 안 함", "記入しない")}</option>
                  {Object.entries(options).map(([key]) => (
                    <option key={key} value={key}>
                      {feedbackNames[key as Feedback]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {scope&&<ReturnInterruption key={scope} busy={busy} onChange={info=>setConsented(info?{scope,info}:undefined)}/>}
            <button type="button" className={style} disabled={(!result && !pair) || busy} onClick={download}>
              {pair ? ui("导出复用凭据", "Export linked runs", "匯出復用憑據", "재사용 증빙 내보내기", "再利用の記録を出力") : ui("导出复访记录", "Export follow-up", "匯出復訪記錄", "재방문 기록 내보내기", "再訪記録を出力")}
            </button>
          </div>
        )}
        {first && (
          <p className="text-xs text-slate-400">
            {first.seconds.length < 4
              ? ui("首次记录缺少「首次比较」这一步。请导入完成比较后的记录，才能计入换模机会。", "Import a completed first comparison to count a switch opportunity.", "首次記錄缺少「首次比較」這一步。請匯入完成比較後的記錄，才能計入換模機會。", "첫 비교 기록이 없습니다. 비교를 마친 기록을 가져와야 모델 교체 기회에 포함됩니다.", "初回比較の記録がありません。完了した記録を読み込むと切替機会に含まれます。")
              : ui("收到提醒前已自行沿用题单或旧错，才算主动复用。遇到新候选却没回来，也请记录。", "Count only reuse of tasks or failures before any reminder. Record missed opportunities too.", "提醒前已自行沿用題組或舊錯，才算主動重用。遇到新候選卻沒回來，也請記錄。", "알림 전에 문제나 오답을 직접 재사용한 경우만 자발적 재사용입니다. 새 후보가 있어도 다시 방문하지 않았다면 그 사실도 기록하세요.", "通知前に自ら課題や誤答を再利用した場合のみ自主的な再利用です。新たな候補があっても再訪しなかった場合も記録してください。")}
          </p>
        )}
        <div ref={filesRef} className="space-y-2 border-t border-white/10 pt-3">
          <LocalFilePicker
            label={ui("汇总首次与复访记录", "Summarize first-use and follow-up files", "匯總首次與復訪記錄", "첫 사용 및 재방문 기록 집계", "初回と再訪の記録を集計")}
            disabled={busy}
            multiple
            onFiles={(files) => load(files, "batch")}
          />
          <p className="text-xs text-slate-400">
            {ui(
              "同一次汇总请选齐所有文件。按匿名编号去重，排除内部演练，无机会和失访单列。至少核实 " +
                minimumOpportunities +
                " 人后再看复用率。",
              "Select the entire batch. IDs are deduplicated and rehearsals excluded. Confirm at least " +
                minimumOpportunities +
                " real opportunities to see rates.",
                  `請一次選取所有檔案。依匿名編號去重並排除內部演練，無機會和失聯另列。核實至少 ${minimumOpportunities} 人後顯示重用率。`,
                  `전체 파일을 함께 선택하세요. 익명 ID 중복과 내부 연습을 제외합니다. 실제 교체 기회가 있는 ${minimumOpportunities}명 이상을 확인해야 비율이 표시됩니다.`,
                  `全ファイルを一括選択してください。匿名 ID の重複と内部練習を除外し、機会なし・連絡不能を分けます。最低${minimumOpportunities}人の切替機会を確認すると率を表示します。`,
            )}
          </p>
          {audit && <ReturnAuditPanel key={revision} audit={audit} entries={batch} verify={focusFile} busy={busy} confirmed={confirmed}
            replace={replace} clear={() => {
              ticket.current++;
              setBatch([]); setPrior(undefined); setConfirmed(false); setReview(undefined); setBusy(false); setError(""); returnToPicker();
            }} restore={prior ? () => {
              setBatch(prior); setPrior(undefined); setConfirmed(false); setReview(undefined); returnToPicker();
            } : undefined} />}
          {audit && !busy && audit.people.length > 0 && (
            <FieldReview audit={audit} confirmed={confirmed} labels={labels} feedback={feedbackNames} checked={checked}
              focusFile={focusFile}/>
          )}
          {summary && audit && !!audit.opportunities.length && (
            <fieldset ref={verification} data-opportunity-review disabled={busy} className="min-w-0 space-y-2 rounded-lg border border-current/15 px-3 py-2">
              <legend className="px-1 font-medium">
                {ui("逐份核实换模机会","Verify each switch","逐份核實換模機會","교체 기회별 확인","切替機会ごとの確認")} · {checked.length} / {audit.opportunities.length}
              </legend>
              <p className="text-xs leading-5">
                {ui("按文件序号向参与者核实。主动复用需确认沿用了题单或旧错。更换文件后重新核实。",
                  "Confirm each file with the participant. For voluntary returns, check that tasks or failures were reused. Replacing files resets checks.",
                  "按檔案序號向參與者核實。主動重用需確認沿用了題組或舊錯。更換檔案後重新核實。",
                  "파일별로 참여자에게 확인하세요. 자발적 재사용은 과제나 오답을 다시 쓴 경우입니다. 파일을 바꾸면 확인이 초기화됩니다.",
                  "ファイルごとに本人に確認してください。自主的な再利用は課題や過去の誤答を再利用した場合です。差し替えると確認はリセットされます。")}
              </p>
              <div className="max-h-64 divide-y divide-current/10 overflow-y-auto">
                {audit.opportunities.map(({index,result,evidenceIndex})=>{
                  const done=checked.includes(index);
                  return <label key={index} className="flex min-h-11 cursor-pointer items-center gap-2 py-2 text-sm">
                    <input type="checkbox" data-reply-file={index} checked={done} onChange={()=>{
                      setConfirmed(false);
                      setReview({batch,checked:done?checked.filter(n=>n!==index):[...checked,index]});
                    }}/>
                    <span className="min-w-0 flex-1">#{index} · {labels[result]}</span>
                    <span className="text-xs">{evidenceIndex !== undefined ? ui("两次记录","Two runs","兩次記錄","실행 2회","実行2回") + " #" + evidenceIndex :
                      ui("自报","Self-report","自報","자가 보고","自己申告")}</span>
                  </label>;
                })}
              </div>
            </fieldset>
          )}
          {summary && decision && (
            <div role="status" className="space-y-2">
              <strong>
                {!summary.opportunities ? (
                  ui("暂无可确认的换模机会，无法计算复用率。", "No confirmed opportunity to switch. No rate available.", "暫無可確認的換模機會，無法計算復用率。", "교체 기회가 확인되지 않아 재사용률을 계산할 수 없습니다.", "切替機会を確認できず、再利用率は算出できません。")
                ) : decision.rate === null ? (
                  <>
                    {ui("已核实", "Verified", "已核實", "확인 완료", "確認済み")} {checked.length}
                    {" · "}{ui("待核实", "To review", "待核實", "확인 필요", "未確認")} {summary.opportunities - checked.length}
                  </>
                ) : (
                  <>
                    {ui("自报主动复用", "Voluntary returns", "自報主動復用", "자발적 재사용(자가 보고)", "自主的な再利用（自己申告）")} {summary.totals.self} / {summary.opportunities}
                    {ui(" 人（", " (", " 人（", "명(", "人（")}
                    {(decision.rate * 100).toFixed(1)}%{ui("）", ")", "）", ")", "）")}
                  </>
                )}
              </strong>
              {missing > 0 ? (
                <p>
                  {ui(
                    `还需核实 ${missing} 人的换模机会才能达到最低人数。`,
                    `Verify ${missing} more participants to reach the minimum.`,
                    `還需核實 ${missing} 人的換模機會才能達到最低人數。`,
                    `최소 인원에 도달하려면 ${missing}명의 교체 기회를 더 확인하세요.`,
                    `最低人数に達するには、あと${missing}人の切替機会を確認してください。`,
                  )}
                </p>
              ) : !ready && (
                <p>{ui("已达到最低人数，请核实本批剩余记录。", "Minimum reached. Verify the rest of this batch.",
                  "已達到最低人數，請核實本批剩餘記錄。", "최소 인원에 도달했습니다. 나머지 기록도 확인하세요.",
                  "最低人数に達しました。残りの記録も確認してください。")}</p>
              )}
              {decision.remaining === 0 && (
                <label className="block">
                  <input type="checkbox" disabled={!ready || busy} checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />{" "}
                  {ui(
                    "已核实这 " + summary.opportunities + " 人各有真实换模机会，无重复参与者，主动复用者均沿用了题单或旧错",
                    "I confirmed " + summary.opportunities + " distinct people with real switch opportunities. Voluntary returns reused tasks or failures.",
                  `已核實這 ${summary.opportunities} 人各自有真實換模機會，沒有重複參與者，主動重用者均沿用了題組或舊錯`,
                  `중복 없는 참여자 ${summary.opportunities}명에게 실제 교체 기회가 있었고 자발적 재사용자는 기존 문제나 오답을 다시 사용했음을 확인했습니다.`,
                  `重複のない${summary.opportunities}人に実際の切替機会があり、自主的な再利用者は課題か過去の誤答を再利用したことを確認しました。`,
                  )}
                </label>
              )}
              {decision.action && <p>{decision.action}</p>}
              {!!summary.incomplete && (
                <p>
                  {ui("首次比较记录不全，暂不计入", "Incomplete first comparisons excluded", "首次比較記錄不全，暫不計入", "첫 비교 기록 불완전으로 제외", "初回比較の記録不足で除外")} · {summary.incomplete}
                </p>
              )}
              {summary.unknownOrigin > 0 && <p>{ui(
                "未说明复用方式，暂不计入分母", "No stated return method, excluded from denominator",
                "未說明重用方式，暫不計入分母", "재사용 방식 미확인으로 분모에서 제외", "再利用方法が未記載のため分母から除外"
              )} · {summary.unknownOrigin}</p>}
              {summary.opportunities > 0 && (
                <>
                  <p>
                    {ui("有运行凭据", "Two recorded runs", "有執行記錄", "실행 기록 있음", "実行記録あり")} {summary.linked}{ui(" 人", "", " 人", "명", "人")} ·{" "}
                    {ui("其中自报主动复用", "Voluntary returns among them", "其中自報主動重用", "그중 자발적 재사용", "うち自主的な再利用")} {summary.linkedSelf}{ui(" 人", "", " 人", "명", "人")} ·{" "}
                    {ui("仅自报主动复用", "Self-report only", "僅自報主動重用", "자가 보고만", "自己申告のみ")} {summary.totals.self - summary.linkedSelf}{ui(" 人", "", " 人", "명", "人")}{" "}
                  </p>
                  <p className="font-medium">
                    {ui("严格完成", "Verified completions", "嚴格完成", "전체 조건 충족", "全条件を達成")} {summary.strict}
                    {decision.strictRate != null
                      ? " / " + summary.opportunities + " (" + (decision.strictRate * 100).toFixed(1) + "%)"
                      : ui(" 人", "", " 人", "명", "人")}
                  </p>
                  <p>
                    {ui("其中无适用旧错", "No applicable failures", "其中無適用舊錯", "해당 오답 없음", "うち該当する誤答なし")} {summary.noFailures} ·{" "}
                    {ui("指定了影响题", "Selected a task", "指定了影響題", "영향 문제 지정", "影響した課題を指定")} {summary.withSample}
                  </p>
                  <p>
                    {ui("旧错覆盖不全", "Incomplete retests", "舊錯覆蓋不全", "이전 오답 일부 누락", "過去の誤答に漏れあり")} {summary.incompleteCoverage} ·{" "}
                    {ui("未关联最终决定", "No linked decision", "未關聯最終決定", "최종 결정 미연결", "最終決定の関連付けなし")} {summary.withoutDecision} ·{" "}
                    {ui("凭据不足", "Unknown evidence", "憑據不足", "증빙 부족", "証拠不足")} {summary.unknownEvidence}
                  </p>
                  <p className="text-xs text-slate-400">
                    {ui("严格完成只统计主动复用、新候选、共同私题双侧实测、必测旧错都有可判原答，且自愿关联最终决定的人。未关联不代表放弃。", "A verified completion requires a voluntary return, a new candidate, fresh paired personal tasks, all required retests and an opt-in final decision. Missing consent does not imply abandonment.", "嚴格完成只統計主動復用、新候選、共同私題雙側實測、必測舊錯都有可判原答，且自願關聯最終決定的人。未關聯不代表放棄。", "자발적 재사용, 새 후보, 공통 개인 문제의 양측 실측, 필수 오답의 판정 가능한 원본 답변, 최종 결정 연결에 모두 해당하는 경우에만 집계합니다. 미연결은 포기를 뜻하지 않습니다.", "自主的な再利用、新候補、共通の個人課題の両側実測、必須誤答の判定可能な元回答、最終決定への任意の関連付けをすべて満たす場合のみ数えます。未連携は断念を意味しません。")}
                  </p>
                </>
              )}
              <dl className="grid gap-2 sm:grid-cols-2 md:grid-cols-3">
                {outcomes.map((k) => (
                  <div className="flex justify-between gap-2" key={k}>
                    <dt>{labels[k]}</dt>
                    <dd>
                      {summary.totals[k]}
                      {ui(" 人", "", " 人", "명", "人")}
                    </dd>
                  </div>
                ))}
              </dl>
              {Object.keys(summary.reasons).length > 0 && (
                <ul className="text-sm">
                  {Object.entries(feedbackLabels).map(
                    ([key]) =>
                      summary.reasons[key as Feedback] && (
                        <li key={key}>
                          {feedbackNames[key as Feedback]} · {summary.reasons[key as Feedback]}
                          {ui(" 人", "", " 人", "명", "人")}
                        </li>
                      ),
                  )}
                </ul>
              )}
              <p>
                {ui(
                  "参与者 " +
                    summary.participants +
                    " 人 · 待复访 " +
                    summary.pending +
                    " 人 · 内部复访演练 " +
                    summary.internal +
                    " 人",
                  "Participants " +
                    summary.participants +
                    " · Awaiting follow-up " +
                    summary.pending +
                    " · Rehearsals " +
                    summary.internal,
                  `參與者 ${summary.participants} 人 · 待復訪 ${summary.pending} 人 · 內部演練 ${summary.internal} 人`,
                  `참여자 ${summary.participants}명 · 재방문 대기 ${summary.pending}명 · 내부 연습 ${summary.internal}명`,
                  `参加者${summary.participants}人 · 再訪待ち${summary.pending}人 · 内部練習${summary.internal}人`,
                )}
              </p>
              <p className="text-xs text-slate-400">
                {ui("提醒后复用、他人代跑和有机会未使用都计入分母。文件校验无法确认身份或判断参与者是否主动复用。", "Reminded, assisted and missed opportunities count. Files cannot verify identity or initiative.", "提醒後復用、他人代跑和有機會未使用都計入分母。檔案驗證無法確認身份或判斷參與者是否主動復用。", "알림 후 재사용, 대리 실행, 기회가 있어도 미사용한 경우를 분모에 포함합니다. 파일 검증으로 신원이나 자발적 재사용 여부는 확인할 수 없습니다.", "通知後の再利用、代理実行、機会があっても使わなかった場合も分母に含めます。ファイル検証だけでは本人や自発性は確認できません。")}
              </p>
            </div>
          )}
        </div>
        <div className="space-y-1 border-t border-white/10 pt-3 text-sm">
          <a
            href="https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/19"
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-4"
          >
            {ui("反馈第二次换模的经历", "Share your second comparison experience", "反饋第二次換模的經歷", "두 번째 모델 교체 의견 보내기", "2回目のモデル切替について意見を送る")} ↗
          </a>
          <p className="text-xs text-slate-400">
            {ui("GitHub 回复公开可见。只需描述任务类型、是否回看旧报告以及原因。请勿附上导出文件、编号或原答。", "GitHub replies are public. Describe the task and whether you reopened the report. Keep files, IDs and answers private.", "GitHub 回復公開可見。只需描述任務類型、是否回看舊報告以及原因。請勿附上匯出檔案、編號或原答。", "GitHub 답변은 공개됩니다. 작업 유형, 이전 보고서를 다시 보았는지와 이유만 적으세요. 파일, 번호, 원본 답변은 올리지 마세요.", "GitHub での返信は公開されます。課題の種類、旧レポートを再確認したか、その理由のみ記載し、出力ファイル、番号、原回答は添付しないでください。")}
          </p>
        </div>
        {error && <p role="alert">{error}</p>}
      </div>
    </details>
  );
}
