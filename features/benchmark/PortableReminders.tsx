import { useMemo, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useFocusAfterAction } from "./useFocusAfterAction";
import { saveLocal } from "./PortableQueue";
import {
  reminderFile,
  reasonKinds,
  type ReturningPlan,
  type Notes,
  type Trials,
  type Lifecycle,
} from "./portable-reminders";
import { changeReview, emptyReview, orderReview, reviewItems } from "./portable-lifecycle";
import type { PortableObservation } from "./portable-types";
import { PortableLifecycle } from "./PortableLifecycle";
import css from "./PortableReview.module.css";

type Props = {
  plan: ReturningPlan;
  notes: Notes;
  trials: Trials;
  lifecycle: Lifecycle;
  setLifecycle: (value: Lifecycle) => void;
  rows: readonly PortableObservation[];
  pending: string[];
  update: (value: Notes) => void;
  reset: () => void;
  saved: () => void;
};
export function PortableReminders({
  plan,
  notes,
  trials,
  lifecycle,
  setLifecycle,
  rows,
  pending,
  update,
  reset,
  saved,
}: Props) {
  const t = useInterfaceText();
  const [permission, allowFor] = useState<string>(),
    [busy, wait] = useState(false),
    [status, report] = useState<"ok" | "failed">();
  const box = useRef<HTMLInputElement>(null);
  const focusBox = useFocusAfterAction(box);
  const selection = Object.keys(notes);
  const items = useMemo(() => reviewItems(plan, lifecycle, rows), [plan, lifecycle, rows]);
  const tasks = orderReview(items, plan, pending);
  function editLifecycle(next: Lifecycle) {
    consent(false);
    report(undefined);
    setLifecycle(next);
  }
  const labels = {
    format: t("格式", "Format", "格式", "형식", "書式"),
    value: t("字段值", "Field value", "欄位值", "필드 값", "項目の値"),
    missing: t("缺答", "Missing reply", "缺答", "답변 누락", "未回答"),
    history: t("历史或配置", "History or settings", "歷史或設定", "기록 또는 설정", "履歴または設定"),
    fence: t("去围栏", "Remove fence", "去圍欄", "코드 블록 제거", "コード枠を削除"),
    order: t("键序", "Key order", "鍵序", "키 순서", "キー順"),
    extras: t("额外项", "Extra keys", "額外項", "추가 키", "余分なキー"),
  };
  const fingerprint = JSON.stringify([notes, trials, lifecycle]);
  const allow = permission === fingerprint;
  // Changing a trial invalidates consent even if the same choices are later restored.
  if (permission !== undefined && !allow) {
    allowFor(undefined);
  }
  function consent(value: boolean) {
    allowFor(value ? fingerprint : undefined);
  }
  const attempted = Object.keys(trials).filter((id) => trials[id].length);
  async function download() {
    if (!selection.length || !allow || busy) return;
    const ref = box.current;
    consent(false);
    wait(true);
    try {
      const data = await reminderFile(plan, notes, trials, lifecycle);
      if (!ref || ref !== box.current) return;
      saveLocal(data, "review-list.json");
      saved();
      report("ok");
    } catch {
      report("failed");
    } finally {
      wait(false);
      if (ref && ref === box.current) focusBox();
    }
  }
  return (
    <details
      className={css.panel}
      data-reminders=""
      onToggle={(e) => {
        if (e.currentTarget === e.target && !e.currentTarget.open) consent(false);
      }}
    >
      <summary>
        {t(
          "下次换模的复查清单",
          "Checklist for the next model",
          "下次換模的複查清單",
          "다음 모델 검토 목록",
          "次のモデル用チェックリスト",
        )}{" "}
        · {selection.length}/{tasks.length}
      </summary>
      <p>
        {t(
          "选一个原因来保留该题。清单只含题号、校验摘要、原因、试算方式及所选复查状态和轮次，不含原答或分数。",
          "Choose a reason to keep a task. The list stores positions, fingerprints, reasons, trials, review flags and recorded rounds. No answers or scores.",
          "選擇原因以保留題目。清單只含序號、核對摘要、原因、試算方式及所選複查狀態和輪次，不含原答或分數。",
          "사유를 고르면 순번, 검증용 지문, 사유, 시험 방법, 검토 상태와 기록한 회차만 저장합니다. 원문과 점수는 제외됩니다.",
          "理由を選ぶと、番号、照合用の指紋、理由、試した方法、確認状況と記録した回だけを保存します。元の回答や点数は含みません。",
        )}
      </p>
      <p>
        {t(
          "与本地答案文件一同打开。下次仍按原规则评分，试算需逐题确认。",
          "Reopen with the local key. Original scoring stays in effect. Confirm each trial separately.",
          "與本機答案檔一起開啟。沿用原規則，逐題確認試算。",
          "정답 파일과 함께 여세요. 기존 기준으로 채점하며 시험 적용은 문항별로 확인합니다.",
          "正解ファイルと一緒に開きます。元の採点基準を維持し、試算は課題ごとに確認します。",
        )}
      </p>
      {!!selection.length && (
        <p className={css.note}>
          {t(
            "暂缓和归档只调整清单。要记录 B 通过，须原答通过、上下文可核对、模型和运行及响应编号齐全，且未复用缓存。",
            "Deferring and archiving only affect the list. To record a B pass, the original answer must pass with valid history, model, run and response IDs, and a cache miss.",
            "暫緩和封存只調整清單。記錄 B 通過須原答通過、上下文可核對、模型和執行及回應編號齊全，且未使用快取。",
            "보류와 보관은 목록에만 적용됩니다. B 통과를 기록하려면 원문이 통과하고 대화 기록, 모델, 실행 및 응답 ID와 캐시 미사용이 확인되어야 합니다.",
            "保留とアーカイブはリストだけに反映されます。B の合格記録には、元回答の合格、有効な履歴、モデル名、実行・応答 ID とキャッシュ未使用の確認が必要です。",
          )}
        </p>
      )}
      {tasks.map((item) => {
        const task = item.task;
        return (
          <div key={task.id} className={css.reminder} data-reminder-row={task.line}>
            <div>
              <strong>#{task.line}</strong>{" "}
              {item.changed
                ? t("规则已变", "Rules changed", "規則已變", "기준 변경", "基準変更")
                : plan.reminders?.notes[task.id]
                  ? t("上次标记", "Prior flag", "上次標記", "이전 표시", "前回の印")
                  : pending.includes(task.id)
                    ? t("待查", "Review", "待查", "검토", "要確認")
                    : ""}
            </div>
            <span>
              {task.rule.fields.length} ·{" "}
              {task.draft.exact
                ? t("严格字段", "Exact keys", "嚴格欄位", "키 일치", "キー完全一致")
                : t("允许额外项", "Extra keys allowed", "允許額外項", "추가 키 허용", "追加キー可")}
            </span>
            <span>
              {task.draft.critical
                ? t("必须答对", "Required", "必須答對", "정답 필수", "必須")
                : t("普通题", "Standard", "一般題", "일반", "通常")}
            </span>
            <label>
              {t("复查原因", "Reason", "複查原因", "검토 이유", "確認理由")} #{task.line}
              <select
                data-reminder-reason={task.line}
                value={notes[task.id] ?? ""}
                disabled={busy}
                onChange={(e) => {
                  const kind = reasonKinds.find((k) => k === e.target.value);
                  const next = { ...notes };
                  if (kind) next[task.id] = kind;
                  else {
                    delete next[task.id];
                    editLifecycle(changeReview(lifecycle, task.id, emptyReview));
                  }
                  report(undefined);
                  consent(false);
                  update(next);
                }}
              >
                <option value="">{t("不提醒", "No reminder", "不提醒", "알림 없음", "通知なし")}</option>
                {reasonKinds.map((reason) => (
                  <option key={reason} value={reason}>
                    {labels[reason]}
                  </option>
                ))}
              </select>
            </label>
            {!!trials[task.id]?.length && !notes[task.id] && (
              <p>
                {t(
                  "选一个原因才能保存这项试算。",
                  "Choose a reason to save this trial.",
                  "請先選擇原因以儲存此試算。",
                  "이 시험을 저장하려면 사유를 선택하세요.",
                  "試算を保存するには理由を選んでください。",
                )}
              </p>
            )}
            {!!trials[task.id]?.length && (
              <p>{trials[task.id].map((k) => labels[k as "fence" | "order" | "extras"]).join(" · ")}</p>
            )}
            {!!notes[task.id] && (
              <PortableLifecycle
                item={item}
                busy={busy}
                change={(state) => editLifecycle(changeReview(lifecycle, task.id, state))}
              />
            )}
          </div>
        );
      })}
      {!!attempted.length && (
        <button
          className="analysis-action"
          type="button"
          data-reminder-clear=""
          disabled={busy}
          onClick={() => {
            consent(false);
            report(undefined);
            reset();
          }}
        >
          {t(
            "清除全部试算选择",
            "Clear all trial choices",
            "清除全部試算選擇",
            "모든 시험 선택 지우기",
            "すべての試算選択を消去",
          )}
        </button>
      )}
      <label className={css.confirm}>
        <input
          key={fingerprint}
          ref={box}
          type="checkbox"
          data-reminder-allow=""
          checked={allow}
          disabled={busy || !selection.length}
          onChange={(e) => consent(e.target.checked)}
        />
        {t(
          "保存所选提醒，仅供个人使用",
          "Save selected reminders for private use",
          "儲存已選提醒，僅供個人使用",
          "선택한 알림을 개인용으로 저장",
          "選択した項目を個人用に保存",
        )}
      </label>
      <button
        type="button"
        className="analysis-action"
        disabled={!allow || busy || !selection.length}
        data-reminder-save=""
        onClick={download}
      >
        {t("保存清单", "Save checklist", "儲存清單", "목록 저장", "リストを保存")} · {selection.length}
      </button>
      {status && (
        <p role="status">
          {status === "ok"
            ? t(
                "已请求下载，请确认文件已保存。",
                "Download requested. Check the saved file.",
                "已要求下載，請確認儲存。",
                "다운로드한 파일을 확인하세요.",
                "保存先をご確認ください。",
              )
            : t(
                "无法下载，请重试。",
                "Download failed. Try again.",
                "無法下載，請重試。",
                "다시 시도하세요.",
                "もう一度お試しください。",
              )}
        </p>
      )}
    </details>
  );
}
