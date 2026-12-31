"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { PortableObservation, PortablePlan, PortableSide } from "./portable-types";
import {
  assessHistory,
  budgetModes,
  historyBudget,
  type BudgetMode,
  type HistoryRound,
  type HistorySlot,
} from "./portable-history";
import { portableHistoryText } from "./portable-history-text";
import css from "./SwitchReplayReview.module.css";
import pane from "./DeviceInsight.module.css";
import layout from "./PersonalJsonCheck.module.css";

import { ContextReview, SavedWait } from "./PortableContext";

type Props = {
  renderBatch?: (budget: ReturnType<typeof historyBudget>) => ReactNode;
  plan: PortablePlan;
  rows: PortableObservation[];
  bringBack: (ids: string[]) => void;
};
const sides = ["A", "B"] as const;

function Attempts({ slot, side }: { slot: HistorySlot; side: PortableSide }) {
  const t = useInterfaceText(),
    labels = portableHistoryText(t);
  return (
    <div className={css.round}>
      <strong>
        {side} · {slot.entries.length} {t("条记录", "records", "筆紀錄", "건", "件")}
      </strong>
      {slot.entries.length === 0 && (
        <span>{t("未收到回答", "No answer received", "未收到回答", "응답 없음", "回答なし")}</span>
      )}
      {slot.entries.map(({ observation, conflict, duplicate, sameText }, i) => {
        const { reply: r, verdict } = observation;
        return (
          <div key={i} data-history-entry={side}>
            <span data-history-source="">
              {r.source != null && (
                <>
                  {t("文件", "File", "檔案", "파일", "ファイル")} {r.source} ·{" "}
                </>
              )}
              {t("行", "Line", "行", "줄", "行")} {r.line}
            </span>
            <div className={css.facts}>
              <strong>
                {side} · {i + 1}/{slot.entries.length} ·{" "}
                {r.state === "complete" ? labels.verdict[verdict] : labels.state[r.state]}
              </strong>
              <span>{labels.cache[r.cache]}</span>
              <span>{labels.mode[r.mode]}</span>
            </div>
            <div>
              {r.at ? (
                <bdi>{r.at}</bdi>
              ) : (
                t("完成时间未知", "Time not reported", "完成時間未知", "완료 시각 미상", "完了時刻不明")
              )}
            </div>
            {conflict ? (
              <strong>{t("记录冲突", "Conflicting records", "紀錄衝突", "기록 충돌", "記録が競合")}</strong>
            ) : duplicate ? (
              <strong>
                {t("重复导入，已排除", "Duplicate excluded", "重複匯入，已排除", "중복 기록 제외", "重複を除外")}
              </strong>
            ) : (
              sameText && (
                <span>
                  {t(
                    "与已有回答同文",
                    "Text matches another reply",
                    "與已有回答同文",
                    "기존 응답과 동일한 문구",
                    "他の回答と同じ文章",
                  )}
                </span>
              )
            )}
            <details>
              <summary className="py-2">
                {t("查看来源和原答", "Source and answer", "查看來源與原答", "출처 및 원문", "出所と元の回答")} · {side}{" "}
                {i + 1}/{slot.entries.length}
              </summary>
              <dl>
                {(
                  [
                    [t("答卷行号", "Source line", "答卷行號", "응답 파일 줄", "回答ファイルの行"), r.line],
                    [
                      t("父响应编号", "Parent response", "父回應編號", "상위 응답 ID", "親応答 ID"),
                      r.context?.previous,
                    ],
                    [t("模型", "Model", "模型", "모델", "モデル"), r.model],
                    [t("模板", "Template", "範本", "템플릿", "テンプレート"), r.template],
                    [t("运行编号", "Run ID", "執行編號", "실행 ID", "実行 ID"), r.runId],
                    [t("响应编号", "Response ID", "回應編號", "응답 ID", "応答 ID"), r.responseId],
                  ] as const
                ).map(([key, value]) => (
                  <div key={key}>
                    <dt>{key}</dt>
                    <dd className="m-0">
                      <bdi>{value || "—"}</bdi>
                    </dd>
                  </div>
                ))}
              </dl>
              {r.text && (
                <code dir="auto" className={layout.path}>
                  {r.text}
                </code>
              )}
            </details>
          </div>
        );
      })}
    </div>
  );
}

