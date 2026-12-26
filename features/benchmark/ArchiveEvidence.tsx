"use client";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { explanation } from "./decision-copy";
import { CalibrationResult, LanguageResult } from "./LanguageReview";
import { UpgradeScoreBreakdown } from "./UpgradeScoreBreakdown";
import { UpgradeCallSummary } from "./UpgradeCallSummary";
import { optionLetter } from "@/lib/agent/benchmark-choice";
import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import type { portableView } from "./upgrade-portable-store";
import { useState } from "react";
import { archiveCopy, type UI } from "./upgrade-archive-copy";

type View = ReturnType<typeof portableView>;
type PrivateView = Extract<View, { kind: "private" }>;
type DecisionRow = PrivateView["report"]["scenarios"][number]["rows"][number];
type Answer = PrivateView["answers"][number];
const rawText = "max-h-56 max-w-full overflow-auto whitespace-pre-wrap break-all rounded bg-slate-950 p-3 text-sm";
const abbreviated = (text: string, limit = 42) => (text.length > limit ? text.slice(0, limit) + "…" : text);
function ruleSummary(row: DecisionRow, answer: Answer | undefined, ui: UI) {
  if (row.outcome === "unknown" && !row.rawBothRuleFailures)
    return ui(
      "缺少可比的判分证据",
      "No comparable grade",
      "缺少可比較的評分依據",
      "비교할 채점 근거 없음",
      "比較できる採点記録がありません",
    );
  const base = ui("基线", "Baseline", "基準", "기존", "現行"),
    candidate = ui("候选", "Candidate", "候選", "후보", "候補");
  const missing = ui("缺答卷", "Missing answer", "缺少回答", "답변 누락", "回答なし");
  if (answer?.choice) {
    const label = (value?: string) =>
      value === undefined
        ? missing
        : optionLetter(value) || ui("格式不符", "Invalid format", "格式不符", "형식 오류", "書式エラー");
    return [
      ui("单选", "Single choice", "單選", "단일 선택", "単一選択"),
      base + " " + label(answer.baseline),
      candidate + " " + label(answer.candidate),
      ui("参考", "Reference", "參考", "정답", "正解") + " " + answer.choice.answer,
    ].join(" · ");
  }
  if (!answer?.rule || row.human)
    return row.human
      ? ui("依据本人盲评", "Blind review", "依個人盲評", "블라인드 평가", "ブラインド評価")
      : ui("缺少逐题规则", "No task rule", "缺少逐題規則", "문제별 규칙 없음", "問題のルールなし");
  const rule = answer.rule;
  function side(output: string | undefined, passed: boolean) {
    if (passed) return ui("通过", "Passed", "通過", "통과", "合格");
    if (output === undefined) return missing;
    const error = evaluatePersonalJson(output, rule, row.caseId).evaluation?.checks?.find((c) => c.status === "fail");
    if (!error) return ui("未通过", "Failed", "未通過", "실패", "不合格");
    if (error.kind === "parse")
      return error.actual === "Markdown fence"
        ? ui(
            "多了 Markdown 代码围栏",
            "Unexpected Markdown fence",
            "多了 Markdown 程式碼圍欄",
            "불필요한 Markdown 코드 블록",
            "不要な Markdown コードブロック",
          )
        : ui("未返回有效 JSON 对象", "Invalid JSON object", "未傳回有效 JSON 物件", "잘못된 JSON 객체", "無効な JSON オブジェクト");
    if (error.kind === "keys") return ui("字段集合不符", "Unexpected keys", "欄位不符", "필드 불일치", "キーの不一致");
    const key = abbreviated(error.differencePath ?? error.key ?? ui("字段", "Field", "欄位", "필드", "フィールド"), 18);
    const actual = error.actual ?? ui("缺失", "missing", "缺少", "누락", "なし");
    return [
      key,
      ui("应为", "expected", "應為", "기댓값", "期待値") + " " + abbreviated(error.expected, 22),
      ui("实际", "got", "實際", "실제", "実際") + " " + abbreviated(actual, 22),
    ].join(" ");
  }
  return (
    base +
    " · " +
    side(answer.baseline, row.outcome === "regressed" || row.outcome === "tied") +
    " / " +
    candidate +
    " · " +
    side(answer.candidate, row.outcome === "improved" || row.outcome === "tied")
  );
}

