import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { ConversationIcon } from "@/components/agent/ConversationControls";
import { alignableAnswers } from "./CompareAnswerText";
import { useMemo, useState } from "react";
import { buildCompareReviewRows } from "../review-view-model";
import type {
  AgentCompareResponse,
  AgentCompareReviewSummaryDetail,
  AgentCompareReviewSummaryTone,
} from "@/lib/agent/types";
import { CompareBaseLaneResult } from "./CompareBaseLaneResult";

export type { CompareReviewRow } from "../review-view-model";

export type CompareReviewDrawerProps = {
  locale: string;
  copy: Record<string, string>;
  copyState: string;
  comparePending: boolean;
  compareResult: AgentCompareResponse | null;
  input: string;
  compareReviewSummaryTone: AgentCompareReviewSummaryTone;
  compareReviewSummaryDetail: AgentCompareReviewSummaryDetail;
  compareBaseTargetId: string;
  onRerunLane: (targetId: string) => void;
  onSetBaseLane: (targetId: string) => void;
  onCopy: (text: string, key: string) => void;
  onExportLaneMarkdown: (targetId: string) => void;
  onPreviewLaneMarkdown: (targetId: string) => void;
  onCopyLaneMarkdown: (targetId: string) => void;
  onCopyLaneReviewSummary: (targetId: string) => void;
  onCompareReviewSummaryToneChange: (value: AgentCompareReviewSummaryTone) => void;
  onCompareReviewSummaryDetailChange: (value: AgentCompareReviewSummaryDetail) => void;
};