function RoundReview({ round }: { round: HistoryRound }) {
  const t = useInterfaceText();
  const messages = {
    history: t(
      "前文不同或不完整，无法归因给模型。",
      "Different or incomplete context. Do not attribute this result to the model.",
      "前文不同或不完整，無法歸因給模型。",
      "대화 내역이 다르거나 불완전하여 모델 간 차이를 판단할 수 없습니다.",
      "履歴が異なるか不完全なため、モデルによる差とは判断できません。",
    ),
    conflict: t(
      "同一编号对应的记录冲突。核对来源后重新比较。",
      "Conflicting records. Verify the source before comparing again.",
      "同一編號的紀錄衝突。核對來源後重新比較。",
      "기록이 충돌합니다. 출처를 확인한 뒤 다시 비교하세요.",
      "記録が競合しています。出所を確認して再比較してください。",
    ),
    drift: t(
      "模型、模板或约束已改变。请另开比较，保留原记录。",
      "Model, template or constraint changed. Start a separate comparison.",
      "模型、範本或約束已改變。請另開比較。",
      "모델, 템플릿 또는 제약이 바뀌었습니다. 별도로 비교하세요.",
      "モデル、テンプレートまたは制約が変わりました。別に比較してください。",
    ),
    mode: t(
      "约束不同，仅看单侧结果。",
      "Different constraints. Review each side separately.",
      "約束不同，僅看單側結果。",
      "제약이 달라 각 결과만 확인하세요.",
      "制約が異なるため個別に確認してください。",
    ),
    template: t(
      "模板不同，仅看单侧结果。",
      "Different templates. Review each side separately.",
      "範本不同，僅看單側結果。",
      "템플릿이 달라 각 결과만 확인하세요.",
      "テンプレートが異なるため個別に確認してください。",
    ),
    cache: t(
      "含缓存回答，不能确认重新运行。",
      "Cached answer. A fresh run cannot be confirmed.",
      "含快取回答，無法確認重新執行。",
      "캐시 응답이 있어 재실행을 확인할 수 없습니다.",
      "キャッシュ回答を含むため再実行を確認できません。",
    ),
    missing: t(
      "本轮缺少可判定的回答。",
      "Missing a scorable answer in this round.",
      "本輪缺少可判定的回答。",
      "이 회차에 판정할 응답이 부족합니다.",
      "この回の判定可能な回答が不足しています。",
    ),
    unknown: t(
      "运行或配置记录不全，仅看单侧结果。",
      "Run or settings unverified. Review each side separately.",
      "執行或設定紀錄不全，僅看單側結果。",
      "실행 또는 설정 기록이 부족해 각 결과만 확인하세요.",
      "実行または設定記録が不十分です。個別に確認してください。",
    ),
    comparable: t(
      "两侧记录可配对。",
      "The records can be paired.",
      "兩側紀錄可配對。",
      "두 기록을 짝지을 수 있습니다.",
      "両方の記録を照合できます。",
    ),
  };
  return (
    <>
      <p role="status" data-history-reason={round.reason}>
        {messages[round.reason]}
      </p>
      <div className={css.rounds}>
        {sides.map((side) => (
          <Attempts key={side} slot={round[side]} side={side} />
        ))}
      </div>
    </>
  );
}

