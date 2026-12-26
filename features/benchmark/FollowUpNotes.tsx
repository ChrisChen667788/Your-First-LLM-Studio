"use client";
import { LocalFilePicker } from "@/components/layout/LocalFilePicker";

import { useEffect, useState } from "react";
import {
  linkedRecord,
  markerKey,
  readMarker,
  verifiedDecisions,
  type ReturnDecision,
  type ReturnMarker,
} from "./return-evidence";
import type { UpgradeDetail } from "./upgrade-session";
import {
  followUpLabels,
  feedbackLabels,
  feedbackOptions,
  minimumOpportunities,
  readObservation,
  returnSummary,
  reuseDecision,
  makeFollowUp,
  withFeedback,
  type Feedback,
  type FollowUpResult,
} from "./follow-up";

const style = "max-w-full rounded-lg border border-white/20 bg-slate-900 px-3 py-2 disabled:opacity-50";
const outcomes = Object.keys(followUpLabels) as FollowUpResult[];

const outcomesEn: Record<FollowUpResult, string> = {
  self: "Returned on my own",
  reminded: "Returned after a reminder",
  assisted: "Someone ran it for me",
  declined: "Had a chance, did not reuse",
  none: "No chance to switch",
  lost: "Unable to reach",
};
const feedbackEn: Record<Feedback, string> = {
  changed: "Changed my choice",
  confirmed: "Confirmed my choice",
  unrelated: "No impact on my choice",
  untested: "Did not retest",
  find: "Could not find the report",
  open: "Could not open the report",
  update: "Updating tasks was too hard",
  explain: "Unclear recommendation",
  setup: "Setup problem",
  time: "No time",
  interrupted: "Interrupted before finishing",
  abandoned: "Stopped by choice",
  other: "Other",
};

