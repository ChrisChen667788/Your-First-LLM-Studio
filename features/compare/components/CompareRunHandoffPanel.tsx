import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { ConversationIcon } from "@/components/agent/ConversationControls";
import type { AgentBenchmarkResponse, AgentCompareResponse } from "@/lib/agent/types";

import { CompareBenchmarkHandoff, type CompareBenchmarkHandoffProps } from "./CompareBenchmarkHandoff";

type CompareRunHandoffPanelProps = Omit<CompareBenchmarkHandoffProps, "canSend"> & {
  locale: string;
  pending: boolean;
  comparePending: boolean;
  hasEnoughTargets: boolean;
  input: string;
  compareResult: AgentCompareResponse | null;
  benchmarkResult: AgentBenchmarkResponse | null;
  compareError: string;
  benchmarkError: string;
  setupId: string;
  reviewing: boolean;
  onEditSetup: () => void;
  onShowAnswers: () => void;
  onRunCompare: () => void;
  onExportMarkdown: () => void;
  onCopyMarkdown: () => void;
};

export function CompareRunHandoffPanel(props: CompareRunHandoffPanelProps) {
  const ui = useInterfaceText();
  const {
    locale,
    copy,
    copyState,
    pending,
    comparePending,
    benchmarkPending,
    hasEnoughTargets,
    compareResult,
    benchmarkResult,
    compareError,
    benchmarkError,
    onRunCompare,
    onExportMarkdown,
    onCopyMarkdown,
  } = props;

  const ready = hasEnoughTargets && Boolean(props.input.trim());
  return (
    <section className="cc-stack">
      <div className="cc-row cc-command-row">
        {props.reviewing && (
          <div className="cc-brief">
            <span className="cc-brief-icon">
              <ConversationIcon name="chat" size={18} />
            </span>
            <details>
              <summary>
                <small>
                  {ui("当前任务", "Current task", "當前任務", "현재 작업", "現在のタスク")} <ConversationIcon name="down" size={14} />
                </small>
                <span dir="auto">{props.input || (ui("空白草稿", "Empty draft", "空白草稿", "빈 초안", "空の下書き"))}</span>
              </summary>
              <pre tabIndex={0} aria-label={ui("当前任务", "Current task", "當前任務", "현재 작업", "現在のタスク")} dir="auto">
                {props.input}
              </pre>
            </details>
          </div>
        )}
        <small role="status" className="cc-run-hint">
          {comparePending && <span className="cc-busy" aria-hidden="true" />}
          {!hasEnoughTargets ? (
            ui("至少选择两个模型。", "Select at least two models.", "至少選擇兩個模型。", "모델을 두 개 이상 선택하세요.", "モデルを 2 つ以上選択してください。")
          ) : !ready ? (
            ui("请先输入问题。", "Enter a task first.", "請先輸入問題。", "질문을 먼저 입력하세요.", "質問を入力してください。")
          ) : comparePending ? (
            ui("正在等待模型回答…", "Waiting for model responses…", "正在等候模型回答…", "답변을 기다리는 중…", "モデルの回答を待機中…")
          ) : props.reviewing ? null : compareResult ? (
            <button className="cc-link" type="button" onClick={props.onShowAnswers}>
              <ConversationIcon name="down" />
              {ui("查看上次回答", "View last answers", "檢視上次回答", "이전 답변 보기", "前回の回答を表示")}
            </button>
          ) : (
            <>{ui("所有已选模型将回答同一个问题", "One task for every selected model", "所有已選模型將回答同一個問題", "선택한 모델에 같은 질문을 보냅니다", "選択したモデルに同じ質問を送信します")}</>
          )}
        </small>
        {props.reviewing && !comparePending && (
          <button
            className="cc-button"
            type="button"
            aria-controls={props.setupId}
            aria-expanded={false}
            onClick={props.onEditSetup}
          >
            <ConversationIcon name="tune" />
            {ui("编辑任务与模型", "Edit setup", "編輯任務與模型", "작업과 모델 편집", "タスクとモデルを編集")}
          </button>
        )}
        <button
          type="button"
          className="cc-primary"
          aria-busy={comparePending}
          onClick={onRunCompare}
          disabled={!ready || comparePending || pending}
        >
          <ConversationIcon name={comparePending ? "clock" : "play"} />
          {comparePending
            ? copy.runningCompare
            : props.reviewing
              ? ui("全部重跑", "Run all again", "全部重跑", "모두 다시 실행", "すべて再実行")
              : copy.runCompare}
        </button>
      </div>
      <div className="cc-stack cc-delivery">
        {compareResult && (
          <details className="cc-disclosure">
            <summary>
              <ConversationIcon name="download" />
              {ui("导出或转入评测", "Export or send to benchmarks", "匯出或轉入評測", "내보내기 또는 평가로 이동", "書き出すか評価に進む")}
            </summary>
            <div className="cc-links">
              <button type="button" className="cc-button" onClick={onExportMarkdown}>
                <ConversationIcon name="download" />
                {copy.exportMarkdown}
              </button>
              <button type="button" className="cc-button" onClick={onCopyMarkdown}>
                {copyState === "compare:markdown" ? copy.copied : copy.copyMarkdown}
              </button>
            </div>
            <CompareBenchmarkHandoff {...props} canSend={!benchmarkPending && !comparePending} />
          </details>
        )}
        {pending ? (
          <p className="text-xs leading-6 text-cyan-200">
            {ui("对话仍在进行，请等待当前请求完成。", "Wait for the current chat to finish before comparing.", "對話仍在進行，請等待當前請求完成。", "대화가 진행 중입니다. 요청이 끝날 때까지 기다리세요.", "会話中です。リクエストの完了をお待ちください。")}
          </p>
        ) : null}
        {compareError ? (
          <div role="alert" className="cc-notice" data-tone="error">
            <ConversationIcon name="alert" />
            {compareError}
          </div>
        ) : null}
        {benchmarkError ? (
          <div role="alert" className="cc-notice" data-tone="error">
            <ConversationIcon name="alert" />
            {benchmarkError}
          </div>
        ) : null}
        {compareResult?.warning ? (
          <div className="cc-notice" data-tone="warning">
            <p className="font-medium">{copy.compareWarning}</p>
            <p className="mt-2">{compareResult.warning}</p>
          </div>
        ) : null}
        {compareResult?.results.some((lane) => !lane.ok) ? (
          <div className="cc-notice" data-tone="warning">
            {copy.partialRun}
          </div>
        ) : null}
        {benchmarkResult?.runId ? (
          <div className="rounded-2xl border border-emerald-400/20 bg-emerald-400/10 px-4 py-3 text-sm leading-6 text-emerald-100">
            <p className="font-medium">{copy.benchmarkSuccess}</p>
            <p className="mt-1 text-xs text-emerald-100/90">runId: {benchmarkResult.runId}</p>
            {benchmarkResult.runNote ? (
              <p className="mt-2 text-xs leading-6 text-emerald-100/85">{copy.benchmarkRunNoteAttached}</p>
            ) : null}
            <a
              href="/benchmarks"
              className="mt-2 inline-flex text-xs font-semibold text-emerald-50 underline underline-offset-4"
            >
              {copy.benchmarkOpen}
            </a>
          </div>
        ) : null}
      </div>
    </section>
  );
}
