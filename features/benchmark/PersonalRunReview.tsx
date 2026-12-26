"use client";

import { UpgradeRegressionControl } from "./UpgradeRegressionControl";
import { isClippedAnswer } from "./answer-completeness";
import React, { useEffect, useRef, useState } from "react";
import type { AgentBenchmarkPromptSet, AgentBenchmarkSample } from "@/lib/agent/types";
import { BENCHMARK_OUTPUT_LIMIT } from "@/lib/agent/benchmark-personal-json";
import { BENCHMARK_HISTORY_API_PATH, type BenchmarkAnswerPage } from "./contracts";

function checkText(value: string, kind: string, isEnglish: boolean) {
  if (isEnglish) return value;
  if (kind === "parse") {
    const labels: Record<string, string> = {
      "Markdown fence": "回答外层含 Markdown 代码围栏", "duplicate JSON key": "JSON 字段重复",
      "duplicate top-level key": "顶层字段重复", "invalid JSON": "无法解析为 JSON", "JSON object": "JSON 对象",
    };
    if (value.startsWith("top-level ")) return "顶层类型为 " + value.slice(10);
    return labels[value] || value;
  }
  if (value === "missing") return "缺少此项";
  if (value === "integer exceeds safe precision") return "整数超出安全精度";
  return value === "number out of range" ? "数值超出可表示范围" : value;
}

function RuleResult({ evaluation, passed, title, isEnglish }: {
  evaluation: NonNullable<AgentBenchmarkSample["evaluation"]>;
  passed?: boolean | null; title: string; isEnglish: boolean;
}) {
  const kinds = isEnglish
    ? { parse: "Whole response", keys: "Exact keys", type: "Field type", value: "Field value", amount: "Amount" }
    : { parse: "整段解析", keys: "精确键集合", type: "字段类型", value: "字段值", amount: "金额" };
  const statuses = isEnglish
    ? { pass: "Pass", fail: "Fail", unchecked: "Unchecked" }
    : { pass: "通过", fail: "未通过", unchecked: "未判定" };
  const verdict = evaluation.status !== "scored" || passed == null ? (isEnglish ? "Needs review" : "待复核") : statuses[passed ? "pass" : "fail"];
  return <div className="my-2 border-l-2 border-slate-600 pl-2 text-xs">
    <p className="font-semibold">{title} · {verdict}</p>
    {evaluation.evaluatorId === "choice-v1" ? <p>
      {isEnglish ? "Answer key" : "预期选项"} <bdi>{evaluation.extractedGold?.join(", ") || "—"}</bdi>{" · "}
      {isEnglish ? "Parsed choice" : "提取选项"} <bdi>{evaluation.extractedPrediction?.join(", ") ||
        (evaluation.status === "scored" ? (isEnglish ? "Invalid format" : "格式无效") : "—")}</bdi>
    </p> : evaluation.checks ? <ul>{evaluation.checks.map((c, index) => <li key={index} className="break-words">
      {statuses[c.status]} · {kinds[c.kind]} {c.differencePath ?? c.key} · {isEnglish ? "Expected" : "预期"} {checkText(c.expected, c.kind, isEnglish)}
      {c.actual !== undefined && <> · {isEnglish ? "Actual" : "实际"} {checkText(c.actual, c.kind, isEnglish)}</>}
      {c.reason === "unsafe-integer" && <> · {isEnglish ? "Cannot verify integer precision. Quote long identifiers and compare them as strings." : "此整数无法精确复核，请给长编号加引号，按文本比较。"}</>}
    </li>)}</ul> : <p>{evaluation.rationale}</p>}
    <p className="mt-1 break-all text-slate-400">{evaluation.evaluatorId} v{evaluation.evaluatorVersion} · {evaluation.configId}</p>
  </div>;
}

type SavedSample = BenchmarkAnswerPage["results"][number]["samples"][number];

