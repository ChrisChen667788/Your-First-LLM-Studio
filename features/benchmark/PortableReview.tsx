"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { useFocusAfterAction } from "./useFocusAfterAction";
import { PortableResponses } from "./PortableResponses";
import { PortableScope } from "./PortableScope";
import { PortableIdentity } from "./PortableIdentity";
import { scopeText } from "./portable-scope-text";
import type { Scope } from "./portable-scope";
import { rollbackLifecycle, type Lifecycle } from "./portable-reminders";
import { PortableScores } from "./PortableScores";
import { PortableHistory } from "./PortableHistory";
import { portableReport, restoreIssues, type ScoredReply } from "./portable-review";
import type { PortableSide, PortableStage } from "./portable-types";
import { ReplyQueue, RetryFiles } from "./PortableQueue";
import { addImport, undoImport } from "./portable-queue";
import { PortableReminders } from "./PortableReminders";
import type { ReturningPlan as PortablePlan, Trials, Notes } from "./portable-reminders";
import type { DraftState } from "./draft-backup";
import { backupCopy } from "./draft-backup-copy";
import css from "./PortableReview.module.css";

type Props = {
  plan: PortablePlan;
  current: DraftState;
  open: boolean;
  leave: (next?: DraftState) => void;
};

function CarryTasks({
  current,
  plan,
  ids,
  cancel,
  leave,
}: Omit<Props, "open"> & { ids: string[]; cancel: () => void }) {
  const t = useInterfaceText();
  const [allow, confirm] = useState(false);
  const proposal = restoreIssues(current, plan, ids);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    ref.current?.focus();
  }, []);
  if (!proposal) return null;
  const { next, preview } = proposal;
  const occupied = !!(current.tasks.length || current.draft || current.scenario);
  const c = backupCopy(t);
  return (
    <div className={css.card} data-portable-return="" ref={ref} tabIndex={-1}>
      <strong>
        {t("带回待查题", "Bring back unresolved tasks", "帶回待查題", "미해결 문항 가져오기", "要確認の課題を戻す")} ·{" "}
        {ids.length}
      </strong>
      <p>
        {plan.tasks
          .filter((task) => ids.includes(task.id))
          .map((task) => "#" + task.line)
          .join(" · ")}
      </p>
      <p>
        {t(
          "操作后将离开核对并清空本次答卷。题单变更可在下次编辑前撤销。",
          "This closes the review and clears its answers. Undo task changes before the next edit.",
          "操作後將離開核對並清空本次答卷。題單變更可於再次編輯前復原。",
          "검토를 종료하고 이번 답변을 지웁니다. 다음 편집 전에 문항 변경을 취소할 수 있습니다.",
          "照合を終了し、今回の回答を消去します。次の編集までは課題の変更を元に戻せます。",
        )}
      </p>
      {occupied && (
        <>
          {preview.blocked && <p className={css.note}>{c.blocked[preview.blocked]}</p>}
          {preview.merged && (
            <button
              type="button"
              className="analysis-action"
              data-portable-merge=""
              onClick={() => leave(preview.merged!)}
            >
              {c.merge} · {preview.added}
            </button>
          )}
          <label className={css.confirm}>
            <input
              type="checkbox"
              checked={allow}
              data-portable-replace-consent=""
              onChange={(e) => confirm(e.target.checked)}
            />
            {c.allow} · {current.tasks.length} → {next.tasks.length}
          </label>
        </>
      )}
      <div className={css.actions}>
        <button
          className="analysis-action"
          type="button"
          data-portable-replace=""
          disabled={occupied && !allow}
          onClick={() => leave(next)}
        >
          {t(
            "只保留待查题",
            "Keep unresolved tasks only",
            "僅保留待查題",
            "미해결 문항만 유지",
            "要確認の課題のみ残す",
          )}
        </button>
        <button className="analysis-action" type="button" onClick={cancel}>
          {t("取消", "Cancel", "取消", "취소", "キャンセル")}
        </button>
      </div>
    </div>
  );
}

