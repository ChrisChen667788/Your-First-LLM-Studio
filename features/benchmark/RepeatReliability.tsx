"use client";

import { useMemo, useRef, useState } from "react";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";
import type { UpgradeDecisionRow, UpgradePair } from "./upgrade-report";
import { materialLabels } from "./UpgradeScoreBreakdown";
import { materialKinds, type MaterialKind } from "./upgrade-score-breakdown";
import { reportIndex } from "./report-labels";
import { repeatTasks, summarizeRepeats, type RepeatTask } from "./repeat-reliability";

type Props = {
  rows: UpgradeDecisionRow[];
  pairs: Map<string, UpgradePair>;
  runs: number;
  locale: AppLocale;
  inspect: (id: string) => void;
};

export function RepeatReliability({ rows, pairs, runs, locale, inspect }: Props) {
  const t = interfaceText(locale);
  const tasks = useMemo(() => repeatTasks(rows, pairs, runs), [rows, pairs, runs]);
  const [open, show] = useState(false);
  if (!tasks.length) return null;
  return (
    <details className="analysis-pane repeat-panel" onToggle={(e) => show(e.currentTarget.open)}>
      <summary>
        <span className="analysis-title">
          <StudioIcon name="bars" size={16} />
          {t("多轮稳定性", "Repeat reliability", "多輪穩定性", "반복 안정성", "繰り返しの安定性")}
        </span>
        <span className="analysis-note">
          {t("每题", "Rounds per task", "每題", "문제당", "各問")} × {runs}
        </span>
      </summary>
      {open && <RepeatBreakdown tasks={tasks} locale={locale} inspect={inspect} runs={runs} />}
    </details>
  );
}

const filters = {
  all: () => true,
  unstable: (x: RepeatTask) => x.candidate.varied,
  reverse: (x: RepeatTask) => x.reversal,
  loss: (x: RepeatTask) => !!x.regression,
  critical: (x: RepeatTask) => x.critical && x.complete && x.candidate.passes < x.runs,
  pending: (x: RepeatTask) => !x.complete,
  latency: (x: RepeatTask) => x.slowerAndFaster,
};
type Filter = keyof typeof filters;

