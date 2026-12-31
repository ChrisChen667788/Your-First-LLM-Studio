"use client";
import { useState, useRef } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { PortableBaseline } from "./PortableBaseline";
import { PortableConsistency } from "./PortableConsistency";
import { PortableImpact } from "./PortableImpact";
import { scopeText } from "./portable-scope-text";
import { useFocusAfterAction } from "./useFocusAfterAction";
import { proposeSelection } from "./portable-selection";
import type { ScoredReply } from "./portable-review";
import type { PortablePlan, PortableSide } from "./portable-types";
import css from "./PortableReview.module.css";

type Props = {
  plan: PortablePlan;
  rows: ScoredReply[];
  selected: number[];
  side: PortableSide | "both";
  limit: number;
  locked: boolean;
  onApply: (lines?: number[]) => void;
  manual?: number[];
};
type State = {
  lines: number[];
  prior?: number[];
  rows: ScoredReply[];
  trigger: HTMLElement | null;
  manual?: number[];
  applied: boolean;
};
const numbered = (a: number[]) => a.map((n) => "#" + n).join(" · ") || "—";
const action = "analysis-action";

export function PortableDecision({ plan, rows, selected, manual, side, limit, locked, onApply }: Props) {
  const t = useInterfaceText(),
    c = scopeText(t);
  const [state, save] = useState<State>(),
    [merge, combine] = useState(false),
    [mounted, mount] = useState(false);
  const panel = useRef<HTMLDetailsElement>(null),
    stage = useRef<HTMLDivElement>(null),
    back = useRef<HTMLElement | null>(null);
  const focus = useFocusAfterAction(stage),
    restore = useFocusAfterAction(back);
  const preview = state && !locked && state.manual === manual && state.rows === rows ? state : undefined;
  if (state && !preview) save(undefined);
  function suggest(lines: number[]) {
    if (locked || !proposeSelection(plan, selected, lines, false, side, limit)) return;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    combine(false);
    save({ lines, manual, prior: manual, rows, trigger, applied: false });
    focus();
  }
  function exit() {
    if (!preview || locked) return;
    if (preview.applied) onApply(preview.prior);
    back.current =
      preview.trigger?.isConnected && panel.current?.contains(preview.trigger)
        ? preview.trigger
        : (panel.current?.querySelector("summary") ?? null);
    save(undefined);
    restore();
  }
  const trial = preview && proposeSelection(plan, selected, preview.lines, merge, side, limit);
  const common = { plan, rows, locked, onPick: suggest };
  return (
    <details
      className={css.panel}
      data-decision=""
      ref={panel}
      onToggle={(e) => {
        if (e.target === e.currentTarget && e.currentTarget.open) mount(true);
      }}
    >
      <summary>
        {t("换模前复核", "Review before switching", "換模前複核", "모델 교체 전 검토", "モデル変更前の確認")}
      </summary>
      {mounted && (
        <>
          <p className={css.note}>
            {locked
              ? c.active
              : t(
                  "先看上次基准与关键题，再决定补测范围。这里只做本地核对。",
                  "Review your baseline and decisive tasks before choosing a retest. Local checks only.",
                  "先看上次基準與關鍵題，再選補測範圍。僅在本機核對。",
                  "기준과 주요 문항을 로컬에서 검토한 뒤 재검사 범위를 선택하세요.",
                  "前回の基準と重要な課題を端末で確認し、再テスト範囲を決めます。",
                )}
          </p>
          <PortableBaseline {...common} />
          <PortableImpact {...common} />
          <PortableConsistency {...common} />
        </>
      )}
      {preview && trial && (
        <div ref={stage} className={css.card} tabIndex={-1} data-decision-preview="">
          <strong>
            {c.title} · {numbered(trial.lines)}
          </strong>
          {!preview.applied && (
            <>
              <label className={css.confirm}>
                <input
                  type="checkbox"
                  data-decision-merge=""
                  checked={merge}
                  onChange={(e) => combine(e.currentTarget.checked)}
                />
                {t(
                  "保留当前选择，一并复查",
                  "Include current selection",
                  "保留目前選擇，一併複查",
                  "기존 선택 포함",
                  "現在の選択も含める",
                )}
              </label>
              <p>
                ＋ {numbered(trial.added)}
                <br />− {numbered(trial.removed)}
              </p>
            </>
          )}
          <p aria-live="polite" data-decision-total="">
            {!preview.applied && trial.previous.total + " → "}A × {trial.budget.A.length} + B × {trial.budget.B.length}{" "}
            = {trial.budget.total} {c.cost}
          </p>
          {!!trial.excess && (
            <p role="alert">
              {c.over} · {trial.excess}
            </p>
          )}
          <div className={css.actions}>
            {!preview.applied && (
              <button
                type="button"
                data-decision-apply=""
                disabled={!!trial.excess}
                className={action}
                onClick={() => {
                  onApply(trial.lines);
                  save({ ...preview, applied: true, manual: trial.lines, lines: trial.lines });
                  focus();
                }}
              >
                {t("应用选题", "Apply selection", "套用選擇", "선택 적용", "選択を適用")}
              </button>
            )}
            <button type="button" data-decision-undo="" className={action} onClick={exit}>
              {preview.applied
                ? t("撤销选题", "Undo selection", "復原選題", "선택 취소", "選択を戻す")
                : t("取消", "Cancel", "取消", "취소", "キャンセル")}
            </button>
          </div>
        </div>
      )}
    </details>
  );
}
