"use client";

import React, { createContext, useContext, useState } from "react";
import Link from "next/link";
import { repairStep, replayAnswer, requestOrdinal, savedTask } from "./answer-repair";
import { previewMaterialDigests } from "./upgrade-planner";
import { sides, type UpgradeSide } from "./upgrade-accounting";
import type { UpgradePair, UpgradeReportInput } from "./upgrade-report";
import { UserManagedEndpointControl } from "./UserManagedEndpointControl";

const link = "text-left text-cyan-200 underline underline-offset-4 hover:text-white disabled:text-slate-400";

// Navigation only. The existing recovery controls retain responsibility for
// confirmation, environment checks and the exact run ID submitted to the server.
export const RepairContext = createContext<{
  project?: string;
  busy: boolean;
  planCalls: number;
  retryCount: number;
  showRetry?: () => void;
  showResume?: () => void;
  showCriteria: () => void;
  editDraft?: () => void;
} | null>(null);

export function showControl(element: HTMLElement | null) {
  if (!element) return;
  if (element instanceof HTMLDetailsElement) element.open = true;
  const focus = element.querySelector("summary") ?? element;
  focus.focus({ preventScroll: true });
  focus.scrollIntoView({ block: "center" });
}

type Props = { input: UpgradeReportInput; pair: UpgradePair; en: boolean };

export function SampleTrace({ input, pair, en }: Props) {
  const t = (zh: string, english: string) => en ? english : zh;
  const project = useContext(RepairContext)?.project;
  const task = savedTask(input, pair);
  const [digest, setDigest] = useState<string>();
  const dash = t("未核实", "Unknown");
  const rule = task?.snapshot.jsonRule;
  return <details className="my-2 break-all text-xs leading-5 text-slate-300" onToggle={e => {
    if (!e.currentTarget.open || !project || !task || task.snapshot.choiceRule || digest) return;
    // Match project exposure hashing. Never include the private digest in diagnostic exports.
    void previewMaterialDigests(project, [task.snapshot]).then(hashes =>
      setDigest(hashes[0].materialDigest)).catch(() => setDigest("—"));
  }}>
    <summary className="cursor-pointer text-cyan-200">{t("题键、修订与尝试记录", "Item key, revision and attempts")}</summary>
    <p>{t("题键", "Item key")} <bdi>{task?.snapshot.choiceRule?.itemKey ?? task?.snapshot.itemId ?? dash}</bdi>
      {" · "}{t("轮次", "Round")} {pair.round} · {t("运行", "Run")} <bdi>{input.log.runId ?? input.log.id}</bdi></p>
    <p>{task?.snapshot.choiceRule ? <>
      {t("题库修订", "Dataset revision")} <bdi>{task.shard?.revision ?? dash}</bdi>
    </> : <>{t("项目内题面摘要", "Project task digest")} · SHA-256 <bdi>{digest ?? (project && task ? "…" : dash)}</bdi></>}
      {" · "}{t("规则", "Rule")} {task?.snapshot.choiceRule?.version ?? (rule ? "JSON v" + rule.version : pair.preference ? t("人工", "Human") : dash)}</p>
    {sides.map((side, i) => {
      const sample = pair[side];
      const grader = sample?.evaluation;
      return <p key={side}>
        {i ? t("候选", "Candidate") : t("当前", "Baseline")} · {t("尝试", "Attempt")} {requestOrdinal(sample) ?? "—"}
        {sample?.resumedFromCheckpoint && t("（复用）", " (reused)")}
        {" · "}{t("判分器", "Grader")} <bdi>{grader ? grader.evaluatorId + " v" + grader.evaluatorVersion : "—"}</bdi>
      </p>;
    })}
    <p>{t("尝试按该侧本轮的实际派发计。缺少记录时显示 —。", "Attempts count dispatches for this model and round. A dash indicates no verified attempt.")}</p>
  </details>;
}