function RepeatBreakdown({
  tasks,
  runs,
  locale,
  inspect,
}: Pick<Props, "runs" | "locale" | "inspect"> & { tasks: RepeatTask[] }) {
  const t = interfaceText(locale);
  const format = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const pct = (x: number | null) => (x === null ? "—" : format.format(x));
  const time = new Intl.NumberFormat(locale, { maximumFractionDigits: 2, signDisplay: "exceptZero" });
  const [k, change] = useState(runs);
  const [kind, choose] = useState<MaterialKind>();
  const [filter, select] = useState<Filter>("all");
  const [index, position] = useState(0);
  const question = useRef<HTMLSelectElement>(null);
  const groups = materialKinds.filter((key) => tasks.some((task) => task.material === key));
  const active = kind && groups.includes(kind) ? kind : groups.includes("fresh") ? "fresh" : groups[0];
  const items = tasks.filter((row) => row.material === active);
  const subset = items.filter(filters[filter]);
  const cursor = Math.min(index, subset.length - 1);
  const row = subset[cursor];
  const stats = summarizeRepeats(items, k);
  const labels = {
    all: t("全部", "All", "全部", "전체", "すべて"),
    unstable: t("候选时对时错", "Candidate inconsistent", "候選時對時錯", "후보 정오 변동", "候補の正誤が変動"),
    reverse: t("胜负互换", "Wins both ways", "勝負互換", "승패 역전", "勝敗が逆転"),
    loss: t("出现退步", "Any regression", "出現退步", "성능 저하 발생", "悪化あり"),
    critical: t("关键题失误", "Critical errors", "關鍵題失誤", "핵심 문제 오류", "重要問題の誤り"),
    pending: t("未齐或待核", "Incomplete or unverified", "未齊或待核", "누락 또는 미확인", "不足・未確認"),
    latency: t("速度优势反转", "Speed reversal", "速度優勢反轉", "속도 우위 역전", "速度優位の逆転"),
  };
  const side = {
    baseline: t("当前", "Baseline", "當前", "현재", "現行"),
    candidate: t("候选", "Candidate", "候選", "후보", "候補"),
  };
  const count = (n: number) => (stats.complete ? n + " / " + stats.complete : "—");
  const round = t("轮次", "Round", "輪次", "회차", "回");
  const pass = t("通过", "Pass", "通過", "통과", "合格");
  const fail = t("未通过", "Fail", "未通過", "실패", "不合格");
  const pending = t("待核", "Unverified", "待核", "미확인", "未確認");
  const jump = (n: number) => {
    position(n);
    question.current?.focus();
  };
  return (
    <div className="repeat-body">
      <div className="audit-tools">
        <label>
          {t("材料", "Material", "材料", "자료", "資料")}
          <select
            value={active}
            onChange={(e) => {
              choose(e.target.value as MaterialKind);
              position(0);
              select("all");
            }}
          >
            {groups.map((key) => (
              <option key={key} value={key}>
                {materialLabels[key][reportIndex(locale)]}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("每题抽几轮", "Rounds to sample", "每題抽幾輪", "문제별 추출 횟수", "各問の抽出回数")}
          <select value={k} onChange={(e) => change(Number(e.target.value))}>
            {Array.from({ length: runs }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1} / {runs}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p role="status">
        {t("完整配对题", "Complete tasks", "完整配對題", "완전한 쌍", "完全なペア")}{" "}
        <b>
          {stats.complete} / {items.length}
        </b>
        {" · "}
        {t("独立来源", "Distinct sources", "獨立來源", "고유 출처", "異なる出典")} {stats.sources}
        {" · "}
        {labels.pending} {stats.missing}
      </p>
      <div className="repeat-results">
        {stats.estimates.map((v) => (
          <section key={v.side} aria-label={side[v.side]}>
            <strong>{side[v.side]}</strong>
            <dl>
              <div>
                <dt>{t("所有轮次都对", "Passed every round", "所有輪次都對", "모든 회차 정답", "全回正解")}</dt>
                <dd>{count(v.perfect)}</dd>
              </div>
              <div>
                <dt>{t("时对时错", "Mixed results", "時對時錯", "정오 변동", "正誤が変動")}</dt>
                <dd>{count(v.variable)}</dd>
              </div>
              <div>
                <dt>
                  {t(
                    "所抽各轮都对",
                    "All sampled rounds pass",
                    "所抽各輪都對",
                    "추출한 회차 모두 정답",
                    "抽出した全回で正解",
                  )}
                </dt>
                <dd>{pct(v.all)}</dd>
              </div>
              <div>
                <dt>
                  {t(
                    "所抽至少一轮对",
                    "At least one pass",
                    "所抽至少一輪對",
                    "한 번 이상 정답",
                    "抽出中に一度でも正解",
                  )}
                </dt>
                <dd>{pct(v.any)}</dd>
              </div>
            </dl>
          </section>
        ))}
      </div>
      {stats.complete > 0 && (
        <p>
          {t("候选新增全对", "Newly consistent passes", "候選新增全對", "후보만 전부 정답", "候補のみ全回正解")}{" "}
          <b>{stats.gained}</b> ·{" "}
          {t("失去全对", "Lost consistent passes", "失去全對", "전체 정답 상실", "全回正解を失った問題")}{" "}
          <b>{stats.lost}</b> · {labels.critical} <b>{stats.critical}</b>
        </p>
      )}
      <p className="analysis-note">
        {t(
          "仅统计各轮都能核实的规则题。比例按每题不放回抽取的所有组合计算，再对题目取平均。仅描述已有记录，不改变换模结论。",
          "Only complete rule-scored tasks count. Rates average each task’s combinations without replacement. These observations do not change the decision.",
          "僅統計各輪都能核實的規則題。比例按每題不放回抽取的所有組合計算，再對題目取平均。僅描述已有紀錄，不改變換模結論。",
          "모든 회차가 확인된 규칙 문제만 집계합니다. 비복원 추출 조합의 비율을 문제별로 평균합니다. 교체 판정은 그대로입니다.",
          "全回を確認できたルール問題のみ集計します。各問の非復元抽出の全組合せで割合を求め、問題間で平均します。切替判定には影響しません。",
        )}
      </p>
      <div className="audit-tools">
        <label>
          {t("查看波动", "Inspect variation", "檢視波動", "변동 확인", "変動を確認")}
          <select
            value={filter}
            onChange={(e) => {
              select(e.target.value as Filter);
              position(0);
            }}
          >
            {(Object.keys(filters) as Filter[]).map((f) => (
              <option key={f} value={f}>
                {labels[f]} · {items.filter(filters[f]).length}
              </option>
            ))}
          </select>
        </label>
        {row && (
          <label>
            {t("定位题目", "Inspect task", "定位題目", "문제 찾기", "問題を選択")}
            <select value={cursor} ref={question} onChange={(e) => position(Number(e.target.value))}>
              {subset.map((task, i) => (
                <option value={i} key={task.caseId}>
                  #{task.ordinal} · {Array.from(task.prompt.slice(0, 80)).slice(0, 40).join("")}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {!row ? (
        <div className="analysis-head">
          <p role="status">
            {t(
              "没有符合条件的题目",
              "No matching tasks",
              "沒有符合條件的題目",
              "해당 문제 없음",
              "該当する問題なし",
            )}
          </p>
          <button
            type="button"
            className="analysis-action"
            onClick={() => {
              select("all");
              position(0);
              requestAnimationFrame(() => question.current?.focus());
            }}
          >
            {t("显示全部题目", "Show all tasks", "顯示全部題目", "모든 문제 보기", "全問を表示")}
          </button>
        </div>
      ) : (
        <div className="repeat-task">
          <div className="analysis-head">
            <button
              className="analysis-action"
              type="button"
              disabled={!cursor}
              onClick={() => jump(cursor - 1)}
            >
              {t("上一题", "Previous task", "上一題", "이전 문제", "前の問題")}
            </button>
            <span>
              {cursor + 1} / {subset.length}
            </span>
            <button
              className="analysis-action"
              type="button"
              disabled={cursor === subset.length - 1}
              onClick={() => jump(cursor + 1)}
            >
              {t("下一题", "Next task", "下一題", "다음 문제", "次の問題")}
            </button>
          </div>
          <p dir="auto" className="repeat-prompt" tabIndex={0}>
            {row.prompt}
          </p>
          <div className="analysis-head">
            {row.complete && (
              <span>
                {t(
                  "不同原答数",
                  "Distinct verbatim answers",
                  "不同原答數",
                  "서로 다른 원문 수",
                  "異なる回答文の数",
                )}{" "}
                · {side.baseline} {row.baseline.texts} · {side.candidate} {row.candidate.texts}
              </span>
            )}
            {row.reversal && (
              <span className="analysis-badge" data-tone="warn">
                {labels.reverse}
              </span>
            )}
            {row.slowerAndFaster && (
              <span className="analysis-badge" data-tone="warn">
                {labels.latency}
              </span>
            )}
            {row.regression && (
              <button type="button" className="analysis-action" onClick={() => inspect(row.regression!)}>
                {t("首个退步轮次", "First regression", "首個退步輪次", "첫 하락 회차", "最初に悪化した回")}
                <StudioIcon name="arrow" size={14} />
              </button>
            )}
          </div>
          <p className="analysis-note">
            {t(
              "仅在双方都答对时显示耗时差。正值表示候选更快。点击轮次查看原答。",
              "Time saved appears only when both pass. Positive values favor the candidate. Select a round to see answers.",
              "僅在雙方都答對時顯示耗時差。正值表示候選更快。點選輪次檢視原答。",
              "둘 다 정답일 때만 시간 차이를 표시합니다. 양수면 후보가 더 빠릅니다. 회차를 선택해 원문을 확인하세요.",
              "両方正解の回に限り時間差を表示します。正の値は候補が速いことを示します。回を選ぶと回答が開きます。",
            )}
          </p>
          {row.points.map((q, i) => (
            <button type="button" className="repeat-jump" key={q.id + i} onClick={() => inspect(q.id)}>
              <b>
                {round} {q.round}
              </b>
              {(["baseline", "candidate"] as const).map((s) => (
                <span key={s}>
                  {side[s]}{" "}
                  <span
                    className="analysis-badge"
                    data-tone={!q.valid || row.invalid ? undefined : q[s] ? "good" : "bad"}
                  >
                    {!q.valid || row.invalid ? pending : q[s] ? pass : fail}
                  </span>
                </span>
              ))}
              <span>
                {!row.invalid && q.valid && q.baseline && q.candidate && q.latency !== null
                  ? time.format(q.latency) + " ms"
                  : "—"}
                <StudioIcon name="arrow" size={14} />
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