export function PortableReview({ plan, current, open, leave }: Props) {
  const t = useInterfaceText(),
    { locale } = useLocale();
  const [rows, setRows] = useState<ScoredReply[]>([]);
  const [input, edit] = useState<PortableSide | null>(null);
  const [error, fail] = useState<"mapping" | "limit">();
  const [carry, select] = useState<string[]>();
  const [closing, ask] = useState(false);
  const [queue, setQueue] = useState(false),
    [masked, hide] = useState(false);
  const [notes, writeNotes] = useState<Notes>(plan.reminders?.notes ?? {});
  const [trials, change] = useState<Trials>(plan.reminders?.trials ?? {});
  const [lifecycle, setLifecycle] = useState<Lifecycle>(plan.reminders?.lifecycle ?? {});
  const [scope, lock] = useState<Scope>();
  const [handoff, clearHandoff] = useState(0);
  const [jump, selectReply] = useState<{ index: number }>();
  const scorePicker = useRef<HTMLSelectElement>(null);
  const focusScore = useFocusAfterAction(scorePicker);
  const [saved, remember] = useState(() => JSON.stringify([notes, trials, lifecycle]));
  const [trialKey, advance] = useState(0);
  const serial = useRef(0);
  const [undone, removed] = useState<number>();
  const dirty = JSON.stringify([notes, trials, lifecycle]) !== saved;
  function trial(id: string, kinds: string[]) {
    change((previous) => {
      const next = { ...previous };
      if (kinds.length) next[id] = kinds;
      else delete next[id];
      return next;
    });
  }
  function undo() {
    removed(rows.at(-1)?.reply.source);
    const nextRows = undoImport(rows);
    setRows(nextRows);
    selectReply(undefined);
    setLifecycle(rollbackLifecycle(plan, lifecycle, nextRows));
    restoreFocus();
  }
  function showQueue(side: PortableSide) {
    setQueue(true);
    edit(side);
    focusEntry();
  }
  const root = useRef<HTMLDivElement>(null),
    results = useRef<HTMLDivElement>(null),
    entry = useRef<HTMLDivElement>(null),
    warning = useRef<HTMLButtonElement>(null);
  const restoreFocus = useFocusAfterAction(root),
    focusResults = useFocusAfterAction(results),
    focusEntry = useFocusAfterAction(entry),
    focusWarning = useFocusAfterAction(warning);
  useLayoutEffect(() => {
    root.current?.focus();
  }, []);
  const { summary, included, unresolved } = useMemo(() => portableReport(plan, rows), [plan, rows]);
  function append(side: PortableSide, stage: PortableStage, scoped = false) {
    if (!!scope !== scoped) return false;
    // A single-file preview explicitly lists skipped rows. A queue entry is atomic.
    const next = addImport(plan, rows, side, stage, serial.current + 1, queue || scoped ? "queue" : "preview");
    if (next.issue) {
      if (!scoped) fail(next.issue);
      return false;
    }
    serial.current++;
    removed(undefined);
    setRows(next.rows);
    selectReply(undefined);
    setLifecycle(rollbackLifecycle(plan, lifecycle, next.rows));
    fail(undefined);
    if (!queue && !scoped) {
      edit(null);
      focusResults();
    }
    return true;
  }
  function accept(stage: PortableStage) {
    return input ? append(input, stage) : false;
  }
  function back() {
    setQueue(false);
    edit(null);
    fail(undefined);
    select(undefined);
    ask(false);
    restoreFocus();
  }
  return (
    <div ref={root} tabIndex={-1} data-portable-review="" className={css.root}>
      <div className={css.title}>
        <strong>
          {t("核对外部答卷", "Review external answers", "核對外部答卷", "외부 답변 검토", "外部回答の照合")}
        </strong>
        <span>
          {t("已冻结", "Frozen", "已凍結", "고정", "固定")} · {plan.locale} · {plan.tasks.length}
        </span>
      </div>
      <p>
        {t(
          "仅在本页核对。A 为基准，B 为候选。可先导入一侧，再补答或追加轮次。",
          "Local review only. A is the baseline and B the candidate. Start with either side and add retries or later rounds.",
          "僅在本頁核對。A 為基準，B 為候選。可先匯入任一側，再補答或追加輪次。",
          "이 페이지에서만 검토합니다. A는 기준, B는 후보입니다. 한쪽부터 가져온 뒤 추가할 수 있습니다.",
          "このページ内で照合します。A は基準、B は候補です。片側から始めて後で追加できます。",
        )}
      </p>
      <button
        type="button"
        className="analysis-action"
        data-privacy-mask=""
        aria-pressed={masked}
        onClick={() => hide(!masked)}
      >
        {masked
          ? t("返回私人核对", "Resume private review", "返回私人核對", "개인 검토로 돌아가기", "非公開の確認に戻る")
          : t("同屏仅显示统计", "Show counts only", "同畫面僅顯示統計", "집계만 표시", "集計のみ表示")}
      </button>
      {masked && (
        <div data-privacy-counts="" role="status" className={css.card}>
          <strong>{t("个人规则", "Personal rules", "個人規則", "개인 기준", "個人ルール")}</strong>
          {(["A", "B"] as const).map((side) => (
            <p key={side}>
              {side} ·{" "}
              {summary[side].personal.checked
                ? summary[side].personal.passed + " / " + summary[side].personal.checked
                : "—"}
            </p>
          ))}
          <p>
            {t(
              "仅遮挡本页的核对区。分享统计不含原答和试算。",
              "Only the review area is hidden. Shared counts exclude answers and trials.",
              "僅遮擋核對區。分享統計不含原答與試算。",
              "검토 영역만 숨깁니다. 공유 집계에 원문과 시험 결과는 포함되지 않습니다.",
              "確認領域のみを隠します。共有する集計に原文と試算は含みません。",
            )}
          </p>
        </div>
      )}
      <div hidden={masked} data-privacy-private="">
        {locale !== plan.locale && (
          <p className={css.note}>
            {t(
              "界面语言已变，原指令保持不变。",
              "Only the interface language changed. Prompts are unchanged.",
              "介面語言已變，原指令保持不變。",
              "화면 언어만 바뀌며 지시문은 그대로입니다.",
              "表示言語のみ変更され、指示文は変わりません。",
            )}
          </p>
        )}
        {closing ? (
          <div className={css.card}>
            <p role="status" data-reminder-unsaved="">
              {t("将清除本页答卷", "Replies to clear", "將清除本頁答卷", "삭제할 답변", "消去する回答")} · {rows.length}
              {input && " · " + t("导入尚未结束", "Import in progress", "仍在匯入", "가져오는 중", "読込中")}
              {dirty && (
                <>
                  {" "}
                  ·{" "}
                  {t(
                    "未保存的清单更改",
                    "Unsaved checklist changes",
                    "未儲存的清單變更",
                    "저장하지 않은 목록 변경",
                    "未保存のリスト変更",
                  )}{" "}
                  · {t("提醒", "Flags", "提醒", "알림", "通知")} {Object.keys(notes).length} ·{" "}
                  {t("试算选择", "Trial choices", "試算選擇", "시험 선택", "試算選択")} {Object.keys(trials).length}
                </>
              )}
            </p>
            <p role="alert">
              {t(
                "清空核对记录和未提交的答卷？原题单和已下载文件会保留。",
                "Clear the review and unsaved answers? Your editor and downloaded files will remain.",
                "清空核對紀錄和未提交的答卷？原題單和已下載檔案會保留。",
                "검토 기록과 미제출 답변을 지울까요? 원래 문항과 저장한 파일은 유지됩니다.",
                "照合記録と未確定の回答を消去しますか？元の課題と保存済みのファイルは残ります。",
              )}
            </p>
            <div className={css.actions}>
              <button
                className="analysis-action"
                type="button"
                data-portable-stay=""
                ref={warning}
                onClick={() => {
                  ask(false);
                  restoreFocus();
                }}
              >
                {t("继续核对", "Keep reviewing", "繼續核對", "검토 계속", "照合を続ける")}
              </button>
              <button className="analysis-action" type="button" data-portable-exit="" onClick={() => leave()}>
                {t("清空并返回", "Clear and return", "清空並返回", "지우고 돌아가기", "消去して戻る")}
              </button>
            </div>
          </div>
        ) : (
          !carry && (
            <div className={css.actions}>
              {input ? (
                <button className="analysis-action" type="button" data-portable-cancel="" onClick={back}>
                  {queue
                    ? t("结束分批导入", "Finish importing", "結束分批匯入", "일괄 가져오기 종료", "一括読込を終了")
                    : t("取消本次导入", "Cancel this import", "取消本次匯入", "가져오기 취소", "今回の読込を取り消す")}
                </button>
              ) : scope ? (
                <span data-scope-locked="">{scopeText(t).locked}</span>
              ) : (
                (["A", "B"] as const).map((side) => (
                  <button
                    key={side}
                    type="button"
                    data-portable-open={side}
                    className="analysis-action"
                    onClick={() => {
                      setQueue(false);
                      edit(side);
                      focusEntry();
                    }}
                  >
                    {t("导入答卷", "Import answers", "匯入答卷", "답변 가져오기", "回答を読み込む")} {side}
                  </button>
                ))
              )}
              {!input && (
                <>
                  {!scope &&
                    (["A", "B"] as const).map((side) => (
                      <button
                        className="analysis-action"
                        type="button"
                        data-queue-open={side}
                        key={side}
                        onClick={() => showQueue(side)}
                      >
                        {t("分批导入", "Batch import", "分批匯入", "일괄 가져오기", "一括読込")} {side}
                      </button>
                    ))}
                  {!!rows.length && (
                    <button type="button" className="analysis-action" data-queue-undo="" onClick={undo}>
                      {t(
                        "撤销最近导入",
                        "Undo last import",
                        "復原最近匯入",
                        "마지막 가져오기 취소",
                        "直前の読込を取り消す",
                      )}{" "}
                      · #{rows.at(-1)?.reply.source}
                    </button>
                  )}
                </>
              )}
              <button
                className="analysis-action"
                type="button"
                data-portable-close=""
                onClick={() => {
                  ask(true);
                  focusWarning();
                }}
              >
                {t("结束核对", "End review", "結束核對", "검토 종료", "照合を終了")}
              </button>
            </div>
          )
        )}
        {undone !== undefined && (
          <p role="status">
            {t("已撤销来源", "Removed source", "已復原來源", "취소한 출처", "取り消した出所")} #{undone}
          </p>
        )}
        {plan.reminders && !closing && !carry && (
          <p role="status" data-reminder-prior="">
            {Object.keys(plan.reminders.notes).length > 0 && (
              <>
                {t("上次优先复查", "Previous priorities", "上次優先複查", "이전 우선 검토", "前回の優先項目")} ·{" "}
                {plan.tasks
                  .filter((task) => plan.reminders?.notes[task.id])
                  .map((t) => "#" + t.line)
                  .join(" · ")}
              </>
            )}
            {!!plan.reminders.changed.length && (
              <>
                {" "}
                {t(
                  "已隔离改题",
                  "Changed tasks isolated",
                  "已隔離已改題目",
                  "변경 문항 분리",
                  "変更した課題を除外",
                )} · {plan.reminders.changed.map((n) => "#" + n).join(" · ")}
              </>
            )}
          </p>
        )}
        {input && (
          <div className={css.panel} ref={entry} hidden={closing} tabIndex={-1}>
            {open &&
              (queue ? (
                <ReplyQueue plan={plan} side={input} accept={accept} last={rows.at(-1)?.reply.source ?? 0} />
              ) : (
                <PortableResponses plan={plan} side={input} accept={accept} />
              ))}
            {error && (
              <p role="alert">
                {error === "limit"
                  ? t(
                      "最多保留 256 条、2 MiB。原记录仍保留，请分批核对。",
                      "Retain up to 256 replies or 2 MiB. Previous records are safe. Review smaller batches.",
                      "最多保留 256 筆、2 MiB。原紀錄仍保留，請分批核對。",
                      "최대 256건, 2 MiB입니다. 기존 기록은 유지됩니다. 나누어 검토하세요.",
                      "上限は256件、2 MiBです。既存の記録を保持しました。分けて照合してください。",
                    )
                  : t(
                      "请检查题号和轮次。",
                      "Check task IDs and rounds.",
                      "請檢查題號和輪次。",
                      "문항 ID와 회차를 확인하세요.",
                      "課題 ID と回数を確認してください。",
                    )}
              </p>
            )}
          </div>
        )}
        {carry && open && <CarryTasks current={current} plan={plan} ids={carry} leave={leave} cancel={back} />}
        <div hidden={!!input || !!carry || closing}>
          <PortableScope
            plan={plan}
            rows={rows}
            active={scope}
            lock={lock}
            epoch={handoff}
            visible={open && !input && !carry && !closing && !masked}
            accept={(side, stage) => append(side, stage, true)}
          />
          {open && (
            <PortableReminders
              rows={rows}
              lifecycle={lifecycle}
              setLifecycle={setLifecycle}
              plan={plan}
              notes={notes}
              trials={trials}
              pending={rows.length ? unresolved : []}
              update={writeNotes}
              reset={() => {
                change({});
                advance((v) => v + 1);
              }}
              saved={() =>
                remember(
                  JSON.stringify([
                    notes,
                    Object.fromEntries(Object.entries(trials).filter(([id]) => Object.hasOwn(notes, id))),
                    lifecycle,
                  ]),
                )
              }
            />
          )}
        </div>
        {!!rows.length && (
          <div ref={results} tabIndex={-1} data-portable-results="" hidden={!!carry || closing}>
            <PortableScores
              key={rows.length + "-" + trialKey}
              rows={rows}
              picker={scorePicker}
              jump={jump}
              summary={summary}
              included={included}
              plan={plan}
              suggestions={trials}
              onTrial={trial}
            />
            <div hidden={!!input}>
              <PortableIdentity
                key={handoff}
                plan={plan}
                rows={rows}
                jump={(index) => {
                  selectReply({ index });
                  focusScore();
                }}
                clear={() => {
                  clearHandoff((n) => n + 1);
                  restoreFocus();
                }}
              />
            </div>
            {!input && (
              <PortableHistory
                key={rows.length}
                plan={plan}
                rows={rows}
                bringBack={select}
                renderBatch={(budget) =>
                  !scope && <RetryFiles key={JSON.stringify(budget)} budget={budget} plan={plan} />
                }
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