export function PortableHistory({ plan, rows, bringBack, renderBatch }: Props) {
  const t = useInterfaceText();
  const history = useMemo(() => assessHistory(plan, rows), [plan, rows]);
  const [mode, choose] = useState<BudgetMode>("gaps");
  const [line, select] = useState<number>();
  const [round, setRound] = useState<number>();
  const { counts, tasks, unresolved } = history;
  const current = tasks.find((item) => item.task.line === line) ?? tasks.find((item) => item.unresolved) ?? tasks[0];
  if (!current) return null;
  const selected = current.rounds.find((r) => r.round === round) ?? current.latest;
  const budget = historyBudget(history, mode);
  const modes = {
    gaps: t("仅补缺答", "Missing sides only", "僅補缺答", "누락된 쪽만", "不足分のみ"),
    A: t("仅补 A", "Missing A only", "僅補 A", "A 누락만", "A の不足分"),
    B: t("仅补 B", "Missing B only", "僅補 B", "B 누락만", "B の不足分"),
    both: t(
      "待查题双侧重跑",
      "Both sides on unresolved tasks",
      "待查題雙側重跑",
      "미해결 문항 양쪽 재실행",
      "要確認の両側を再実行",
    ),
    all: t("全部双侧重跑", "Both sides on all tasks", "全部雙側重跑", "전 문항 양쪽 재실행", "すべて両側で再実行"),
  };
  return (
    <div className={css.root + " " + layout.root} data-portable-history="">
      <strong>
        {t("核对运行与补测", "Run and retry review", "核對執行與補測", "실행 및 재검사 확인", "実行と再検査の確認")}
      </strong>
      <div className={layout.scores + " " + css.retestTotals}>
        <div>
          {t("有配对记录", "Paired tasks", "有配對紀錄", "짝이 맞는 문항", "照合済みの課題")}
          <strong data-history-covered="">
            {counts.covered}/{counts.tasks}
          </strong>
        </div>
        <div>
          {t("至少两轮配对", "Paired twice or more", "至少兩輪配對", "두 회 이상 짝이 맞음", "2 回以上照合")}
          <strong data-history-repeated="">{counts.repeated}</strong>
        </div>
        <div>
          {t("重复记录", "Duplicates", "重複紀錄", "중복 기록", "重複記録")}
          <strong data-history-duplicates="">{counts.duplicates}</strong>
        </div>
        <div>
          {t("待查题", "Unresolved", "待查題", "미해결 문항", "要確認")}
          <strong data-history-pending="">{counts.unresolved}</strong>
        </div>
      </div>
      <div className={css.facts}>
        <span>
          {t("缓存命中", "Cache hits", "快取命中", "캐시 적중", "キャッシュヒット")} {counts.cached}
        </span>
        <span>
          {t("未命中", "Misses", "未命中", "미스", "ミス")} {counts.misses}
        </span>
        <span>
          {t("缓存未知", "Cache unknown", "快取未知", "캐시 미상", "キャッシュ不明")} {counts.unknown}
        </span>
        <span>
          {t("冲突记录", "Conflicts", "衝突紀錄", "충돌 기록", "競合記録")} {counts.conflicts}
        </span>
      </div>
      <p>
        {t(
          "仅统计同轮、约束与模板一致、双方均注明模型和缓存未命中且运行与响应编号可区分的配对。文件声明无法证明独立运行。",
          "Pairs require the same round, constraint and template, with named models, reported cache misses and distinct run and response IDs. Files cannot prove independent execution.",
          "僅統計同輪、約束與範本一致、雙方均註明模型與快取未命中且執行與回應編號可區分的配對。檔案聲明無法證明獨立執行。",
          "같은 회차, 제약, 템플릿에서 모델과 캐시 미스가 기록되고 실행 및 응답 ID가 서로 다른 쌍만 집계합니다. 파일만으로 독립 실행을 증명할 수 없습니다.",
          "同じ回・制約・テンプレートで、両モデルとキャッシュミスが記録され、実行 ID と応答 ID が区別できる組だけ集計します。ファイルだけでは独立実行を証明できません。",
        )}
      </p>
      <div className={pane.box}>
        <label>
          {t("原题", "Task", "原題", "원래 문항", "元の課題")}
          <select
            data-history-task=""
            value={current.task.line}
            onChange={(e) => {
              select(Number(e.target.value));
              setRound(undefined);
            }}
          >
            {tasks.map((item) => (
              <option key={item.task.line} value={item.task.line}>
                #{item.task.line}
                {item.unresolved ? " · " + t("待查", "Review", "待查", "확인", "要確認") : ""}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("轮次", "Round", "輪次", "회차", "回")}
          <select data-history-round="" value={selected.round} onChange={(e) => setRound(Number(e.target.value))}>
            {(current.rounds.length ? current.rounds : [selected]).map((r) => (
              <option key={r.round} value={r.round}>
                {r.round}
              </option>
            ))}
          </select>
        </label>
      </div>
      <RoundReview key={current.task.line + "-" + selected.round} round={selected} />
      <ContextReview task={current} selected={selected} />
      <div className={pane.box}>
        <label>
          {t(
            "按每题最新轮次估算",
            "Estimate by latest round per task",
            "依每題最新輪次估算",
            "문항별 최신 회차로 예상",
            "課題ごとの最新の回で見積もり",
          )}
          <select data-history-mode="" value={mode} onChange={(e) => choose(e.target.value as BudgetMode)}>
            {budgetModes.map((m) => (
              <option key={m} value={m}>
                {modes[m]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div role="status" aria-atomic="true">
        <strong data-history-budget="">
          A × {budget.A.length} + B × {budget.B.length} = {budget.total}{" "}
          {t("次请求", "requests", "次請求", "회 요청", "件のリクエスト")}
        </strong>
        {sides.map(
          (side) =>
            budget[side].length > 0 && (
              <div key={side}>
                {side} · {budget[side].map((n) => "#" + n).join(" · ")}
              </div>
            ),
        )}
      </div>
      <SavedWait history={history} budget={budget} />
      {mode === "gaps" && budget.total === 0 && unresolved.length > 0 && (
        <p data-history-no-gaps="">
          {t(
            "没有缺答。要复查已作答的待查题，请选择双侧重跑。",
            "No answers are missing. Choose both sides to retry unresolved tasks.",
            "沒有缺答。若要複查已作答的待查題，請選擇雙側重跑。",
            "누락된 답변이 없습니다. 미해결 문항은 양쪽 재실행을 선택하세요.",
            "未回答はありません。要確認の課題は両側で再実行できます。",
          )}
        </p>
      )}
      <p>
        {t(
          "仅估算，不发送请求。补答沿用原轮次，双侧重跑请使用新轮次。",
          "Estimate only. No requests sent. Keep the round for missing answers. Use a new round for a paired rerun.",
          "僅估算，不傳送請求。補答沿用原輪次，雙側重跑請使用新輪次。",
          "예상치만 계산하며 요청은 보내지 않습니다. 누락은 같은 회차에 채우고 양쪽 재실행은 새 회차로 진행하세요.",
          "見積もりのみで送信しません。不足分には元の回、両方の再実行には新しい回を使ってください。",
        )}
      </p>
      <button
        type="button"
        className="analysis-action"
        data-history-return=""
        disabled={!unresolved.length}
        onClick={() => bringBack(unresolved)}
      >
        {t("带回待查题", "Bring back unresolved tasks", "帶回待查題", "미해결 문항 가져오기", "要確認の課題を戻す")} ·{" "}
        {unresolved.length}
      </button>
      {renderBatch?.(budget)}
    </div>
  );
}