function incomplete(sample: SavedSample) {
  return isClippedAnswer(sample) || !sample.outputText ||
    (sample.outputTruncated !== false && sample.outputText.length >= BENCHMARK_OUTPUT_LIMIT);
}

function RecordedAnswer({ sample, isEnglish, rescoring }: {
  rescoring: boolean;
  sample?: SavedSample;
  isEnglish: boolean;
}) {
  if (!sample) return <p>{isEnglish ? "Not measured" : "未测"}</p>;
  if (sample.skipped) return <p className="text-slate-400">{isEnglish ? "Skipped" : "已跳过"}{sample.warning && " · " + sample.warning}</p>;
  const answer = sample.outputText || sample.outputPreview;
  return (
    <>
      {!sample.ok && <p className="text-amber-200">{sample.warning || (isEnglish ? "Run failed" : "运行失败")}</p>}
      {sample.evaluation ? <RuleResult evaluation={sample.evaluation} passed={sample.ok ? sample.passed : null} title={isEnglish ? "Original scoring" : "运行时判分"} isEnglish={isEnglish} /> :
        <p className="text-xs text-slate-400">{sample.ok && typeof sample.passed === "boolean"
          ? (isEnglish ? "Recorded rule verdict" : "历史规则判定") + " · " + (sample.passed ? (isEnglish ? "Pass" : "通过") : (isEnglish ? "Fail" : "未通过"))
          : (isEnglish ? "Original answer unscored" : "原答卷未评分")}</p>}
      {sample.rescore?.evaluation ? <RuleResult evaluation={sample.rescore.evaluation} passed={sample.rescore.passed} title={rescoring ? (isEnglish ? "Rescore" : "按所选版本复判") : (isEnglish ? "Original rule replay" : "按原规则复核")} isEnglish={isEnglish} /> :
        rescoring && <p className="text-xs text-slate-400">{isEnglish ? "No matching rule for this question and prompt." : "所选版本没有匹配的规则。"}</p>}
      {sample.ok && <p className="text-xs text-slate-400">{isEnglish ? "Finish reason" : "停止原因"} · {(!sample.finishReason || sample.finishReason === "unknown") ? (isEnglish ? "Unknown" : "未知") : sample.finishReason}
        {sample.outputBudgetTokens !== undefined && <> · {isEnglish ? "Requested output limit" : "请求输出上限"} {sample.outputBudgetTokens} tokens</>}</p>}
      {sample.firstVisibleTokenLatencyMs !== undefined && <p className="text-xs text-slate-400">
        {sample.firstTokenLatencyMs != null && <>{isEnglish ? "First streamed token" : "首个流式片段"} {sample.firstTokenLatencyMs} ms · </>}
        {isEnglish ? "First visible text" : "首个可见字"} {sample.firstVisibleTokenLatencyMs === null
          ? (isEnglish ? "not observed" : "未观察到") : sample.firstVisibleTokenLatencyMs + " ms"}
      </p>}
      {answer?.trim() ? (
        <>
          {incomplete(sample) && (
            <p className="text-xs text-slate-400">
              {isEnglish ? "Incomplete input or answer. Check context and output limits before retesting." : "输入或回答可能不完整。请核对上下文和输出上限，重测后再收录错例。"}
            </p>
          )}
          <p dir="auto" className="mt-1 whitespace-pre-wrap break-words text-slate-200">{answer}</p>
        </>
      ) : sample.ok ? <p>{sample.finishReason === "length"
          ? (isEnglish ? "The model reached its output limit before producing a visible answer. Try increasing the per-question output budget." : "已达输出上限，没有可见回答。可调高每题上限后重测。")
          : (isEnglish ? "No answer text recorded" : "未记录回答文本")}</p> : null}
    </>
  );
}