export function FollowUpNotes({
  marker,
  detail,
  isEnglish = false,
}: {
  marker?: ReturnMarker | null;
  detail?: UpgradeDetail | null;
  isEnglish?: boolean;
}) {
  const t = (zh: string, en: string) => (isEnglish ? en : zh);
  const labels = isEnglish ? outcomesEn : followUpLabels;
  const [selected, select] = useState<Awaited<ReturnType<typeof readObservation>>>();
  const first = selected?.first ?? marker?.first;
  const pair = selected ? ("pair" in selected ? selected.pair : undefined) : marker?.pair;
  const [result, setResult] = useState<FollowUpResult | "">("");
  const [feedback, setFeedback] = useState<Feedback | "">("");
  const options = feedbackOptions(result);
  const [summary, setSummary] = useState<Awaited<ReturnType<typeof returnSummary>>>();
  const [confirmed, setConfirmed] = useState(false);
  const decision = summary && reuseDecision(summary, confirmed, isEnglish);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [choices, setChoices] = useState<ReturnDecision[]>([]);
  const [approved, setApproved] = useState<ReturnDecision>();
  const coverage = pair?.coverage;
  // Only inspect local choices for the report currently being reviewed. A file
  // brought in by the reviewer cannot opt a participant in to sharing a choice.
  useEffect(() => {
    let revision = 0;
    function refresh() {
      const token = ++revision;
      setApproved(undefined);
      setChoices([]);
      if (!expanded || selected || !marker?.pair?.coverage || !detail?.evaluation) return;
      try {
        void verifiedDecisions(localStorage, marker, detail).then(
          (rows) => {
            if (token === revision) setChoices(rows);
          },
          () => {
            /* The optional decision remains unlinked. */
          },
        );
      } catch {
        /* Browser storage unavailable. */
      }
    }
    function onStorage(event: StorageEvent) {
      if (!event.key || event.key === markerKey || event.key.startsWith("personal-decision.v1.")) refresh();
    }
    refresh();
    window.addEventListener("studio:personal-decision", refresh);
    window.addEventListener("storage", onStorage);
    return () => {
      revision++;
      window.removeEventListener("studio:personal-decision", refresh);
      window.removeEventListener("storage", onStorage);
    };
  }, [marker, detail, expanded, selected]);

  async function load(files: File[], mode: "single" | "batch") {
    if (!files.length) return;
    setError("");
    setBusy(true);
    if (mode === "single") {
      setApproved(undefined);
      select(undefined);
      setResult("");
      setFeedback("");
    } else {
      setSummary(undefined);
      setConfirmed(false);
    }
    try {
      if (files.length > 100 || files.some((f) => f.size > 8192)) throw new Error();
      const rows = await Promise.all(files.map(async (f) => JSON.parse(await f.text())));
      if (mode === "batch") setSummary(await returnSummary(rows));
      else {
        const previous = await readObservation(rows[0]);
        if (previous.first.attempt !== "first") throw new Error();
        select(previous);
        setResult(previous.result ?? "");
        setFeedback(previous.feedback ?? "");
      }
    } catch {
      setError(
        mode === "single"
          ? t(
              "请选首次记录或复访记录，单个文件不超过 8 KiB。",
              "Select one first-use or follow-up file, up to 8 KiB.",
            )
          : t(
              "文件格式、大小或结果有冲突。每人只保留一份最终记录，每次最多 100 份，每份不超过 8 KiB。",
              "Invalid or conflicting records. Keep one final version per person, up to 100 files of 8 KiB each.",
            ),
      );
    } finally {
      setBusy(false);
    }
  }

  async function download() {
    if (!first || (!result && !pair)) return;
    setError("");
    setBusy(true);
    try {
      const value =
        pair && (!result || result === "self" || result === "assisted" || result === "reminded")
          ? await linkedRecord(
              { first, pair },
              result || null,
              !selected && approved && detail ? { storage: localStorage, detail, selected: approved } : undefined,
            )
          : result
            ? makeFollowUp(first, result)
            : null;
      if (!value) return;
      if (!selected && JSON.stringify(readMarker(localStorage)) !== JSON.stringify(marker)) throw Error();
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(withFeedback(value, feedback), null, 2)], { type: "application/json" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = "follow-up-" + first.participant.slice(0, 8) + ".json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setApproved(undefined);
      setError(
        t(
          "导出失败，请核对本机记录、选择及下载权限后再试。",
          "Check the local record, your decision and download permission, then try again.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <details
      onToggle={(event) => setExpanded(event.currentTarget.open)}
      className="rounded-xl border border-white/10 p-3 text-sm"
    >
      <summary className="cursor-pointer text-slate-300">
        {t("记录第二次换模", "Record a second comparison")}
      </summary>
      <div className="mt-3 space-y-3">
        <p>
          {t(
            "仅在本机处理。导出含匿名编号、首次体验、复访结果及选填反馈。实测摘要不含题目或原答。",
            "Processed locally. Exports include an anonymous ID, first-use record, follow-up and optional feedback. Summaries exclude tasks and answers.",
          )}
        </p>
        <LocalFilePicker
          label={t("导入一份首次或复访记录", "Import one first-use or follow-up file")}
          disabled={busy}
          onFiles={(files) => load(files, "single")}
        />
        {selected && marker && (
          <button
            type="button"
            className={style}
            onClick={() => {
              select(undefined);
              setResult("");
              setFeedback("");
              setError("");
            }}
          >
            {t("改用本机记录", "Use local record")}
          </button>
        )}
        {first && (
          <p className="text-xs text-slate-400">
            {pair
              ? t(
                  "已关联两份报告，共同实测 " + pair.common + " 题。是否主动复用由参与者说明。",
                  "Two reports share " + pair.common + " measured tasks. Initiative is self-reported.",
                )
              : t("仅记录自报结果，尚无关联的运行凭据。", "Self-report only. No paired run record.")}
          </p>
        )}
        {pair && coverage && (
          <div className="space-y-2 rounded-lg bg-white/5 p-3 text-sm">
            <p>
              {pair.before.pack === pair.after.pack ? t("沿用原包", "Same pack") : t("同系列修订", "Revised pack")}
              {" · "}
              {t("共同私题", "Shared personal tasks")} {coverage.privateCommon}
              {" · "}
              {coverage.required
                ? t("可核实的必测旧错", "Required retests verified") +
                  " " +
                  coverage.covered +
                  " / " +
                  coverage.required
                : t("无适用旧错", "No applicable failures")}
            </p>
            {selected ? (
              <p>{t("重新导出导入文件时不附个人决定。", "Imported decisions are omitted on re-export.")}</p>
            ) : choices.length ? (
              <label className="block">
                {t("自愿关联本轮最终决定", "Optionally link a final decision")}
                <select
                  className={style + " block mt-1"}
                  disabled={busy}
                  value={approved?.index ?? ""}
                  onChange={(e) => setApproved(choices.find((c) => String(c.index) === e.target.value))}
                >
                  <option value="">{t("不关联", "Do not link")}</option>
                  {choices.map((c) => (
                    <option key={c.index} value={c.index}>
                      {c.scenario} ·{" "}
                      {c.choice === 1
                        ? t("换用候选", "Switch")
                        : c.choice === 2
                          ? t("保留当前", "Keep current")
                          : t("两者都不用", "Neither")}
                      {c.pairId && t(" · 已指定影响题", " · Task selected")}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p>
                {t(
                  "在本次报告中，为有共同私题的场景保存最终决定后，可自愿关联。",
                  "Open the second report and save a final decision for a scenario with a shared personal task to link it.",
                )}
              </p>
            )}
            {approved && (
              <p className="text-xs text-slate-300">
                {t(
                  "只导出已作决定和是否指定影响题。选项、场景与题号不会导出。选择「不关联」即可撤回本次授权。",
                  "Only the presence of a decision and of a selected task are shared. The choice, scenario and task ID stay local. Select Do not link to withdraw.",
                )}
              </p>
            )}
          </div>
        )}
        {first && (
          <div className="flex flex-wrap items-center gap-3">
            <span>
              {first.kind === "participant" ? t("参与者", "Participant") : t("内部演练", "Internal rehearsal")} ·{" "}
              {first.participant.slice(0, 8)}
            </span>
            <label>
              {t("复访结果", "Follow-up outcome")}{" "}
              <select
                className={style}
                value={result}
                disabled={busy}
                onChange={(e) => {
                  setResult(e.target.value as FollowUpResult | "");
                  setFeedback("");
                }}
              >
                <option value="">{pair ? t("未说明", "Not stated") : t("请选择", "Choose")}</option>
                {outcomes
                  .filter((k) => !pair || ["self", "reminded", "assisted"].includes(k))
                  .map((k) => (
                    <option key={k} value={k}>
                      {labels[k]}
                    </option>
                  ))}
              </select>
            </label>
            {options && (
              <label>
                {result === "declined"
                  ? t("未复用的原因", "Reason for not returning")
                  : t("旧错的影响", "Effect of past failures")}
                {t("（可选）", " (optional)")}{" "}
                <select
                  className={style}
                  value={feedback}
                  disabled={busy}
                  onChange={(e) => setFeedback(e.target.value as Feedback | "")}
                >
                  <option value="">{t("不填写", "Skip")}</option>
                  {Object.entries(options).map(([key, label]) => (
                    <option key={key} value={key}>
                      {isEnglish ? feedbackEn[key as Feedback] : label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button type="button" className={style} disabled={(!result && !pair) || busy} onClick={download}>
              {pair ? t("导出复用凭据", "Export linked runs") : t("导出复访记录", "Export follow-up")}
            </button>
          </div>
        )}
        {first && (
          <p className="text-xs text-slate-400">
            {first.seconds.length < 4
              ? t(
                  "首次记录缺少「首次比较」这一步。请导入完成比较后的记录，才能计入换模机会。",
                  "Import a completed first comparison to count a switch opportunity.",
                )
              : t(
                  "收到提醒前已经自己打开旧报告，才算主动复用。遇到新候选却没回来，也请记录。",
                  "Only count a return as voluntary if it happened before a reminder. Record missed opportunities too.",
                )}
          </p>
        )}
        <div className="space-y-2 border-t border-white/10 pt-3">
          <LocalFilePicker
            label={t("汇总首次与复访记录", "Summarize first-use and follow-up files")}
            disabled={busy}
            multiple
            onFiles={(files) => load(files, "batch")}
          />
          <p className="text-xs text-slate-400">
            {t(
              "同一次汇总请选齐所有文件。按匿名编号去重，排除内部演练，无机会和失访单列。至少核实 " +
                minimumOpportunities +
                " 人后再看复用率。",
              "Select the entire batch. IDs are deduplicated and rehearsals excluded. Confirm at least " +
                minimumOpportunities +
                " real opportunities to see rates.",
            )}
          </p>
          {summary && decision && (
            <div role="status" className="space-y-2">
              <strong>
                {!summary.opportunities ? (
                  t(
                    "暂无可确认的换模机会，无法计算复用率。",
                    "No confirmed opportunity to switch. No rate available.",
                  )
                ) : decision.rate === null ? (
                  <>
                    {t("有换模机会", "Opportunities")} {summary.opportunities}
                    {t(" 人", "")}
                  </>
                ) : (
                  <>
                    {t("自报主动复用", "Voluntary returns")} {summary.totals.self} / {summary.opportunities}
                    {t(" 人（", " (")}
                    {(decision.rate * 100).toFixed(1)}%{t("）", ")")}
                  </>
                )}
              </strong>
              {decision.remaining > 0 ? (
                <p>
                  {t(
                    "还需 " + decision.remaining + " 人有换模机会。继续收集，暂不判断。",
                    decision.remaining + " more opportunities needed.",
                  )}
                </p>
              ) : (
                <label className="block">
                  <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />{" "}
                  {t(
                    "已核实这 " + summary.opportunities + " 人各自有真实换模机会，无重复参与者",
                    "I confirmed " + summary.opportunities + " distinct people with real opportunities to switch.",
                  )}
                </label>
              )}
              {decision.action && <p>{decision.action}</p>}
              {!!summary.incomplete && (
                <p>
                  {t("首次比较记录不全，暂不计入", "Incomplete first comparisons excluded")} · {summary.incomplete}
                </p>
              )}
              {summary.opportunities > 0 && (
                <>
                  <p>
                    {isEnglish
                      ? "Two recorded runs " +
                        summary.linked +
                        " · Self-reported voluntary returns among them " +
                        summary.linkedSelf +
                        " · Self-report only " +
                        (summary.totals.self - summary.linkedSelf)
                      : "有运行凭据 " +
                        summary.linked +
                        " 人，其中自报主动复用 " +
                        summary.linkedSelf +
                        " 人。仅自报主动复用 " +
                        (summary.totals.self - summary.linkedSelf) +
                        " 人。"}
                    {summary.unknownOrigin > 0 &&
                      t(
                        "有 " + summary.unknownOrigin + " 人未说明复用方式，计入换模机会，未计入主动复用。",
                        " Unknown initiative " + summary.unknownOrigin + " counts as opportunities only.",
                      )}
                  </p>
                  <p className="font-medium">
                    {t("严格完成", "Verified completions")} {summary.strict}
                    {decision.strictRate != null
                      ? " / " + summary.opportunities + " (" + (decision.strictRate * 100).toFixed(1) + "%)"
                      : t(" 人", "")}
                  </p>
                  <p>
                    {t("其中无适用旧错", "No applicable failures")} {summary.noFailures} ·{" "}
                    {t("指定了影响题", "Selected a task")} {summary.withSample}
                  </p>
                  <p>
                    {t("旧错覆盖不全", "Incomplete retests")} {summary.incompleteCoverage} ·{" "}
                    {t("未关联最终决定", "No linked decision")} {summary.withoutDecision} ·{" "}
                    {t("凭据不足", "Unknown evidence")} {summary.unknownEvidence}
                  </p>
                  <p className="text-xs text-slate-400">
                    {t(
                      "严格完成只统计主动复用、新候选、共同私题双侧实测、必测旧错都有可判原答，且自愿关联最终决定的人。未关联不代表放弃。",
                      "A verified completion requires a voluntary return, a new candidate, fresh paired personal tasks, all required retests and an opt-in final decision. Missing consent does not imply abandonment.",
                    )}
                  </p>
                </>
              )}
              <dl className="grid gap-2 sm:grid-cols-2 md:grid-cols-3">
                {outcomes.map((k) => (
                  <div className="flex justify-between gap-2" key={k}>
                    <dt>{labels[k]}</dt>
                    <dd>
                      {summary.totals[k]}
                      {t(" 人", "")}
                    </dd>
                  </div>
                ))}
              </dl>
              {Object.keys(summary.reasons).length > 0 && (
                <ul className="text-sm">
                  {Object.entries(feedbackLabels).map(
                    ([key, label]) =>
                      summary.reasons[key as Feedback] && (
                        <li key={key}>
                          {isEnglish ? feedbackEn[key as Feedback] : label} · {summary.reasons[key as Feedback]}
                          {t(" 人", "")}
                        </li>
                      ),
                  )}
                </ul>
              )}
              <p>
                {t(
                  "参与者 " +
                    summary.participants +
                    " 人 · 待复访 " +
                    summary.pending +
                    " 人 · 内部复访演练 " +
                    summary.internal +
                    " 人",
                  "Participants " +
                    summary.participants +
                    " · Awaiting follow-up " +
                    summary.pending +
                    " · Rehearsals " +
                    summary.internal,
                )}
              </p>
              <p className="text-xs text-slate-400">
                {t(
                  "提醒后复用、他人代跑和有机会未使用都计入分母。文件校验无法确认身份或判断参与者是否主动复用。",
                  "Reminded, assisted and missed opportunities count. Files cannot verify identity or initiative.",
                )}
              </p>
            </div>
          )}
        </div>
        <div className="space-y-1 border-t border-white/10 pt-3 text-sm">
          <a
            href="https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/19"
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-4"
          >
            {t("反馈第二次换模的经历", "Share your second comparison experience")} ↗
          </a>
          <p className="text-xs text-slate-400">
            {t(
              "GitHub 回复公开可见。只需描述任务类型、是否回看旧报告以及原因。请勿附上导出文件、编号或原答。",
              "GitHub replies are public. Describe the task and whether you reopened the report. Keep files, IDs and answers private.",
            )}
          </p>
        </div>
        {error && <p role="alert">{error}</p>}
      </div>
    </details>
  );
}
