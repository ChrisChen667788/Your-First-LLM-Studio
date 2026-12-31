"use client";

import React, { useEffect, useState } from "react";
import { ReconcileToolReceipt } from "./ReconcileToolReceipt";
import { isToolOperationId } from "./reconcile-tool-receipt";
import { canResumeToolRun, publicToolDetails } from "./tool-operation-view";
import type { AgentToolRun } from "@/lib/agent/types";
import {
  parseToolOutput,
  readArrayField,
  readBooleanField,
  readStringField,
} from "@/features/compare/review";
import { readAgentToolFileEvidence } from "@/features/agent/tool-file-evidence";

type ToolRunDecisionState = "approved" | "rejected";

type AgentToolRunReviewText = {
  approve: string;
  approving: string;
  confirmationApproved: string;
  confirmationRejected: string;
  confirmationRequired: string;
  contentPreview: string;
  diffPreview: string;
  expires: string;
  initialFailure: string;
  reject: string;
  rejecting: string;
  rejectArtifacts: string;
  repairAttempt: string;
  repairPatch: string;
  resumeAgent: string;
  standardError: string;
  standardOutput: string;
  step: string;
  token: string;
  unverified: string;
  verification: string;
  verified: string;
};

type AgentToolRunReviewCardProps = {
  locale: string;
  uiText: AgentToolRunReviewText;
  turnId: string;
  turnTargetId: string;
  turnIndex: number;
  toolRun: AgentToolRun;
  toolRunIndex: number;
  pending: boolean;
  toolDecisionBusyKey: string;
  toolDecisionStatusByToken: Record<string, ToolRunDecisionState>;
  onToolDecision: (
    turnId: string,
    turnTargetId: string,
    toolRunIndex: number,
    toolName: string,
    toolInput: Record<string, unknown>,
    confirmationToken: string,
    action: "approve" | "reject" | "status",
  ) => void | Promise<void>;
  onResumeAgent: (
    turnIndex: number,
    turnId: string,
    turnTargetId: string,
    sourceToolRun: AgentToolRun,
    options?: { approvalContext?: boolean },
  ) => void | Promise<void>;
};

function readVerificationField(source: Record<string, unknown> | null) {
  const value = source?.verification;
  return Array.isArray(value) ? value : [];
}

function readNumberField(source: Record<string, unknown> | null, key: string) {
  const value = source?.[key];
  return typeof value === "number" ? value : null;
}