type EvidenceItem = { row: DecisionRow; answer?: Answer; source: string; number?: number };
function EvidenceRow({ item }: { item: EvidenceItem }) {
  const ui = useInterfaceText();
  const { row, answer } = item;
  const { locale } = useLocale();
  const outcomes = {
    improved: ui("候选改善", "Improved", "候選改善", "후보 개선", "改善"),
    regressed: ui("候选退化", "Regressed", "候選退步", "후보 저하", "悪化"),
    tied: ui("双方打平", "Tied", "雙方平手", "동점", "同点"),
    "both-failed": ui("双方均未满足", "Neither qualified", "雙方均不符合", "둘 다 미달", "両方とも未達"),
    unknown: ui("未能判定", "Inconclusive", "未能判定", "판정 보류", "判定保留"),
  };
  const review = answer?.review;
  const [open, setOpen] = useState(false);
  return (
    <details
      className="archive-row rounded-lg border border-slate-700 bg-slate-950/35"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer rounded-lg px-3 py-2 text-sm marker:text-cyan-300">
        <span className="archive-outcome" data-result={row.outcome}>
          {outcomes[row.outcome]}
        </span>{" "}
        <span className="ml-2 text-slate-300">
          {ui("题目", "Task", "題目", "문제", "問題")} {item.number ?? "?"} · {ui("轮次", "Round", "回合", "회차", "ラウンド")}{" "}
          {row.round} · {abbreviated(item.source)} · {abbreviated(row.stratum)}
        </span>
        <span className="mt-1 block pl-4 text-slate-300" dir="auto">
          {ruleSummary(row, answer, ui)}
        </span>
      </summary>
      {open && (
        <div className="space-y-3 border-t border-slate-700 p-3">
          {review?.evidence && (
            <aside className="space-y-1 break-words">
              <p>
                {ui("评审语言", "Review language", "評審語言", "검토 언어", "レビュー言語")} ·{" "}
                <bdi>{review.evidence.reviewerLanguage}</bdi>
              </p>
              {review.evidence.quote && <blockquote dir="auto">{review.evidence.quote}</blockquote>}
              {review.evidence.unavailable && <p dir="auto">{review.evidence.unavailable}</p>}
              {review.binding && (
                <>
                  <p>
                    {ui(
                      "手录裁判和提示",
                      "Recorded judge and prompt",
                      "手錄裁判和提示",
                      "평가자 및 프롬프트 직접 입력",
                      "評価者とプロンプトを手動入力",
                    )}{" "}
                    · <bdi>{review.binding.modelRevision}</bdi> · <bdi>{review.binding.promptVersion}</bdi> · {review.judge}
                  </p>
                  <p className="break-all">SHA-256 {review.binding.digest}</p>
                </>
              )}
            </aside>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            {(["baseline", "candidate"] as const).map((side) => (
              <div key={side} className="min-w-0">
                <h4 className="mb-1 text-sm font-semibold">
                  {side === "baseline"
                    ? ui("基线原答", "Baseline answer", "基準原答", "기존 답변", "現行の回答")
                    : ui("候选原答", "Candidate answer", "候選原答", "후보 답변", "候補の回答")}
                </h4>
                <pre dir="auto" className={rawText}>
                  {answer?.[side] === ""
                    ? ui("（空字符串）", "(empty string)", "（空字串）", "(빈 문자열)", "（空文字列）")
                    : (answer?.[side] ?? ui("缺答卷", "Missing answer", "缺少回答", "답변 누락", "回答なし"))}
                </pre>
              </div>
            ))}
          </div>
          {row.problems.length > 0 && (
            <p className="text-sm">{row.problems.map((p) => explanation(p, false, locale)).join(" · ")}</p>
          )}
          <details>
            <summary className="cursor-pointer text-sm text-cyan-200">
              {ui(
                "查看完整题文和评分规则",
                "Task and scoring rule",
                "檢視完整題文與評分規則",
                "전체 문제와 채점 규칙",
                "問題と採点ルール",
              )}
            </summary>
            <div className="mt-2 space-y-2">
              <p className="break-all text-sm">
                {ui("题号", "Task ID", "題號", "문제 ID", "問題 ID")} {row.caseId} ·{" "}
                {ui("来源组", "Source group", "來源群組", "출처 그룹", "出典グループ")} {row.sourceGroupId}
              </p>
              <pre dir="auto" className={rawText}>
                {row.prompt}
              </pre>
              <pre dir="auto" className={rawText}>
                {answer?.choice || answer?.rule
                  ? JSON.stringify(answer.choice ?? answer.rule, null, 2)
                  : ui("本人偏好评审", "Personal preference", "個人偏好評審", "개인 선호도", "個人の好み")}
              </pre>
            </div>
          </details>
        </div>
      )}
    </details>
  );
}
function EvidenceList({ items }: { items: EvidenceItem[] }) {
  const ui = useInterfaceText();
  const [page, setPage] = useState(0);
  const size = 8,
    pages = Math.ceil(items.length / size);
  return (
    <div className="space-y-2">
      {items.slice(page * size, (page + 1) * size).map((item) => (
        <EvidenceRow key={item.row.pairId} item={item} />
      ))}
      {pages > 1 && (
        <div className="flex items-center gap-3 text-sm">
          <button className="up-secondary" disabled={!page} onClick={() => setPage(page - 1)}>
            {ui("上一页", "Previous", "上一頁", "이전", "前へ")}
          </button>
          <span>
            {page + 1} / {pages}
          </span>
          <button className="up-secondary" disabled={page + 1 === pages} onClick={() => setPage(page + 1)}>
            {ui("下一页", "Next", "下一頁", "다음", "次へ")}
          </button>
        </div>
      )}
    </div>
  );
}

export function PrivateEvidence({ view }: { view: PrivateView }) {
  const { locale } = useLocale();
  const ui = useInterfaceText();
  const { verdicts } = archiveCopy(ui);
  const [allOpen, setAllOpen] = useState(false);
  const answers = new Map(view.answers.map((a) => [a.pairId, a]));
  const sources = new Map(view.taskPack.cases.map((c, i) => [c.caseId, { source: c.source, number: i + 1 }]));
  const all: EvidenceItem[] = [];
  return (
    <>
      <CalibrationResult locale={locale} data={view.calibration} en={!locale.startsWith("zh")} />
      {view.report.scenarios.map((s, index) => {
        const selected = new Set(s.decidingIds);
        const items = s.rows.map((row) => ({
          row,
          answer: answers.get(row.pairId),
          source: row.sourceGroupId,
          ...sources.get(row.caseId),
        }));
        all.push(...items);
        const deciding = items.filter(({ row }) => selected.has(row.pairId));
        const original = view.original.find((x) => x.scenario === s.scenario);
        return (
          <details key={s.scenario} className="rounded-lg border border-slate-700 p-3">
            <summary className="cursor-pointer font-semibold">
              {s.scenario} · {ui("复判", "Rechecked", "複核", "재판정", "再判定")} {verdicts[s.verdict]} ·{" "}
              {ui("原判", "Original", "原判", "원래 판정", "元の判定")}{" "}
              {original ? verdicts[original.verdict] : ui("未记录", "Not recorded", "未記錄", "기록 없음", "記録なし")}
            </summary>
            <div className="mt-3 space-y-2">
              <p className="archive-reason">{explanation(s.reason, false, locale)}</p>
              <LanguageResult locale={locale} value={s.languageResults} en={!locale.startsWith("zh")} />
              <UpgradeScoreBreakdown locale={locale} value={s.breakdown} en={!locale.startsWith("zh")} />
              <UpgradeCallSummary locale={locale} accounting={view.accounting[index]} />
              <p className="text-sm text-slate-300">
                {ui("旧错例", "Past failures", "舊錯例", "이전 실패", "過去の失敗")} {s.regressionPairs ?? 0} ·{" "}
                {ui("通过", "Passed", "通過", "통과", "合格")} {s.regressionPassed ?? 0} ·{" "}
                {ui("仍失败", "Still failing", "仍失敗", "여전히 실패", "再失敗")} {s.regressionFailed ?? 0} ·{" "}
                {ui("待核", "Pending", "待確認", "확인 필요", "要確認")}{" "}
                {Math.max(0, (s.regressionPairs ?? 0) - (s.regressionPassed ?? 0) - (s.regressionFailed ?? 0))}
                <br />
                {ui(
                  "双方完成的新留出题",
                  "New holdouts answered by both",
                  "雙方完成的新保留題",
                  "양쪽 모두 답한 새 검증 문제",
                  "両方が回答した新しい保留問題",
                )}{" "}
                {s.newHoldoutAnswered ?? 0}/{s.newHoldoutPairs ?? 0} ·{" "}
                {ui("独立计分来源", "Scored sources", "獨立計分來源", "채점한 독립 출처", "採点対象の独立した出典")} {s.sources}
              </p>
              {s.gaps.map((g) => (
                <p key={g} className="text-sm text-amber-200">
                  {explanation(g, false, locale)}
                </p>
              ))}
              <h3 className="font-medium">
                {deciding.length
                  ? ui("影响判定的样本", "Deciding pairs", "影響判定的樣本", "판정에 영향을 준 쌍", "判定に影響したペア") +
                    " · " +
                    deciding.length
                  : items.length
                    ? ui(
                        "没有决定性样本，可查看全部答卷",
                        "No deciding pairs. Review all answers below.",
                        "沒有關鍵樣本，可檢視所有回答",
                        "결정적 사례가 없습니다. 아래에서 모든 답변을 확인하세요.",
                        "決め手がありません。すべての回答を確認できます。",
                      )
                    : ui(
                        "该场景暂无答卷",
                        "No answers in this scenario",
                        "此場景尚無回答",
                        "이 시나리오에 답변 없음",
                        "このシナリオには回答がありません",
                      )}
              </h3>
              <EvidenceList items={deciding.length ? deciding : items} />
            </div>
          </details>
        );
      })}
      <details onToggle={(e) => setAllOpen(e.currentTarget.open)}>
        <summary className="cursor-pointer text-cyan-200">
          {ui(
            "核对原始题目、规则与两侧回答",
            "Review tasks, rules and both answers",
            "核對原題、規則與雙方回答",
            "문제, 규칙, 양쪽 답변 확인",
            "問題、ルール、両方の回答を確認",
          )}{" "}
          · {all.length}
        </summary>
        {allOpen && (
          <div className="mt-2">
            <EvidenceList items={all} />
          </div>
        )}
      </details>
    </>
  );
}