export function CompareReviewDrawer(props: CompareReviewDrawerProps) {
  const ui = useInterfaceText();
  const {
    copy,
    compareResult,
    compareReviewSummaryTone,
    compareReviewSummaryDetail,
    compareBaseTargetId,
    onCompareReviewSummaryToneChange,
    onCompareReviewSummaryDetailChange,
  } = props;
  const baseResult = useMemo(
    () =>
      compareResult?.results.find((lane) => lane.targetId === compareBaseTargetId) ||
      compareResult?.results[0] ||
      null,
    [compareBaseTargetId, compareResult?.results],
  );
  const reviewRows = useMemo(
    () =>
      buildCompareReviewRows({
        results: compareResult?.results,
        baseResult,
        schemaUnavailableLabel: copy.schemaUnavailable,
        schemaMatchLabel: copy.schemaMatch,
        schemaMismatchLabel: copy.schemaMismatch,
      }),
    [baseResult, compareResult?.results, copy.schemaMatch, copy.schemaMismatch, copy.schemaUnavailable],
  );
  const [expanded, setExpanded] = useState(false);
  const [highlight, setHighlight] = useState(true);
  const [hideMatching, setHideMatching] = useState(false);
  const prompts = new Set(
    compareResult?.results.flatMap((lane) => (lane.sourceInput ? [lane.sourceInput.prompt] : [])),
  );
  const base = reviewRows.find((row) => row.isBase) || reviewRows[0];
  if (!compareResult || !base) return null;

  const ordered = [base, ...reviewRows.filter((row) => row !== base)];
  const changes = ordered.filter(
    ({ lane, isBase }) =>
      isBase ||
      !base.lane.ok ||
      !lane.ok ||
      !lane.content ||
      lane.warning ||
      lane.content !== base.lane.content,
  );
  const matching = ordered.length - changes.length;
  const successful = ordered.filter(({ lane }) => lane.ok && lane.content).length;
  const shown = hideMatching ? changes : ordered;
  const canHighlight =
    base.lane.ok && shown.some(({ lane }) => lane.ok && alignableAnswers(base.lane.content, lane.content));
  const longAnswers = shown.some(
    ({ lane }) => lane.content.length > 480 || lane.content.split("\n", 11).length > 10,
  );
  const longest = Math.max(
    0,
    ...ordered.map(({ lane }) =>
      lane.ok && lane.content && Number.isFinite(lane.latencyMs) ? lane.latencyMs : 0,
    ),
  );
  return (
    <section
      className="cc-stack cc-results"
      tabIndex={-1}
      aria-label={ui("最近一次回答", "Latest answers", "最近一次回答", "마지막 답변", "直近の回答")}
    >
      <div className="cc-row cc-result-head">
        <div>
          <h2>
            <ConversationIcon name="compare" size={19} />
            {ui("最近一次回答", "Latest answers", "最近一次回答", "마지막 답변", "直近の回答")}
          </h2>
          <small>{new Date(compareResult.generatedAt).toLocaleString(props.locale)}</small>
        </div>
        <div className="cc-links">
          {canHighlight && (
            <button
              className="cc-button"
              type="button"
              aria-pressed={highlight}
              onClick={() => setHighlight((v) => !v)}
            >
              <ConversationIcon name="difference" />
              {ui("高亮差异行", "Highlight changed lines", "醒目顯示差異行", "다른 줄 강조", "異なる行を強調")}
            </button>
          )}
          {longAnswers && (
            <button
              className="cc-button"
              type="button"
              aria-pressed={expanded}
              onClick={() => setExpanded((v) => !v)}
            >
              <ConversationIcon name={expanded ? "collapse" : "expand"} />
              {expanded
                ? ui("收起全文", "Limit height", "收起全文", "접기", "折りたたむ")
                : ui("展开全文", "Show full answers", "展開全文", "전문 보기", "全文を表示")}
            </button>
          )}
          {matching > 0 && (
            <label className="cc-links">
              <input
                type="checkbox"
                checked={hideMatching}
                onChange={(event) => setHideMatching(event.target.checked)}
              />
              {ui("隐藏相同回答", "Hide identical answers", "隱藏相同回答", "동일한 답변 숨기기", "同じ回答を隠す")} · {matching}
            </label>
          )}
        </div>
      </div>
      <div className="cc-row cc-result-notes">
        <span role="status" data-partial={successful !== ordered.length}>
          <ConversationIcon name={successful === ordered.length ? "check" : "alert"} size={15} />
          {ui("已回答", "Answered", "已回答", "응답 완료", "回答済み")} {successful} / {ordered.length}
        </span>
        <small>
          {ui("文本重合度只反映措辞相似程度，不能判断回答质量。", "Text overlap measures wording, not quality.", "文本重合度只反映措辭相似程度，不能判斷回答品質。", "텍스트 일치율은 표현의 유사성만 나타내며 답변 품질과 무관합니다.", "テキストの一致率は表現の類似性を示します。回答の品質は判断できません。")}
        </small>
      </div>
      {!props.comparePending && prompts.size > 0 && (prompts.size > 1 || !prompts.has(props.input)) && (
        <p role="status" className="cc-notice" data-tone="warning">
          <ConversationIcon name="alert" />
          {prompts.size > 1
            ? ui("各模型收到的问题不一致。请用同一个问题全部重跑后再比较。", "These answers used different prompts. Rerun all models with one task before comparing.", "各模型收到的問題不一致。請用同一個問題全部重跑後再比較。", "모델에 보낸 질문이 다릅니다. 같은 질문으로 모두 다시 실행하세요.", "各モデルへの質問が異なります。同じ質問ですべて再実行してください。")
            : ui("当前任务已修改，下方回答对应此前提交的问题。", "The task was edited after this run. These answers use the earlier prompt.", "當前任務已修改，下方回答對應此前提交的問題。", "작업이 변경되었습니다. 아래 답변은 이전 질문에 대한 것입니다.", "タスクを変更しました。以下は変更前の回答です。")}
        </p>
      )}
      {props.comparePending && (
        <p role="status" className="cc-notice">
          {ui("新一轮正在运行。下方仍为上次回答。", "Showing previous answers until the new run returns.", "新一輪正在執行。下方仍為上次回答。", "실행 중입니다. 아래는 이전 답변입니다.", "実行中です。以下は前回の回答です。")}
        </p>
      )}
      <div className="cc-answers" data-expanded={expanded && longAnswers}>
        {shown.map((row) => (
          <CompareBaseLaneResult
            {...props}
            key={row.lane.targetId}
            row={row}
            base={base}
            longest={longest}
            highlight={canHighlight && highlight && row.lane.ok && !row.isBase}
          />
        ))}
      </div>
      <details className="cc-disclosure cc-recipes">
        <summary>
          {ui("评审摘要设置", "Review summary settings", "評審摘要設定", "검토 요약 설정", "レビュー要約の設定")}
          <span>{compareResult.fairnessFingerprint}</span>
        </summary>
        <div className="cc-links">
          <label>
            {copy.reviewSummaryTone}
            <select
              value={compareReviewSummaryTone}
              onChange={(event) =>
                onCompareReviewSummaryToneChange(event.target.value as AgentCompareReviewSummaryTone)
              }
            >
              <option value="issue">{copy.reviewSummaryToneIssue}</option>
              <option value="pr">{copy.reviewSummaryTonePr}</option>
              <option value="chat">{copy.reviewSummaryToneChat}</option>
            </select>
          </label>
          <label>
            {copy.reviewSummaryDetail}
            <select
              value={compareReviewSummaryDetail}
              onChange={(event) =>
                onCompareReviewSummaryDetailChange(event.target.value as AgentCompareReviewSummaryDetail)
              }
            >
              <option value="compact">{copy.reviewSummaryDetailCompact}</option>
              <option value="strict-review">{copy.reviewSummaryDetailStrict}</option>
              <option value="friendly-report">{copy.reviewSummaryDetailFriendly}</option>
            </select>
          </label>
        </div>
      </details>
    </section>
  );
}
