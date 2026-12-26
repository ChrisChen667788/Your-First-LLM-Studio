"use client";

import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { workflowLabel, workflowTerm } from "./workflow-copy";
import { useCallback, useEffect, useState } from "react";

import type { WorkflowDebuggerClosureState as Evidence } from "./debugger-closure-evidence";

function tone(status: string) {
  return status === "pass"
    ? "border-emerald-300/30 bg-emerald-400/10 text-emerald-100"
    : "border-amber-300/30 bg-amber-400/10 text-amber-100";
}

export function WorkflowDebuggerClosurePanel({
  executionId,
  onChanged,
  onSelect,
  disabled,
}: {
  executionId?: string;
  onChanged?: (id?: string) => void;
  onSelect?: (id: string) => void;
  disabled?: boolean;
}) {
  const ui = useInterfaceText();
  const { locale } = useLocale();
  const en = locale === "en";
  const t = (zh: string, english: string) => (en ? english : zh);
  const tr = (value: string) => workflowTerm(value, locale);
  const [evidence, setEvidence] = useState<Evidence | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (id = executionId) => {
      const search = id ? `?executionId=${encodeURIComponent(id)}` : "";
      const response = await fetch(`/api/workflows/debugger-closure${search}`, { cache: "no-store" });
      const payload = (await response.json()) as Evidence & { error?: string };
      if (!response.ok) throw new Error(payload.error || "Workflow debugger evidence could not be loaded.");
      setEvidence(payload);
    },
    [executionId],
  );

  useEffect(() => {
    if (executionId)
      void load().catch((caught) => setError(caught instanceof Error ? caught.message : "Debugger evidence failed."));
  }, [load, executionId]);

  const perform = useCallback(
    async (path: string, body?: Record<string, unknown>) => {
      setPending(true);
      setError("");
      try {
        const response = await fetch(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body || {}),
        });
        const payload = (await response.json()) as { ok?: boolean; error?: string; evidence?: Evidence; replay?: { id: string } };
        if (!response.ok || payload.ok === false) throw new Error(payload.error || "Debugger action failed.");
        if (payload.evidence && "localStatus" in payload.evidence) setEvidence(payload.evidence);
        else if (evidence?.execution?.id || executionId) await load(evidence?.execution?.id);
        onChanged?.(payload.replay?.id || payload.evidence?.execution?.id || executionId);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Debugger action failed.");
      } finally {
        setPending(false);
      }
    },
    [load, onChanged, executionId, evidence?.execution?.id],
  );

  const current = evidence?.execution;
  return (
    <section id="workflow-debugger" className="mt-4 border-t border-white/10 pt-4 text-xs leading-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-slate-100">{ui("调试记录", "Debugger", "偵錯記錄", "디버그 기록", "デバッグ履歴")}</h3>
        {current && (
          <span className={`rounded-md border px-2 py-1 ${tone(evidence.localStatus)}`}>
            {ui("本机", "Local", "本機", "이 기기", "このデバイス")} · {tr(evidence.localStatus)}
          </span>
        )}
      </div>
      {current && evidence ? (
        <>
          <p className="mt-2 break-all text-slate-400">
            {current.graphId} · v{current.graphVersion} · {tr(current.status)}
            {current.deployment && ` · ${current.deployment.slug} / r${current.deployment.revision}`}
          </p>
          <p className="mt-2 text-slate-200">
            {evidence.node && `${workflowLabel(evidence.node.label, locale)} · `}{current.nodeId}
            {current.status === "failed" && evidence.cards.error.digest &&
              <span className="ml-2 text-amber-200">{ui("错误摘要", "Error digest", "錯誤摘要", "오류 요약", "エラー概要")} · {evidence.cards.error.digest.slice(7, 19)}</span>}
          </p>
          <p className="my-1 text-slate-400">
            {t(`已完成 ${current.completed} 个节点，登记 ${current.confirmed} 次写入或外部操作。`,
              `${current.completed} nodes completed, ${current.confirmed} write or external receipts recorded.`)}
          </p>
          {(current.status === "failed" || current.status === "paused-breakpoint" || current.status === "completed" || !evidence.node) &&
            <p className="mt-1 text-slate-300">{tr(evidence.recovery.reason)}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {current.resumedFrom && (
              <button type="button" disabled={pending || disabled} onClick={() => onSelect?.(current.resumedFrom!)}
                className="rounded-md border border-white/10 px-3 py-2 text-cyan-100 disabled:opacity-40">
                {ui("查看原运行", "View source run", "檢視原執行", "이전 실행 보기", "元の実行を表示")} · {current.resumedFrom.slice(-8)}
              </button>
            )}
            {evidence.replayBoundary.replay && (
              <button type="button" disabled={pending || disabled} onClick={() => onSelect?.(evidence.replayBoundary.replay!.replayExecutionId)}
                className="rounded-md border border-cyan-300/30 px-3 py-2 text-cyan-100 disabled:opacity-40">
                {ui("查看恢复记录", "Open recovery run", "檢視復原記錄", "복구 기록 보기", "復旧履歴を表示")} · {evidence.replayBoundary.replay.replayExecutionId.slice(-8)}
              </button>
            )}
            {evidence.recovery.canForkReplay && (
              <button type="button" disabled={disabled || pending}
                onClick={() => void perform("/api/workflows/replay", {
                  sourceExecutionId: current.id, expectedCheckpoint: current.checkpointDigest,
                })}
                className="rounded-md border border-cyan-300/30 bg-cyan-400/10 px-3 py-2 text-cyan-100 disabled:opacity-40">
                {evidence.recovery.canResume ? ui("从失败节点恢复", "Recover at failed node", "從失敗節點復原", "실패한 노드에서 재개", "失敗したノードから再開") : ui("仅重放输出", "Replay output only", "僅重放輸出", "출력만 재생", "出力のみ再生")}
              </button>
            )}
          </div>
          <details className="mt-3">
            <summary className="cursor-pointer text-slate-300">
              {ui("节点、回放与脱敏日志", "Node, replay and redacted logs", "節點、回放與脫敏記錄", "노드, 재생 및 익명화된 로그", "ノード、再生、マスク済みログ")}
            </summary>
            <div className="mt-2 space-y-1 break-words text-slate-400">
              <p className="break-all">{current.id}</p>
              <p className="break-all">{ui("检查点", "Checkpoint", "檢查點", "체크포인트", "チェックポイント")} · {current.checkpointDigest || "—"}</p>
              {evidence.node && <p>{tr(evidence.node.kind)} · {tr(evidence.node.sideEffect)} · {tr(evidence.node.resumePolicy)}</p>}
              <p className="break-all">
                {evidence.graph?.immutablePublishedVersion ? ui("已发布", "Published", "已發布", "게시됨", "公開済み") : ui("本地版本", "Local version", "本地版本", "로컬 버전", "ローカル版")} ·{" "}
                {evidence.graph?.digest || ui("无校验值", "No digest", "無驗證值", "체크섬 없음", "チェックサムなし")}
              </p>
              <p>
                {!evidence.replayBoundary.replay
                  ? ui("暂无回放", "No replay", "暫無回放", "재생 없음", "再生なし")
                  : evidence.replayBoundary.replay.copiedSideEffects === false
                    ? ui("回放已跳过写入和外部操作", "Replay skipped writes and external actions", "回放已跳過寫入和外部操作", "재생 시 쓰기와 외부 작업을 건너뛰었습니다", "書き込みと外部操作をスキップしました")
                    : ui("请核对回放中的写入和外部操作", "Review writes and external actions", "請核對回放中的寫入和外部操作", "재생의 쓰기와 외부 작업을 확인하세요", "再生中の書き込みと外部操作を確認してください")}
              </p>
              <p className="break-all">
                {evidence.replayBoundary.stateDiff?.id || ui("暂无状态差异记录", "No state comparison", "暫無狀態差異記錄", "상태 차이 기록 없음", "状態の差分なし")}
              </p>
              {(["input", "output", "error"] as const).map((kind) => {
                const card = evidence.cards[kind];
                return (
                  <p key={kind} title={card.display} className="break-all">
                    {tr(kind)} · {en ? card.display : tr(card.state)} {card.digest}
                  </p>
                );
              })}
              {evidence.trace.slice(0, 5).map((event) => (
                <p key={event.eventId}>
                  {new Date(event.at).toLocaleTimeString()} · {tr(event.type)} · {event.nodeId || tr("state")}
                </p>
              ))}
              <p>
                {ui("生产环境", "Production", "生產環境", "운영 환경", "本番環境")} · {tr(evidence.productionStatus)}
              </p>
              {evidence.blockers.map((blocker) => (
                <p key={blocker}>{tr(blocker)}</p>
              ))}
            </div>
          </details>
        </>
      ) : (
        <p className="mt-2 text-slate-400">
          {ui("暂无调试记录。可运行本机示例，查看失败节点和恢复方式。", "No debug record. Run the local example to inspect a failed node and recovery options.", "暫無偵錯記錄。可執行本機示例，檢視失敗節點和復原方式。", "디버그 기록이 없습니다. 로컬 예제로 실패한 노드와 복구 방법을 확인하세요.", "デバッグ履歴がありません。ローカル例で失敗ノードと復旧方法を確認できます。")}
        </p>
      )}
      <button
        type="button"
        disabled={disabled || pending}
        onClick={() => void perform("/api/workflows/debugger-closure")}
        className="mt-3 rounded-md border border-white/10 bg-white/5 px-3 py-2 text-slate-200 disabled:opacity-40"
      >
        {ui("运行调试示例", "Run debug example", "執行偵錯示例", "디버그 예제 실행", "デバッグ例を実行")}
      </button>
      {error && (
        <p role="alert" className="mt-2 text-rose-200">
          {tr(error)}
        </p>
      )}
    </section>
  );
}
