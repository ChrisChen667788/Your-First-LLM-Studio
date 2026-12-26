import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { ConversationIcon } from "@/components/agent/ConversationControls";
import { UpgradeRegressionControl } from "@/features/benchmark/UpgradeRegressionControl";
import type { CompareReviewRow } from "../review-view-model";
import type { CompareReviewDrawerProps } from "./CompareReviewDrawer";
import { CompareAnswerText } from "./CompareAnswerText";
import { CompareLaneDiff } from "./CompareLaneDiff";
import { CompareLaneUsage } from "./CompareLaneUsage";
import { formatContextWindowLabel } from "./compare-utils";

type AnswerProps = CompareReviewDrawerProps & {
  row: CompareReviewRow;
  base: CompareReviewRow;
  longest: number;
  highlight: boolean;
};

export function CompareBaseLaneResult({ row, base, longest, highlight, ...props }: AnswerProps) {
  const ui = useInterfaceText();
  const { locale, copy, copyState, comparePending } = props;
  const english = locale.startsWith("en");
  const { lane, isBase } = row;
  const { targetId, content, warning, sourceInput } = lane;
  const canSave = lane.ok && Boolean(content) && sourceInput;
  const answered = Boolean(lane.ok && content);
  const timed = Number.isFinite(lane.latencyMs) && lane.latencyMs >= 0;
  const latency = timed
    ? lane.latencyMs.toLocaleString(locale, { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + " ms"
    : "—";
  return (
    <article className="cc-card cc-stack cc-answer" data-base={isBase} data-failed={!answered}>
      <header>
        <div className="cc-row">
          <span className="cc-role">
            {isBase ? (ui("基准", "Baseline", "基準", "기준", "基準")) : ui("候选", "Candidate", "候選", "후보", "候補")}
          </span>
          <span className="cc-tag" data-error={!answered}>
            <ConversationIcon name={answered ? "check" : "alert"} size={14} />
            {!lane.ok
              ? english
                ? "Failed"
                : copy.laneFailed
              : !content
                ? ui("空回答", "Empty", "空回答", "빈 답변", "空の回答")
                : english
                  ? "Complete"
                  : copy.laneOk}
          </span>
        </div>
        <h3>{lane.targetLabel}</h3>
        <small>
          {lane.providerLabel} · {lane.resolvedModel}
        </small>
      </header>
      <div className="cc-answer-time">
        <span>
          <ConversationIcon name="clock" size={15} /> {ui("耗时", "Latency", "耗時", "소요 시간", "所要時間")} <b>{latency}</b>
        </span>
        <span>
          {copy.actualContext}{" "}
          <b>{lane.contextWindow > 0 ? formatContextWindowLabel(lane.contextWindow) : "—"}</b>
        </span>
        {answered && timed && longest > 0 && (
          <div className="cc-elapsed" aria-hidden="true">
            <i style={{ width: (lane.latencyMs / longest) * 100 + "%" }} />
          </div>
        )}
      </div>
      <div className="cc-response">
        {warning && (
          <p className="cc-notice" data-tone={lane.ok ? "warning" : "error"}>
            <ConversationIcon name="alert" />
            {warning}
          </p>
        )}
        {content ? (
          <pre tabIndex={0} aria-label={lane.targetLabel} dir="auto">
            <CompareAnswerText content={content} reference={base.lane.content} highlight={highlight} />
          </pre>
        ) : (
          !warning && (
            <p className="cc-notice" data-tone="warning">
              {ui("未收到回答。", "No answer returned.", "未收到回答。", "답변이 없습니다.", "回答がありません。")}
            </p>
          )
        )}
      </div>
      {!isBase ? (
        <CompareLaneDiff row={row} base={base} copy={copy} locale={locale} />
      ) : (
        <small>
          {answered
            ? ui("以这份回答为基准，核对其他模型的输出。", "Other answers are compared with this text.", "以這份回答為基準，核對其他模型的輸出。", "이 답변을 기준으로 다른 모델의 출력을 비교합니다.", "この回答を基準に他のモデルの出力を比較します。")
            : ui("可将成功返回的回答设为基准。", "Choose a complete answer as the baseline.", "可將成功返回的回答設為基準。", "성공한 답변을 기준으로 선택하세요.", "成功した回答を基準にできます。")}
        </small>
      )}
      <div className="cc-links cc-answer-tools">
        {!isBase && lane.ok && content && (
          <button type="button" className="cc-button" onClick={() => props.onSetBaseLane(targetId)}>
            <ConversationIcon name="pin" /> {ui("设为基准", "Set as baseline", "設為基準", "기준으로 설정", "基準に設定")}
          </button>
        )}
        <button
          type="button"
          className="cc-button"
          disabled={comparePending}
          onClick={() => props.onRerunLane(targetId)}
        >
          <ConversationIcon name="refresh" />{" "}
          {answered ? (ui("重新运行", "Run again", "重新執行", "다시 실행", "再実行")) : ui("重试此模型", "Retry this model", "重試此模型", "이 모델 다시 시도", "このモデルで再試行")}
        </button>
        {(content || warning) && (
          <button
            type="button"
            className="cc-link"
            onClick={() => props.onCopy(content || warning || "", "compare:" + targetId)}
          >
            <ConversationIcon name={copyState === "compare:" + targetId ? "check" : "copy"} />
            {copyState === "compare:" + targetId
              ? copy.copied
              : content
                ? copy.copyOutput
                : ui("复制错误信息", "Copy error", "複製錯誤資訊", "오류 복사", "エラーをコピー")}
          </button>
        )}
      </div>
      {canSave && (
        <UpgradeRegressionControl
          source={{
            action: "compare",
            runId: sourceInput.requestId,
            targetId,
            prompt: sourceInput.prompt,
            output: content,
          }}
        />
      )}
      <details className="cc-disclosure">
        <summary>{ui("用量与导出", "Usage and export", "用量與匯出", "사용량 및 내보내기", "使用量と書き出し")}</summary>
        {sourceInput && (
          <div className="cc-origin">
            <strong>{ui("提交时的问题", "Submitted prompt", "提交時的問題", "제출한 질문", "送信時の質問")}</strong>
            <pre tabIndex={0} dir="auto" aria-label={ui("提交时的问题", "Submitted prompt", "提交時的問題", "제출한 질문", "送信時の質問")}>
              {sourceInput.prompt}
            </pre>
          </div>
        )}
        <div className="cc-links">
          <button className="cc-link" type="button" onClick={() => props.onPreviewLaneMarkdown(targetId)}>
            <ConversationIcon name="file" />
            {copy.previewLane}
          </button>
          <button className="cc-link" type="button" onClick={() => props.onExportLaneMarkdown(targetId)}>
            <ConversationIcon name="download" />
            {copy.exportLane}
          </button>
          <button className="cc-link" type="button" onClick={() => props.onCopyLaneMarkdown(targetId)}>
            <ConversationIcon name="copy" />
            {copyState === "compare:lane-markdown:" + targetId ? copy.copied : copy.copyLaneMarkdown}
          </button>
          {!isBase && (
            <button className="cc-link" type="button" onClick={() => props.onCopyLaneReviewSummary(targetId)}>
              {copyState === "compare:lane-summary:" + targetId ? copy.copied : copy.copyLaneReviewSummary}
            </button>
          )}
        </div>
        {lane.usage && <CompareLaneUsage copy={copy} usage={lane.usage} />}
      </details>
    </article>
  );
}