export function AgentToolRunReviewCard({
  locale,
  uiText,
  turnId,
  turnTargetId,
  turnIndex,
  toolRun,
  toolRunIndex,
  pending,
  toolDecisionBusyKey,
  toolDecisionStatusByToken,
  onToolDecision,
  onResumeAgent,
}: AgentToolRunReviewCardProps) {
  const parsedOutput = parseToolOutput(toolRun.output);
  const fileEvidence = readAgentToolFileEvidence(toolRun.name, parsedOutput);
  const status = readStringField(parsedOutput, "status");
  const policyLevel = readStringField(parsedOutput, "policyLevel");
  const diffPreview = readStringField(parsedOutput, "diffPreview");
  const contentPreview = readStringField(parsedOutput, "contentPreview");
  const stdout = readStringField(parsedOutput, "stdout");
  const stderr = readStringField(parsedOutput, "stderr");
  const errorText = readStringField(parsedOutput, "error");
  const operationId = readStringField(parsedOutput, "operationId");
  const confirmationToken = readStringField(parsedOutput, "confirmationToken");
  const repairPatch = readStringField(parsedOutput, "repairPatch");
  const verified = readBooleanField(parsedOutput, "verified");
  const expiresAt = readNumberField(parsedOutput, "expiresAt");
  const verification = readVerificationField(parsedOutput);
  const rejectArtifacts = readArrayField(parsedOutput, "rejectArtifacts");
  const initialFailure = parsedOutput?.initialFailure;
  const repairAttempt = parsedOutput?.repairAttempt;
  const decisionState = confirmationToken
    ? toolDecisionStatusByToken[confirmationToken]
    : undefined;
  const [expiredAt, setExpiredAt] = useState<number | null>(() => expiresAt && expiresAt <= Date.now() ? expiresAt : null);
  useEffect(() => {
    if (!expiresAt || status !== "confirmation_required") return;
    const timer = window.setTimeout(() => setExpiredAt(expiresAt), Math.max(0, expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [expiresAt, status]);
  const policyReason = readStringField(parsedOutput, "policyReason");
  const isEnglish = locale.startsWith("en");

  const needsReview = status === "confirmation_required";
  const lookup = readStringField(parsedOutput, "decisionState");
  const state = !needsReview ? status
    : !operationId || !confirmationToken || !expiresAt ? "unknown"
    : lookup === "executing" || lookup === "unknown" ? lookup
    : expiresAt === expiredAt ? "expired"
    : "pending";
  const canDecide = state === "pending" && !decisionState;
  const canQuery = needsReview && operationId && confirmationToken;
  const locked = pending || Boolean(toolDecisionBusyKey);
  const busy = (action: string) => toolDecisionBusyKey === [turnId, toolRunIndex, action].join(":");
  const label = (zh: string, en: string) => isEnglish ? en : zh;
  const stateLabels: Record<string, string> = {
    pending: label("待批准", "Awaiting approval"),
    executing: label("执行中", "Running"),
    unknown: label("结果未知", "Result unknown"),
    rejected_by_user: label("已拒绝", "Rejected"),
    cancelled: label("已撤销", "Revoked"),
    expired: label("审批已过期", "Approval expired"),
    written: label("已写入", "Written"),
    patched: label("已应用补丁", "Applied"),
    patched_after_repair: label("已修复并应用补丁", "Repaired and applied"),
    ok: label("已完成", "Complete"),
    error: label("执行出错", "Error"),
    blocked: label("已阻止", "Blocked"),
    dry_run_ok: label("预检通过", "Preview passed"),
    dry_run_failed: label("预检失败，未执行", "Preview failed, no changes"),
    patch_failed: label("补丁执行失败，请核对文件", "Patch failed, check files"),
  };
  const location = readStringField(parsedOutput, "cwd") || readStringField(parsedOutput, "path") ||
    readArrayField(parsedOutput, "protectedPaths").join(", ") || readArrayField(parsedOutput, "affectedFiles").join(", ") ||
    readStringField(toolRun.input, "path") || readStringField(toolRun.input, "cwd") || ".";
  const effectiveParameters = { ...toolRun.input };
  for (const key of ["mode", "createDirectories", "timeoutMs", "stripCount", "attemptAutoRepair"]) {
    if (parsedOutput?.[key] !== undefined) effectiveParameters[key] = parsedOutput[key];
  }
  const decide = (action: "approve" | "reject" | "status") =>
    onToolDecision(turnId, turnTargetId, toolRunIndex, toolRun.name, toolRun.input, confirmationToken, action);
  const readOnly = ["write_file", "apply_patch", "execute_command"].includes(toolRun.name);

  const card = (
    <div className="rounded-2xl border border-amber-400/20 bg-amber-400/5 p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-mono text-sm text-amber-200">
            {toolRun.name}
          </p>
          {status ? (
            <span role="status" className="rounded-full bg-white/10 px-2 py-1 text-xs text-amber-50">
              {stateLabels[state] || state}
            </span>
          ) : null}
          {policyLevel ? (
            <span className="rounded-full bg-slate-950/70 px-2 py-1 text-[10px] uppercase tracking-[0.2em] text-slate-200">
              {policyLevel}
            </span>
          ) : null}
          {verified !== null ? (
            <span
              className={`rounded-full px-2 py-1 text-[10px] uppercase tracking-[0.2em] ${
                verified
                  ? "bg-emerald-400/15 text-emerald-200"
                  : "bg-rose-400/15 text-rose-200"
              }`}
            >
              {verified ? uiText.verified : uiText.unverified}
            </span>
          ) : null}
          {decisionState ? (
            <span
              className={`rounded-full px-2 py-1 text-[10px] uppercase tracking-[0.2em] ${
                decisionState === "approved"
                  ? "bg-emerald-400/15 text-emerald-200"
                  : "bg-rose-400/15 text-rose-200"
              }`}
            >
              {decisionState === "approved" ? uiText.confirmationApproved : uiText.confirmationRejected}
            </span>
          ) : null}
        </div>
        <span className="text-[11px] uppercase tracking-[0.24em] text-amber-200/70">
          {uiText.step} {toolRunIndex + 1}
        </span>
      </div>

      <div className="mt-2 space-y-1 break-all text-xs leading-5 text-slate-300">
        <p>{label("模型", "Target")} · {turnTargetId}</p>
        <p>{parsedOutput?.destination === "gateway" ? label("本地网关", "Local gateway") : label("工作区", "Workspace")} · <code>{location}</code></p>
        {operationId ? <p>{label("操作编号", "Operation")} · <code>{operationId}</code></p> : null}
        {parsedOutput?.recovered === true && (
          <p>{label("已读到上次执行的状态。回执不含原始输出，请到原位置核对结果。",
            "Previous status only. The receipt has no original output. Check the result at its source.")}</p>
        )}
      </div>
      <details className="mt-2 text-xs leading-6 text-slate-200" open={needsReview}>
        <summary className="cursor-pointer">{label("执行参数", "Parameters")}</summary>
        <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words">{publicToolDetails(effectiveParameters)}</pre>
      </details>

      {diffPreview && !(needsReview && repairPatch) ? (
        <div className="mt-3 rounded-xl border border-cyan-400/20 bg-cyan-400/5 px-3 py-3">
          <p className="text-[11px] uppercase tracking-[0.22em] text-cyan-300">
            {uiText.diffPreview}
          </p>
          <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words text-xs leading-6 text-cyan-50">
            {diffPreview}
          </pre>
        </div>
      ) : null}

      {policyReason ? (
        <div className="mt-3 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-3">
          <p className="text-[11px] uppercase tracking-[0.22em] text-slate-400">
            {label("执行限制", "Restrictions")}
          </p>
          <p className="mt-2 text-xs leading-6 text-slate-200">
            {policyReason}
          </p>
        </div>
      ) : null}

      {repairPatch ? (
        <div className="mt-3 rounded-xl border border-sky-400/20 bg-sky-400/10 px-3 py-3">
          <p className="text-[11px] uppercase tracking-[0.22em] text-sky-300">
            {needsReview ? label("原补丁预检失败。批准后将按以下修复内容直接改写文件。", "Preview failed. Approval will rewrite files using this repair.") : uiText.repairPatch}
          </p>
          <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words text-xs leading-6 text-sky-50">
            {repairPatch}
          </pre>
        </div>
      ) : null}

      {needsReview ? (
        <div className="mt-3 space-y-2 rounded-xl border border-amber-400/25 px-3 py-3 text-xs leading-5 text-amber-100">
          {canDecide ? (
            <p>{label("批准后会立即修改工作区。若需修改参数，请拒绝本次操作，再发起新请求。", "Approval changes your workspace immediately. To edit the arguments, reject this action and request a new one.")}</p>
          ) : state === "expired" ? (
            <p>{label("请先核对执行结果。仍需操作时，请重新发起审批。", "Check the result before requesting a new approval.")}</p>
          ) : state === "executing" ? (
            <p>{label("操作正在执行。查询结果不会再次提交。", "In progress. Checking the result will not repeat this action.")}</p>
          ) : (
            <p>{label("请核对文件或命令记录，确认结果前不要重复提交。", "Check the file or command history before submitting again.")}</p>
          )}
          {expiresAt && canDecide ? <p>{label("审批截止", "Review by")} · {new Date(expiresAt).toLocaleString(locale)}</p> : null}
          <div className="flex flex-wrap gap-2">
            {canDecide ? (
              <>
                <button type="button" disabled={locked} onClick={() => void decide("approve")}
                  className="rounded-lg bg-emerald-400 px-3 py-1.5 font-semibold text-slate-950 hover:bg-emerald-300 disabled:opacity-50">
                  {busy("approve") ? uiText.approving : repairPatch ? label("批准修复并写入", "Approve repair") : label("批准并执行", "Approve and run")}
                </button>
                <button type="button" disabled={locked} onClick={() => void decide("reject")}
                  className="rounded-lg border border-rose-400/30 px-3 py-1.5 text-rose-100 hover:bg-rose-400/20 disabled:opacity-50">
                  {busy("reject") ? uiText.rejecting : label("拒绝", "Reject")}
                </button>
              </>
            ) : null}
            {canQuery ? (
              <button type="button" disabled={locked} onClick={() => void decide("status")}
                className="rounded-lg border border-white/15 px-3 py-1.5 text-slate-100 hover:bg-white/10 disabled:opacity-50">
                {busy("status") ? label("查询中…", "Checking…") : label("查询结果", "Check result")}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {canResumeToolRun(toolRun) ? (
        <button type="button" disabled={locked}
          onClick={() => void onResumeAgent(turnIndex, turnId, turnTargetId, toolRun, { approvalContext: Boolean(parsedOutput?.confirmationUsed) })}
          className="mt-3 rounded-lg border border-white/10 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/10 disabled:opacity-50">
          {readOnly ? label("仅总结执行结果", "Summarize result only") : label("从该步骤继续", "Continue from here")}
        </button>
      ) : null}

      {contentPreview ? (
        <div className="mt-3 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-3">
          <p className="text-[11px] uppercase tracking-[0.22em] text-slate-400">
            {uiText.contentPreview}
          </p>
          <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words text-xs leading-6 text-slate-200">
            {contentPreview}
          </pre>
        </div>
      ) : null}

      {fileEvidence ? (
        <div className="mt-3 border border-cyan-300/20 bg-cyan-300/10 px-3 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-cyan-200">
              {isEnglish ? "File evidence" : "文件证据"}
            </p>
            <code className="border border-cyan-300/20 bg-black/20 px-2 py-1 text-[11px] text-cyan-50">
              {fileEvidence.citation}
            </code>
          </div>
          <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words text-xs leading-6 text-cyan-50">
            {fileEvidence.numberedContent}
          </pre>
        </div>
      ) : null}

      {verification.length ? (
        <div className="mt-3 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-3">
          <p className="text-[11px] uppercase tracking-[0.22em] text-slate-400">
            {uiText.verification}
          </p>
          <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-words text-xs leading-6 text-slate-200">
            {JSON.stringify(verification, null, 2)}
          </pre>
        </div>
      ) : null}

      {rejectArtifacts.length ? (
        <div className="mt-3 rounded-xl border border-amber-400/20 bg-amber-400/10 px-3 py-3">
          <p className="text-[11px] uppercase tracking-[0.22em] text-amber-300">
            {uiText.rejectArtifacts}
          </p>
          <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-words text-xs leading-6 text-amber-50">
            {JSON.stringify(rejectArtifacts, null, 2)}
          </pre>
        </div>
      ) : null}

      {initialFailure && typeof initialFailure === "object" ? (
        <div className="mt-3 rounded-xl border border-rose-400/20 bg-rose-400/10 px-3 py-3">
          <p className="text-[11px] uppercase tracking-[0.22em] text-rose-300">
            {uiText.initialFailure}
          </p>
          <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-words text-xs leading-6 text-rose-100">
            {JSON.stringify(initialFailure, null, 2)}
          </pre>
        </div>
      ) : null}

      {repairAttempt && typeof repairAttempt === "object" ? (
        <div className="mt-3 rounded-xl border border-rose-400/20 bg-rose-400/10 px-3 py-3">
          <p className="text-[11px] uppercase tracking-[0.22em] text-rose-300">
            {uiText.repairAttempt}
          </p>
          <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-words text-xs leading-6 text-rose-100">
            {JSON.stringify(repairAttempt, null, 2)}
          </pre>
        </div>
      ) : null}

      {stdout ? (
        <div className="mt-3 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-3">
          <p className="text-[11px] uppercase tracking-[0.22em] text-slate-400">
            {uiText.standardOutput}
          </p>
          <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-words text-xs leading-6 text-slate-200">
            {stdout}
          </pre>
        </div>
      ) : null}

      {stderr ? (
        <div className="mt-3 rounded-xl border border-rose-400/20 bg-rose-400/5 px-3 py-3">
          <p className="text-[11px] uppercase tracking-[0.22em] text-rose-300">
            {uiText.standardError}
          </p>
          <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-words text-xs leading-6 text-rose-100">
            {stderr}
          </pre>
        </div>
      ) : null}

      {errorText ? (
        <div className="mt-3 rounded-xl border border-rose-400/20 bg-rose-400/5 px-3 py-3 text-xs leading-6 text-rose-100">
          {errorText}
        </div>
      ) : null}

      {!needsReview ? (
        <details className="mt-3 text-xs leading-6 text-slate-300">
          <summary className="cursor-pointer">{label("查看返回内容", "View response")}</summary>
          <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words">{parsedOutput ? publicToolDetails(parsedOutput) : toolRun.output}</pre>
        </details>
      ) : null}
    </div>
  );

  const reviewable = !needsReview || state === "executing" || state === "unknown" || busy("approve") || busy("reject");
  if (!readOnly || !reviewable || state === "expired" || state === "cancelled" || !isToolOperationId(operationId)) return card;
  return (
    <ReconcileToolReceipt key={operationId} locale={locale} operationId={operationId}
      turn={turnIndex + 1} step={toolRunIndex + 1}>
      {card}
    </ReconcileToolReceipt>
  );
}