export function AnswerRepair({ input, pair, side, hardFailure, en, showEvidence }: Props & {
  side: UpgradeSide; hardFailure: boolean; showEvidence: () => void;
}) {
  const controls = useContext(RepairContext);
  const [replay, setReplay] = useState<ReturnType<typeof replayAnswer> | null>(null);
  const t = (zh: string, english: string) => en ? english : zh;
  const step = repairStep(pair, side, hardFailure);
  if (!step || step === "review") return null;
  const target = side === "baseline" ? input.baselineId : input.candidateId;
  const sample = pair[side];
  const check = <button className={link} type="button" onClick={showEvidence}>
    {t("核对本题的运行配置", "Check runtime evidence for this task")}
  </button>;
  const settings = controls?.editDraft ? <button className={link} type="button" disabled={controls.busy} onClick={controls.editDraft}>
    {t("沿用题单调整设置", "Adjust settings in a new draft")}
  </button> : check;
  const resume = controls?.showResume ? <button className={link} type="button" disabled={controls.busy} onClick={controls.showResume}>
    {t("检查恢复范围，最多 " + controls.planCalls + " 次调用", "Review recovery · up to " + controls.planCalls + " calls")}
  </button> : settings;
  const retry = controls?.showRetry ? <button className={link} type="button" disabled={controls.busy} onClick={controls.showRetry}>
    {t("核对全卷 " + controls.retryCount + " 次失败请求", "Review failed requests for this run · " + controls.retryCount)}
  </button> : resume;

  function action() {
    switch (step) {
      case "replay":
        return <>
          <button className={link} type="button" onClick={() => setReplay(replayAnswer(input, pair, side))}>
            {t("重判这份原答 · 0 次推理", "Rescore this answer · 0 calls")}
          </button>
          {replay !== null && <div role="status">
            {!replay ? t("缺少对应的题目、规则或完整原答，无法重判。", "Cannot match a saved task, rule and complete answer.") :
              <>
                <p>{replay.passed == null ? t("待人工核实", "Manual check required") : replay.passed ? t("重判通过", "Passed on replay") : t("重判未通过", "Failed on replay")}
                  {" · "}{replay.grader} v{replay.version}
                  {replay.sameGrade === false && t(" · 与原判不同", " · Grade changed")}
                  {!replay.sameVersion && t(" · 判分版本或配置不同", " · Grader version or configuration changed")}
                </p>
                {(!replay.sameGrade || !replay.sameVersion) && replay.checks?.map((c, i) => <p key={i} className="break-words"><bdi>{c.differencePath || c.key || c.kind}</bdi>
                  {" · "}{t("预期", "Expected")} <bdi>{c.expected}</bdi> · {t("实际", "Actual")} <bdi>{c.actual ?? t("缺失", "Missing")}</bdi></p>)}
                <p>{t("按保存的规则在本机复算，原判与建议保持不变。", "Local replay uses the saved rule and leaves the report unchanged.")}</p>
              </>}
          </div>}
        </>;
      case "retry":
        return <><p>{t("先确认服务端已停止处理上次请求。核对后再决定是否补测。", "Confirm the previous request has ended on the server before retrying.")}</p>{retry}</>;
      case "reconnect":
        return <>
          <p>{t("先检查服务和已加载的模型。恢复连接后再补测。", "Check the service and loaded model before retrying.")}</p>
          {target.startsWith("user-endpoint-") ? <UserManagedEndpointControl isEnglish={en} /> :
            <Link className={link} href="/models" target="_blank" rel="noreferrer">{t("打开模型管理", "Open models")}</Link>}
          <div>{retry}</div>
        </>;
      case "resume":
        return <><p>{t("这次没有发送，单独重试失败请求不会补上此题。", "This task was never sent. Retrying failed requests will skip it.")}</p>{resume}</>;
      case "memory":
        return <><p>{t("释放内存后可补测。换用更小的模型或缩短上下文需要另建方案。", "Free memory before retrying. Changing model or context requires a new plan.")}</p>{retry}</>;
      case "incomplete":
        return <>
          <p>{sample?.runtimeEvidence?.inputTruncated
            ? t("输入被截断。扩大上下文，或在新题单中缩短材料。", "Input clipped. Increase the context window or shorten the task in a new draft.")
            : sample?.outputTruncated ? t("只保存了部分原答。请先核对原始记录。", "The saved copy is incomplete. Check the original record.")
              : t("输出不完整。核对输出上限与剩余上下文后重新评测。", "Output incomplete. Check the output limit and remaining context before rerunning.")}</p>
          {settings}
        </>;
      case "inspect":
        return <><p>{t("先核对服务端是否收到请求。缺记录时不能假定发送失败。", "Check whether the server received this request. Delivery is unknown.")}</p>{check}
          {controls?.showResume && <div>{resume}</div>}</>;
      case "manual":
        return <><p>{t("请人工核对原值。超长整数应改用字符串规则，再另建方案。", "Check the original value manually. Use a string rule for long IDs in a new plan.")}</p>{settings}</>;
      case "criteria":
        return <><p>{t("这份回答触发了场景限制，请核对原来的判定条件。", "This answer breached a scenario limit. Review the criteria.")}</p>
          {controls && <button type="button" className={link} onClick={controls.showCriteria}>{t("查看判定条件", "Review criteria")}</button>}</>;
      default:
        return <><p>{t("请核对原题、模型和运行回执。缺项不能通过重判补齐。", "Check the task and runtime record. Rescoring cannot verify missing evidence.")}</p>{check}</>;
    }
  }
  return <div className="space-y-1 break-words border-t border-white/10 pt-2 text-sm text-slate-300">{action()}</div>;
}
