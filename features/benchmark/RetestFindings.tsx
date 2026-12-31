import { useState } from "react";
import {
  changedPaths,
  retestOrder,
  retestView,
  type Outcome,
  type RetestResult,
  type RetestSide,
} from "./sparse-retest";
import { displayLocalPath, type SourceSpan } from "./personal-json-document";
import { useReplayText } from "./useReplayText";
import pane from "./DeviceInsight.module.css";
import css from "./SwitchReplayReview.module.css";
import layout from "./PersonalJsonCheck.module.css";

type Props = {
  result: RetestResult;
  jump: (side: RetestSide, span?: SourceSpan) => void;
  narrow: () => void;
  save: () => void;
};
type Filter = "all" | Outcome;

export function RetestFindings({ result, jump, narrow, save }: Props) {
  const { t, describe, groups } = useReplayText();
  const [filter, select] = useState<Filter>("all"),
    [index, move] = useState(0);
  const { summary: s } = result;
  const names = {
    incomplete: t("补测不全", "Retest incomplete", "補測不全", "재검사 부족", "再検査不足"),
    history: t("缺历史判定", "History missing", "缺歷史判定", "이전 판정 없음", "過去の判定なし"),
    unstable: groups.unstable,
    regressed: t("再次未过", "Regressed", "再次未過", "재실패", "再び不合格"),
    repeated: groups.persistent,
    fixed: t("本次转好", "Now passing", "本次轉好", "이번 통과", "今回合格"),
    held: groups.passed,
  };
  const rows = retestView(result, filter),
    row = rows[index];
  const changes = changedPaths(row.before.sides.C, row.candidate);
  const labels = {
    both: t("两次都有", "Both times", "兩次都有", "두 번 모두", "両方"),
    previous: t("仅上次", "Previous only", "僅上次", "이전만", "前回のみ"),
    current: t("仅本次", "This time only", "僅本次", "이번만", "今回のみ"),
  };
  return (
    <div className={css.root}>
      <strong>{t("候选补测", "Candidate retest", "候選補測", "후보 재검사", "候補の再検査")} · C → C′</strong>
      <p>
        {t(
          "只统计所选题。缺少有效回答或基准判定变化时，暂不判断修复。一次转好仍需复核。",
          "Selected tasks only. Missing grades or baseline flips block a fix claim. Recheck a single improvement.",
          "僅統計所選題。缺少有效回答或基準判定變化時，暫不判斷修復。一次轉好仍需複核。",
          "선택 문항만 집계합니다. 응답이 부족하거나 기준 판정이 달라지면 개선 판정을 보류합니다. 한 번의 개선은 재확인이 필요합니다.",
          "選択した課題のみ集計します。判定不足や基準の変動があれば改善を判定しません。一度の改善は再確認が必要です。",
        )}
      </p>
      <div className={layout.scores + " " + css.retestTotals}>
        <div>
          {t("已选题目", "Selected", "已選題目", "선택 문항", "選択した課題")}
          <strong>{s.selected}</strong>
        </div>
        {retestOrder.map((key) => (
          <div key={key}>
            {names[key]}
            <strong data-retest-group={key}>{s.groups[key]}</strong>
          </div>
        ))}
      </div>
      <div className={pane.box}>
        <label>
          {t("查看结果", "View results", "查看結果", "결과 보기", "結果を表示")}
          <select
            value={filter}
            data-retest-filter=""
            onChange={(e) => {
              select(e.target.value as Filter);
              move(0);
            }}
          >
            <option value="all">
              {groups.all} · {s.selected}
            </option>
            {retestOrder
              .filter((key) => s.groups[key])
              .map((key) => (
                <option key={key} value={key}>
                  {names[key]} · {s.groups[key]}
                </option>
              ))}
          </select>
        </label>
        <label>
          {t("原始行", "Reference line", "原始行", "정답 행", "元の行")}
          <select data-retest-line="" value={index} onChange={(e) => move(Number(e.target.value))}>
            {rows.map((r, i) => (
              <option key={r.line} value={i}>
                #{r.line} · {i + 1}/{rows.length}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className={css.round} data-retest-row={row.line}>
        <strong role="status">
          #{row.line} · {groups[row.before.group]} → {names[row.group]}
        </strong>
        {(["baseline", "candidate"] as const).map((side) => {
          const reply = row[side];
          const [old, current] = side === "baseline" ? ["B′", "B″"] : ["C", "C′"];
          const previous = side === "baseline" ? row.before.sides.repeat : row.before.sides.C;
          return (
            <div key={side} className={css.side}>
              <span>
                {side === "baseline" && <>B · {describe(row.before.sides.B)} → </>}
                {old} · {describe(previous)} → {current} · {describe(reply)}
              </span>
              <button
                className="analysis-action"
                type="button"
                data-retest-source={side}
                onClick={() => jump(side, reply.observed)}
              >
                {t("定位", "Locate", "定位", "위치 보기", "移動")} {current}{" "}
                {reply.observed && "#" + reply.observed.line}
              </button>
            </div>
          );
        })}
        {changes && Object.values(changes).some((paths) => paths.length > 0) && (
          <details data-retest-paths="" key={row.line}>
            <summary>
              {t("候选错误字段", "Candidate failure paths", "候選錯誤欄位", "후보 오류 필드", "候補のエラー項目")}
            </summary>
            {(["both", "previous", "current"] as const).map(
              (kind) =>
                changes[kind].length > 0 && (
                  <div key={kind} data-retest-path={kind}>
                    <strong>
                      {labels[kind]} · {changes[kind].length}
                    </strong>
                    {changes[kind].map((path) => (
                      <div key={path}>
                        <code className={layout.path} dir="ltr">
                          {displayLocalPath(path)}
                        </code>
                      </div>
                    ))}
                  </div>
                ),
            )}
            <p>
              {t(
                "父级结构变化也会让路径消失。",
                "A parent change can hide a path.",
                "上層結構變化也會隱藏路徑。",
                "상위 구조 변경으로 경로가 숨겨질 수 있습니다.",
                "親構造の変化でパスが消えることもあります。",
              )}
            </p>
          </details>
        )}
      </div>
      <p data-retest-budget="">
        {t("只重跑待查题", "Rerun unresolved tasks", "只重跑待查題", "미해결 문항만 재실행", "未解決のみ再実行")} ·{" "}
        {s.pending} × 2 = {s.requests}{" "}
        {t(
          "次请求。比全量少",
          "requests. Saved vs. all",
          "次請求。比全量少",
          "회 요청 · 전체 대비 절약",
          "件のリクエスト。全体との差",
        )}{" "}
        {s.saved}
      </p>
      <div className={pane.flex}>
        <button type="button" className="analysis-action" data-retest-counts="" onClick={save}>
          {t(
            "只导出补测计数",
            "Export retest counts only",
            "僅匯出補測計數",
            "재검사 집계만 내보내기",
            "再検査の件数のみ出力",
          )}
        </button>
        {s.pending > 0 && s.pending < s.selected && (
          <button type="button" className="analysis-action" data-retest-narrow="" onClick={narrow}>
            {t(
              "清空补测，仅选待查题",
              "Clear retest and select unresolved tasks",
              "清空補測，僅選待查題",
              "재검사 지우고 미해결 문항 선택",
              "再検査を消去して未解決のみ選択",
            )}
          </button>
        )}
      </div>
    </div>
  );
}
