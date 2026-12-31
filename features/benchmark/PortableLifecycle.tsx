import { useRef } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useFocusAfterAction } from "./useFocusAfterAction";
import type { reviewItems, ReviewState } from "./portable-lifecycle";
import css from "./PortableReview.module.css";

type Props = {
  item: ReturnType<typeof reviewItems>[number];
  busy: boolean;
  change: (value: ReviewState) => void;
};

export function PortableLifecycle({ item, busy, change }: Props) {
  const t = useInterfaceText();
  const { task, state, recurred, eligible } = item;
  const archive = useRef<HTMLButtonElement>(null);
  const defer = useRef<HTMLButtonElement>(null);
  const keep = useRef<HTMLInputElement>(null);
  const focusArchive = useFocusAfterAction(archive);
  const focusDefer = useFocusAfterAction(defer);
  const focusKeep = useFocusAfterAction(keep);
  const solved = state.resolved !== null;
  const n = task.line;
  return (
    <div
      role="group"
      aria-label={t("复查状态", "Review status", "複查狀態", "검토 상태", "確認状況") + " #" + n}
      style={{ flex: "1 1 100%", minWidth: 0 }}
    >
      <div role="status" data-life-status={n}>
        {recurred && (
          <strong data-life-recurred={n}>
            {t(
              "候选 B 再次答错",
              "Candidate B failed again",
              "候選 B 再次答錯",
              "후보 B 재실패",
              "候補 B が再び不合格",
            )}{" "}
            ·{" "}
          </strong>
        )}
        {state.archived
          ? t("已归档", "Archived", "已封存", "보관됨", "アーカイブ済み")
          : state.deferred
            ? t("已暂缓", "Deferred", "已暫緩", "보류 중", "保留中")
            : state.keep
              ? t("长期保留", "Keep for future checks", "長期保留", "계속 유지", "継続して確認")
              : t("跟踪中", "Tracking", "追蹤中", "추적 중", "追跡中")}
        {solved && (
          <span data-life-record={n}>
            {" "}
            ·{" "}
            {t(
              "已记录 B 通过轮次",
              "Recorded B pass, round",
              "已記錄 B 通過輪次",
              "기록된 B 통과 회차",
              "記録した B の合格回",
            )}{" "}
            {state.resolved}
          </span>
        )}
      </div>
      {!state.archived && task.draft.critical && (
        <label className={css.confirm}>
          <input
            type="checkbox"
            ref={keep}
            data-life-keep={n}
            disabled={busy}
            checked={state.keep}
            onChange={(e) => {
              change({ ...state, keep: e.target.checked });
              focusKeep();
            }}
          />
          {t(
            "每次换模都保留这道必答题",
            "Keep this required task for every switch",
            "每次換模都保留這道必答題",
            "모델을 바꿀 때마다 이 필수 문항 유지",
            "モデルを替えてもこの必須課題を残す",
          )}
        </label>
      )}
      <div className={css.actions}>
        {!state.archived && (
          <>
            <button
              type="button"
              className="analysis-action"
              ref={defer}
              data-life-defer={n}
              disabled={busy}
              onClick={() => {
                change({ ...state, deferred: !state.deferred });
                focusDefer();
              }}
            >
              {state.deferred
                ? t("恢复复查", "Resume review", "繼續複查", "검토 재개", "確認を再開")
                : t("暂缓", "Defer", "暫緩", "보류", "保留")}
            </button>
            <button
              type="button"
              className="analysis-action"
              data-life-resolve={n}
              disabled={busy || eligible === undefined || state.resolved === eligible}
              onClick={() => {
                if (eligible !== undefined) {
                  change({ ...state, resolved: eligible, deferred: false });
                  focusDefer();
                }
              }}
            >
              {t("记录 B 通过轮次", "Record B pass", "記錄 B 通過輪次", "B 통과 회차 기록", "B の合格回を記録")}
              {eligible !== undefined && " · " + eligible}
            </button>
            {solved && (
              <button
                type="button"
                className="analysis-action"
                data-life-forget={n}
                disabled={busy}
                onClick={() => {
                  change({ ...state, resolved: null });
                  focusDefer();
                }}
              >
                {t("清除通过标记", "Clear pass note", "清除通過標記", "통과 표시 지우기", "合格記録を消す")}
              </button>
            )}
          </>
        )}
        <button
          type="button"
          className="analysis-action"
          ref={archive}
          data-life-archive={n}
          disabled={busy}
          onClick={() => {
            change({ ...state, archived: !state.archived });
            focusArchive();
          }}
        >
          {state.archived
            ? t("撤销归档", "Undo archive", "取消封存", "보관 취소", "アーカイブ解除")
            : t("归档", "Archive", "封存", "보관", "アーカイブ")}
        </button>
      </div>
    </div>
  );
}
