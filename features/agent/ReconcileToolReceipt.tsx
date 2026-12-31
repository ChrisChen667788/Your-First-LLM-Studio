"use client";

import React, { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { interfaceText } from "@/components/layout/workspace-routes";
import { normalizeLocale } from "@/lib/i18n";
import { isToolReceiptOverview, type ToolReceiptOverview } from "./reconcile-tool-receipt";

type Props = { locale: string; operationId: string; turn: number; step: number; children: ReactNode };

export function ReconcileToolReceipt({ locale, operationId, turn, step, children }: Props) {
  const t = interfaceText(normalizeLocale(locale));
  const position = t("轮次", "Turn", "輪次", "대화", "ターン") + " " + turn + " · " +
    t("步骤", "Step", "步驟", "단계", "ステップ") + " " + step;
  const [view, setView] = useState<"closed" | "loading" | "missing" | ToolReceiptOverview>("closed");
  const open = view !== "closed";
  const request = useRef<AbortController | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (open) heading.current?.focus();
    else if (request.current) {
      request.current = null;
      trigger.current?.focus();
    }
  }, [open]);

  async function inspect() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setView("loading");
    try {
      const response = await fetch("/api/agent/tool/reconcile", {
        method: "POST", mode: "same-origin", redirect: "error", cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operationId }), signal: controller.signal,
      });
      const data: unknown = response.ok ? await response.json() : null;
      if (!controller.signal.aborted) setView(isToolReceiptOverview(data) ? data : "missing");
    } catch {
      if (!controller.signal.aborted) setView("missing");
    }
  }

  function close() {
    request.current?.abort();
    setView("closed");
  }

  if (!open) return (
    <div className="cc-stack">
      <div>
        <button ref={trigger} type="button" className="cc-button" data-tool-review-open onClick={inspect}>
          {t("核对本机回执", "Review local receipt", "核對本機回執", "로컬 실행 기록 확인", "ローカル実行記録を確認")} · {position}
        </button>
      </div>
      {children}
    </div>
  );

  const host = {
    executing: t("执行中", "In progress", "執行中", "실행 중", "実行中"),
    unknown: t("结果未知", "Outcome unknown", "結果未知", "결과 불명", "結果不明"),
    rejected: t("已拒绝", "Rejected", "已拒絕", "거부됨", "拒否済み"),
    success: t("宿主报告成功", "Host reported success", "主機回報成功", "호스트가 성공을 보고함", "ホストが成功を報告"),
    failure: t("宿主报告失败", "Host reported failure", "主機回報失敗", "호스트가 실패를 보고함", "ホストが失敗を報告"),
  };
  return (
    <section className="cc-card cc-stack" data-tool-review aria-labelledby={titleId}
      onKeyDown={event => {
        if (event.key === "Escape") {
          event.stopPropagation();
          event.preventDefault();
          close();
        }
      }}>
      <h3 id={titleId} ref={heading} tabIndex={-1}>
        {t("脱敏概览", "Redacted overview", "去識別概覽", "비식별 개요", "匿名化された概要")} · {position}
      </h3>
      <div aria-live="polite" aria-atomic="true">
        {view === "loading" ? t("正在读取本机回执…", "Reading local receipt…", "正在讀取本機回執…", "로컬 기록을 읽는 중…", "ローカル記録を読み込み中…")
          : view === "missing" ? (
            <p data-tool-review-missing>{t(
              "本机回执不可用，无法核对这一步。",
              "Local receipt unavailable. This step cannot be verified.",
              "本機回執無法使用，無法核對這一步。",
              "로컬 기록을 사용할 수 없어 이 단계를 확인할 수 없습니다.",
              "ローカル記録を利用できないため、このステップを確認できません。",
            )}</p>
          ) : (
            <dl className="cc-stack">
              <div className="cc-row">
                <dt>{t("模型提议", "Model proposal", "模型提議", "모델 제안", "モデルの提案")}</dt>
                <dd>{position}</dd>
              </div>
              <div className="cc-row">
                <dt>{t("审批决定", "Decision", "審批決定", "승인 결정", "承認判断")}</dt>
                <dd>{view.decision === "approve" ? t("批准", "Approve", "核准", "승인", "承認") : t("拒绝", "Reject", "拒絕", "거부", "拒否")}</dd>
              </div>
              <div className="cc-row">
                <dt>{t("宿主状态", "Host status", "主機狀態", "호스트 상태", "ホストの状態")}</dt>
                <dd data-tool-review-host={view.host}><strong>{host[view.host]}</strong></dd>
              </div>
              <div className="cc-row">
                <dt>{t("来源", "Source", "來源", "출처", "出典")}</dt>
                <dd data-tool-review-source={view.source}>{view.source === "live"
                  ? t("当前本机记录", "Current local record", "目前本機記錄", "현재 로컬 기록", "現在のローカル記録")
                  : t("由本机回执恢复", "Recovered from a local receipt", "由本機回執復原", "로컬 기록에서 복원됨", "ローカル記録から復元")}</dd>
              </div>
              <div className="cc-notice">
                <dt>{t("业务结果待核", "Business outcome unverified", "業務結果待核", "업무 결과 미확인", "業務上の結果は未確認")}</dt>
                <dd>{t(
                  "未查询业务系统。请用独立查询记录核对实际写入笔数。",
                  "No business query was run. Use an independent record to verify the number of writes.",
                  "未查詢業務系統。請用獨立查詢記錄核對實際寫入筆數。",
                  "업무 시스템을 조회하지 않았습니다. 별도 조회 기록으로 실제 반영 건수를 확인하세요.",
                  "業務システムに照会していません。別の照会記録で実際の書き込み件数を確認してください。",
                )}</dd>
              </div>
            </dl>
          )}
      </div>
      <button type="button" className="cc-button" data-tool-review-back onClick={close}>
        {t("返回原消息", "Back to message", "返回原訊息", "원래 메시지로 돌아가기", "元のメッセージに戻る")}
      </button>
    </section>
  );
}