export function PersonalRunReview({ logId, isEnglish, questionCount, sets = [] }: {
  sets?: AgentBenchmarkPromptSet[];
  logId: string; isEnglish: boolean; questionCount?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const [page, setPage] = useState<BenchmarkAnswerPage | null>(null);
  const [requestedOffset, setRequestedOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const ruleSets = sets.filter((set) => set.personalCases?.some((q) => q.jsonRule || q.choiceRule));
  const [ruleSetId, setRuleSetId] = useState("");
  const [originalFailuresOnly, setOriginalFailuresOnly] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);
  useEffect(() => () => activeRequest.current?.abort(), []);

  async function load(offset: number, ruleId = ruleSetId, failuresOnly = originalFailuresOnly) {
    activeRequest.current?.abort();
    const request = new AbortController();
    activeRequest.current = request;
    setRequestedOffset(offset);
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ runId: logId, offset: String(offset) });
      if (ruleId) params.set("ruleSetId", ruleId);
      if (failuresOnly) params.set("filter", "original-failures");
      const response = await fetch(`${BENCHMARK_HISTORY_API_PATH}?${params}`, { cache: "no-store", signal: request.signal });
      if (!response.ok) {
        throw new Error(isEnglish ? "Could not read these recorded answers." : "未能加载历史回答，请重试。");
      }
      const next = await response.json() as BenchmarkAnswerPage;
      if (!request.signal.aborted) setPage(next);
    } catch (cause) {
      if (!request.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  }

  const showLabel = questionCount
    ? (isEnglish ? `Review answers (${questionCount} questions)` : `查看逐题回答（${questionCount} 题）`)
    : (isEnglish ? "Review five answers" : "查看逐题回答");
  return (
    <section className="mt-3 border-t border-white/10 pt-3 text-sm">
      <button type="button" aria-expanded={expanded} onClick={() => {
        setExpanded(!expanded);
        if (expanded) {
          activeRequest.current?.abort();
          setLoading(false);
        } else if (!page || page.offset !== requestedOffset) void load(requestedOffset);
      }} className="rounded-lg border border-amber-300/25 px-3 py-2 text-amber-100">
        {expanded ? (isEnglish ? "Hide answers" : "收起回答") : showLabel}
      </button>
      {expanded && (
        <div className="mt-3 space-y-2">
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={originalFailuresOnly} disabled={page?.originalFailureCount === 0 && !originalFailuresOnly} onChange={(event) => {
              const checked = event.currentTarget.checked;
              setOriginalFailuresOnly(checked);
              setPage(null);
              void load(0, ruleSetId, checked);
            }} />
            {isEnglish ? "Only questions that originally failed" : "只看原始判分未通过或运行失败的题"}
            {page?.originalFailureCount !== undefined && (isEnglish ? ` (${page.originalFailureCount})` : `（${page.originalFailureCount}）`)}
          </label>
          {ruleSets.length > 0 && <label className="block text-xs text-slate-300">{isEnglish ? "Rescore recorded answers with a saved rule version" : "按题包规则重新评分"}
            <select className="ml-2 max-w-full rounded border border-white/15 bg-slate-950 p-1" value={ruleSetId}
              onChange={(event) => { setRuleSetId(event.target.value); setPage(null); void load(requestedOffset, event.target.value); }}>
              <option value="">{isEnglish ? "Original scoring" : "查看原始判分"}</option>
              {ruleSets.map((set) => <option key={set.id} value={set.id}>{set.label} · {set.id.slice(-8)}</option>)}
            </select>
          </label>}
          {loading && <p role="status">{isEnglish ? "Loading answers…" : "正在读取回答…"}</p>}
          {page?.total === 0 && originalFailuresOnly && <p role="status">{isEnglish ? "No execution or rule failures were recorded." : "没有失败或未通过的题目。"}</p>}
          {error && (
            <div role="alert" className="text-amber-200">
              {error} <button type="button" onClick={() => void load(requestedOffset)} className="underline">{isEnglish ? "Retry" : "重试"}</button>
            </div>
          )}
          {page && page.total > page.questions.length && (
            <div className="flex items-center gap-3 text-sm">
              <button type="button" disabled={loading || !page.offset}
                onClick={() => void load(Math.max(0, page.offset - 5))} className="underline disabled:opacity-40">
                {isEnglish ? "Previous questions" : "上一页题目"}
              </button>
              <span aria-live="polite">{page.offset + 1}–{page.offset + page.questions.length} / {page.total}</span>
              <button type="button" disabled={loading || page.offset + page.questions.length >= page.total}
                onClick={() => void load(page.offset + page.questions.length)} className="underline disabled:opacity-40">
                {isEnglish ? "Next questions" : "下一页题目"}
              </button>
            </div>
          )}
          {page?.questions.map((question, index) => (
            <details key={question.itemId} open={index === 0} className="rounded-xl border border-white/10 p-3">
              <summary className="cursor-pointer break-words font-medium text-slate-100">
                {page.questionNumbers?.[index] ?? page.offset + index + 1}. <bdi>{question.prompt}</bdi>
              </summary>
              <p className="mt-2 break-words text-xs text-slate-400"><bdi>{question.scenario}</bdi>{question.choiceRule && <> · <bdi>{question.choiceRule.locale}</bdi></>}</p>
              {question.source && question.source !== question.sourceGroup?.label && <p className="break-words text-xs text-slate-400">
                {isEnglish ? "Source" : "来源"} · {question.source}
              </p>}
              {question.sourceGroupId && <p className="break-words text-xs text-slate-400">
                {question.sourceGroup
                  ? `${isEnglish ? "Document" : "材料"} ${question.sourceGroup.number} · ${question.sourceGroup.label}`
                  : (isEnglish ? "Unassigned in the old set" : "旧版未分组")}
              </p>}
              {question.concern && (
                <p className="mt-1 break-words text-xs text-amber-200">
                  {question.concern.kind === "observed"
                    ? (isEnglish ? "Past mistake" : "曾经出错")
                    : (isEnglish ? "Possible mistake" : "担心出错")} · {question.concern.note}
                </p>
              )}
              {page.results.map((result) => {
                const samples = result.samples.filter((sample) => sample.itemId === question.itemId);
                return (
                  <div key={`${result.targetId}:${result.providerProfile}:${result.thinkingMode}`} className="mt-3 border-t border-white/10 pt-2">
                    <p className="break-words font-medium text-slate-200">{result.targetLabel} · {result.resolvedModel}</p>
                    <p className="text-xs text-slate-400">{[result.providerProfile, result.thinkingMode].filter(Boolean).join(" · ")}</p>
                    {Array.from({ length: page.runs }, (_, repeat) => {
                      const questionNumber = page.questionNumbers?.[index] ?? page.offset + index + 1;
                      const sampleNumber = (questionNumber - 1) * page.runs + repeat + 1;
                      const sample = samples.find(s=>s.run===sampleNumber);
                      return (
                        <div key={repeat} className="mt-2">
                          <p className="text-xs text-slate-400">{isEnglish ? `Round ${repeat + 1}` : `第 ${repeat + 1} 轮`}</p>
                          {question.caseId && sample?.ok && !sample.skipped && sample.outputText?.trim() && !incomplete(sample) &&
                            <UpgradeRegressionControl isEnglish={isEnglish} source={{action:"history",logId,itemId:question.itemId,targetId:result.targetId,profile:result.providerProfile,thinkingMode:result.thinkingMode,run:sampleNumber}} initialReason={sample.passed === false && (!sample.evaluation || sample.evaluation.status === "scored") ? (isEnglish ? "Failed the original rule" : "未通过原判分规则") : ""}/>}
                          <RecordedAnswer rescoring={Boolean(page.ruleSetId)} sample={sample} isEnglish={isEnglish} />
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </details>
          ))}
        </div>
      )}
    </section>
  );
}
