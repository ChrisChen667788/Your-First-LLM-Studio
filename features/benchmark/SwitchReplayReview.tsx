"use client";

import { useState } from "react";
import type { SourceSpan } from "./personal-json-document";
import { useReplayText } from "./useReplayText";
import {
  replayOrder,
  replayArms,
  riskLines,
  replayView,
  type ReplayGroup,
  type ReplayArm,
  type SwitchReplayResult,
} from "./switch-replay";
import type { BatchProblem } from "./personal-json-batch";
import { ReplaySelection } from "./ReplaySelection";
import layout from "./PersonalJsonCheck.module.css";
import pane from "./DeviceInsight.module.css";
import css from "./SwitchReplayReview.module.css";

type Filter = ReplayGroup | "all";
type Props = {
  review: SwitchReplayResult;
  notices: Record<BatchProblem, string>;
  locate: (side: ReplayArm | "expected", span: SourceSpan) => void;
};
const arms = { A: "A", B: "B", repeat: "B′", C: "C" };
const signs = ["identical", "different", "flipped", "unknown"] as const;

export function SwitchReplayReview({ review, notices, locate }: Props) {
  const { t, groups, bridge, describe } = useReplayText();
  const [filter, select] = useState<Filter>("all");
  const [index, move] = useState(0);
  const rows = replayView(review, filter);
  const row = rows[index];
  const { summary } = review;
  const count = summary.groups;
  const risk = riskLines(review);
  const paired = t("有效配对", "Comparable", "有效配對", "비교 가능", "比較可能");
  const gained = t("未过 → 通过", "Fail → pass", "未過 → 通過", "실패 → 통과", "不合格 → 合格");
  const lost = t("通过 → 未过", "Pass → fail", "通過 → 未過", "통과 → 실패", "合格 → 不合格");
  const name = t("原始期望行", "Reference line", "原始預期行", "정답 행", "正解行");
  return (
    <div className={layout.results + " " + css.root}>
      <div role="status" className={layout.scores+" "+css.totals}>
        {(["recovery", "persistent", "relapse", "regression", "unstable", "gap"] as const).map((g) => (
          <div key={g}>
            {groups[g]}
            <strong data-replay-group={g}>{count[g]}</strong>
          </div>
        ))}
      </div>
      <strong>
        {t(
          "逐轮原始计数，含基准波动",
          "Raw counts per round, including baseline changes",
          "逐輪原始計數，含基準波動",
          "회차별 원 집계 · 기준 변동 포함",
          "各回の集計、基準の変動を含む",
        )}
      </strong>
      <div className={css.rounds}>
        {(["first", "next"] as const).map((k) => {
          const delta = summary[k];
          return (
            <div key={k} className={css.round} data-replay-round={k}>
              <strong>{k === "first" ? "A → B" : "B′ → C"}</strong>
              <span>
                {paired} · {summary.expected - delta.gap} / {summary.expected}
              </span>
              <span>
                {gained} · {delta.recovery}
              </span>
              <span>
                {lost} · {delta.regression}
              </span>
            </div>
          );
        })}
      </div>
      <div>
        <strong>B → B′</strong>
        <div className={css.facts}>
          {signs.map((k) => (
            <span key={k}>
              {bridge[k]} · {summary.bridge[k]}
            </span>
          ))}
        </div>
        <p>
          {t(
            "仅当两轮 B 的判定一致时，才把 C 的变化计入旧错恢复或新增失败。未核验模型身份，原答相同也可能来自同一文件。",
            "Only changes against a consistent B grade count as fixes or new failures. Model identity is unverified. Identical replies may come from one file.",
            "兩輪 B 判定一致時才將 C 的變化計為舊錯恢復或新增失敗。模型身分未核實，相同回答也可能來自同一檔案。",
            "두 B의 판정이 같을 때만 C의 변화를 오류 해결이나 새 실패로 집계합니다. 모델은 확인되지 않았으며 같은 파일일 수 있습니다.",
            "B の判定が一致する場合のみ、C の変化を解消または新たな失敗に数えます。モデルの同一性は未確認で、同じ回答は同一ファイルの可能性もあります。",
          )}
        </p>
        {replayArms.some((a) => summary.unpaired[a] > 0) && (
          <p className={layout.fault} data-replay-unpaired="">
            {t("未配对的输出行", "Unpaired output rows", "未配對的輸出行", "미연결 출력 행", "対応のない出力行")} ·{" "}
            {replayArms.map((a) => arms[a] + " " + summary.unpaired[a]).join(" / ")}
          </p>
        )}
      </div>
      <div className={pane.box}>
        <label>
          {t("按变化筛选", "Filter changes", "按變化篩選", "변화 필터", "変化で絞り込む")}
          <select
            data-replay-filter=""
            value={filter}
            onChange={(e) => {
              move(0);
              select(e.target.value as Filter);
            }}
          >
            <option value="all">
              {groups.all} · {summary.expected}
            </option>
            {replayOrder.map((g) => (
              <option key={g} value={g}>
                {groups[g]} · {count[g]}
              </option>
            ))}
          </select>
        </label>
        <label>
          {name}
          <select
            data-replay-line=""
            value={row ? index : ""}
            disabled={!row}
            onChange={(e) => move(Number(e.target.value))}
          >
            {!row && <option value="">—</option>}
            {rows.map((r, i) => (
              <option key={r.line} value={i}>
                #{r.line} · {groups[r.group]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {row ? (
        <div className={layout.review} data-replay-row={row.line}>
          <div className={pane.flex}>
            <button className="analysis-action" type="button" disabled={index === 0} onClick={() => move(index - 1)}>
              {t("上一题", "Previous", "上一題", "이전", "前へ")}
            </button>
            <span>
              {index + 1} / {rows.length}
            </span>
            <button
              className="analysis-action"
              data-replay-next=""
              type="button"
              disabled={index === rows.length - 1}
              onClick={() => move(index + 1)}
            >
              {t("下一题", "Next", "下一題", "다음", "次へ")}
            </button>
          </div>
          <p aria-live="polite">
            <strong>
              #{row.line} · {groups[row.group]}
            </strong>{" "}
            · B → B′ · {bridge[row.stability]}
          </p>
          <button type="button" className="analysis-action" onClick={() => locate("expected", row.expected)}>
            {name} #{row.line}
          </button>
          {replayArms.map((a) => {
            const r = row.sides[a],
              span = r.observed;
            return (
              <div className={css.side} key={a} data-replay-grade={a}>
                <span>
                  <strong>{arms[a]}</strong> · {describe(r)}
                </span>
                {span && (
                  <button
                    type="button"
                    className="analysis-action"
                    data-replay-source={a}
                    onClick={() => locate(a, span)}
                  >
                    {t("定位", "Locate", "定位", "이동", "移動")} {arms[a]} #{span.line}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <p role="status">
          {t(
            "没有符合条件的题。",
            "No matching tasks.",
            "沒有符合條件的題。",
            "일치하는 문항이 없습니다.",
            "該当する課題はありません。",
          )}
        </p>
      )}
      <ReplaySelection review={review} notices={notices} risk={risk} active={row?.line} />
    </div>
  );
}
