"use client";
import { useLocale } from "@/components/layout/LocaleProvider";
import { LocalFilePicker } from "@/components/layout/LocalFilePicker";
import type { UpgradeDetail } from "./upgrade-session";
import { confirmReturn, markerKey, readMarker, rememberComparison, type ReturnMarker } from "./return-evidence";
import { FollowUpNotes } from "./FollowUpNotes";
import { useEffect, useState } from "react";
import {
  insight,
  issues,
  receiptSchema,
  trialSchema,
  steps,
  summarizeObservations,
  type FirstUseReceipt,
} from "./first-use";

const key = "studio.first-use.v1";
type Trial = FirstUseReceipt & { started: number };
const style = "rounded-lg border border-white/20 bg-slate-900 px-3 py-2 disabled:opacity-50";
export function FirstUseNotes({ detail }: { detail?: UpgradeDetail | null }) {
  const { locale } = useLocale();
  const isEnglish = !locale.startsWith("zh");
  const t = (zh: string, en: string) => (isEnglish ? en : zh);
  const stepNames = isEnglish
    ? ["Received", "Opened", "Tasks imported", "First comparison", "Answer found"]
    : steps;
  const problems = isEnglish
    ? [
        "None",
        "Missing dependency",
        "Folder or port",
        "Task import",
        "Model connection",
        "Unclear recommendation",
        "Original answer not found",
        "Other",
      ]
    : issues;
  const outcomes = isEnglish ? ["Unsure", "Can point to an answer", "Can explain a gap"] : insight;
  const [marker, setMarker] = useState<ReturnMarker | null>(null);
  const [unreadable, setUnreadable] = useState(false);
  const [binding, setBinding] = useState(false);
  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        if (detail?.evaluation) await confirmReturn(localStorage, detail);
        if (active) {
          setMarker(readMarker(localStorage));
          setUnreadable(false);
        }
      } catch {
        if (active) {
          setMarker(null);
          setUnreadable(true);
        }
      }
    }
    void refresh();
    const sync = (event: StorageEvent) => {
      if (!event.key || event.key === markerKey) void refresh();
    };
    window.addEventListener("storage", sync);
    return () => {
      active = false;
      window.removeEventListener("storage", sync);
    };
  }, [detail]);
  const [row, set] = useState<Trial | null>(null);
  const [readError, setReadError] = useState(false);
  const recorded = row?.attempt === "first" && marker?.first.participant === row.participant;
  const [message, show] = useState("");
  const [results, display] = useState("");
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(key);
      if (raw) set(trialSchema.parse(JSON.parse(raw)));
    } catch {
      setReadError(true);
    }
  }, []);
  function save(next: Trial | null) {
    set(next);
    setReadError(false);
    show("");
    try {
      if (next) sessionStorage.setItem(key, JSON.stringify(next));
      else sessionStorage.removeItem(key);
    } catch {
      show(t("浏览器无法保存，请先导出记录。", "Browser storage unavailable. Export a copy."));
    }
  }
  function start(previous?: Trial) {
    save({
      schema: key,
      started: Date.now(),
      participant: previous?.participant ?? crypto.randomUUID(),
      kind: previous?.kind ?? "internal",
      attempt: previous ? "retest" : "first",
      seconds: [0],
      blockedAt: null,
      problem: "无",
      helped: false,
      outcome: insight[0],
    });
  }
  async function remember(trial: Trial) {
    if (!detail || binding) return;
    setBinding(true);
    try {
      const { started: _started, ...receipt } = trial;
      setMarker(await rememberComparison(localStorage, receipt, detail));
      show("");
    } catch (error) {
      show(
        t(
          error instanceof Error && error.name === "Error" ? error.message : "无法保存，请改用手动复访。",
          "Could not link the first record. Check browser storage and use a completed comparison with verified, grouped personal tasks.",
        ),
      );
    } finally {
      setBinding(false);
    }
  }
  function clear() {
    try {
      localStorage.removeItem(markerKey);
      setMarker(null);
      setUnreadable(false);
      if (recorded) save(null);
      display("");
    } catch {
      setUnreadable(true);
    }
  }
  function download(trial: Trial) {
    const { started, ...receipt } = trial;
    const checked = receiptSchema.safeParse(receipt);
    if (!checked.success) {
      show(
        t(
          "请检查受阻步骤与原因，按顺序记录用时。指出原答前需完成最后一步。",
          "Check the blocked step, reason and elapsed times. Record the last step before confirming an answer.",
        ),
      );
      return;
    }
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(checked.data, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "first-use-" + trial.attempt + "-" + started + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  }
  return (
    <>
      <details className="rounded-xl border border-white/10 p-3 text-sm">
        <summary className="cursor-pointer text-slate-300">
          {t("自愿记录首次体验", "Record first use (optional)")}
        </summary>
        <div className="mt-3 space-y-3">
          <p>
            {t(
              "从收到安装包开始计时，可补填累计秒数。请在关闭标签页前导出记录。正式参与者请选择「外部参与者」，内部演练单列。记录不含姓名、设备、模型或题目。",
              "Start at download or enter elapsed seconds. Export before closing the tab. Choose External participant for an independent trial. Names, hardware, models and prompts are excluded.",
            )}
          </p>
          {!row ? (
            <button className={style} onClick={() => start()}>
              {t("开始记录", "Start recording")}
            </button>
          ) : (
            <>
              <fieldset disabled={recorded || binding} className="min-w-0 space-y-3 disabled:opacity-75">
                <div className="flex flex-wrap items-center gap-3">
                  <label>
                    {t("类型", "Type")}{" "}
                    <select
                      className={style}
                      value={row.kind}
                      disabled={row.attempt === "retest" || marker?.first.participant === row.participant}
                      onChange={(e) => save({ ...row, kind: e.target.value as Trial["kind"] })}
                    >
                      <option value="internal">{t("内部演练", "Internal rehearsal")}</option>
                      <option value="participant">{t("外部参与者", "External participant")}</option>
                    </select>
                  </label>
                  <span>
                    {row.attempt === "first"
                      ? t("初测", "First trial")
                      : t("同一参与者复测", "Retest for the same person")}
                  </span>
                  {stepNames.map((step, i) =>
                    i < row.seconds.length ? (
                      <label key={step}>
                        {step}{" "}
                        <input
                          type="number"
                          aria-label={step + t("累计秒数", " elapsed seconds")}
                          className={style + " w-24"}
                          min="0"
                          value={row.seconds[i]}
                          disabled={i === 0}
                          onChange={(e) => {
                            const seconds = row.seconds.slice();
                            seconds[i] = Number(e.target.value);
                            save({
                              ...row,
                              seconds,
                              started: row.started + (row.seconds.at(-1)! - seconds.at(-1)!) * 1000,
                            });
                          }}
                        />{" "}
                        {t("秒", "s")}
                      </label>
                    ) : i === row.seconds.length ? (
                      <button
                        key={step}
                        className={style}
                        onClick={() =>
                          save({
                            ...row,
                            seconds: [...row.seconds, Math.max(0, Math.round((Date.now() - row.started) / 1000))],
                          })
                        }
                      >
                        {t("记录", "Record ")}
                        {step}
                      </button>
                    ) : null,
                  )}
                </div>
                <div className="flex flex-wrap gap-3">
                  <label>
                    {t("受阻步骤", "Blocked step")}{" "}
                    <select
                      className={style}
                      value={row.blockedAt ?? ""}
                      onChange={(e) =>
                        save({
                          ...row,
                          blockedAt: e.target.value === "" ? null : Number(e.target.value),
                          problem: e.target.value === "" ? "无" : row.problem,
                        })
                      }
                    >
                      <option value="">{t("无", "None")}</option>
                      {stepNames.map((s, i) => (
                        <option key={s} value={i}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t("原因", "Reason")}{" "}
                    <select
                      className={style}
                      value={row.problem}
                      onChange={(e) => save({ ...row, problem: e.target.value as Trial["problem"] })}
                    >
                      {issues.map((s, index) => (
                        <option key={s} value={s}>
                          {problems[index]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t("理解程度", "Understanding")}{" "}
                    <select
                      className={style}
                      value={row.outcome}
                      onChange={(e) => save({ ...row, outcome: e.target.value as Trial["outcome"] })}
                    >
                      {insight.map((s, index) => (
                        <option key={s} value={s}>
                          {outcomes[index]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={row.helped}
                      onChange={(e) => save({ ...row, helped: e.target.checked })}
                    />{" "}
                    {t("曾请求帮助", "Asked for help")}
                  </label>
                </div>
              </fieldset>
              {recorded && (
                <p className="text-xs text-slate-400">
                  {t(
                    "首次记录已固定。现在可以导出，复测时会沿用同一编号。清除本机复用记录也会清除此页的首次记录。",
                    "First-use record saved. Retests use the same ID. Clearing follow-up also clears this first-use entry.",
                  )}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <button className={style} disabled={binding} onClick={() => download(row)}>
                  {t("导出本轮记录", "Export this trial")}
                </button>
                <button
                  className={style}
                  disabled={binding}
                  onClick={() => {
                    if (download(row)) start(row);
                  }}
                >
                  {t("导出并开始复测", "Export and start retest")}
                </button>
                <button className={style} disabled={binding} onClick={() => save(null)}>
                  {t("清除本页记录", "Clear this trial")}
                </button>
              </div>
            </>
          )}
          {!marker && !unreadable && row?.attempt === "first" && (
            <div className="space-y-2 border-t border-white/10 pt-3">
              <p>
                {t(
                  "可选。先核对首次记录，保存后这些信息会固定。匿名记录和报告摘要只留在此浏览器，不含题目或回答。",
                  "Optional. Check the first-use entry before saving. This browser stores only an anonymous record and report summary, without tasks or answers.",
                )}
              </p>
              {detail?.evaluation && row.seconds.length >= 4 ? (
                <button type="button" disabled={binding} className={style} onClick={() => void remember(row)}>
                  {t("在本机保留复用记录", "Save first comparison in this browser")}
                </button>
              ) : (
                <p className="text-xs text-slate-400">
                  {t(
                    "在已完成的报告中记录到「首次比较」后即可保留。",
                    "Record the first comparison in a completed report to link it.",
                  )}
                </p>
              )}
            </div>
          )}
          <LocalFilePicker
            label={t("本地汇总匿名记录", "Summarize anonymous trials")}
            multiple
            onFiles={async (files) => {
              try {
                if (files.length > 100 || files.some((f) => f.size > 8192)) throw new Error();
                const r = summarizeObservations(
                  await Promise.all(files.map(async (f) => JSON.parse(await f.text()))),
                );
                display(
                  isEnglish
                    ? "First trials " +
                        r.participants +
                        " · Completed " +
                        r.completed +
                        " · Explained " +
                        r.explained +
                        " · Asked for help " +
                        r.helped +
                        " · Retests " +
                        r.retests +
                        ". " +
                        (r.fixes.length
                          ? "Fix first " +
                            r.fixes.map((x) => stepNames[steps.indexOf(x.name)] + " (" + x.count + ")").join(", ")
                          : r.participants < 3
                            ? "Collect three independent first trials."
                            : "No shared blocker.")
                    : "非作者初测 " +
                        r.participants +
                        " 人，完成 " +
                        r.completed +
                        " 人，能解释 " +
                        r.explained +
                        " 人，曾求助 " +
                        r.helped +
                        " 人，复测 " +
                        r.retests +
                        " 人。" +
                        (r.fixes.length
                          ? "优先修复 " + r.fixes.map((x) => x.name + "（" + x.count + " 人）").join("、")
                          : r.participants < 3
                            ? "先收集 3 位独立参与者。"
                            : "未出现两人同一步受阻。"),
                );
              } catch {
                display(
                  t(
                    "记录格式不符、文件过大或同一参与者的初测记录冲突。请只选择有效的最终记录。",
                    "Invalid, oversized or conflicting records. Select one final version per person.",
                  ),
                );
              }
            }}
          />
          <p role="status">
            {readError && t("当前浏览器未保留计时，请使用导出记录。", "Timer unavailable. Use an exported file.")}{" "}
            {message} {results}
          </p>
        </div>
      </details>
      {(marker || unreadable) && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <p role="status">
            {unreadable
              ? t("无法读取复用记录，请检查浏览器存储。", "Check browser storage to read your follow-up.")
              : marker?.pair
                ? t(
                    "已核对两次评测。可在下方导出复用凭据。",
                    "Both runs verified. You can export a follow-up below.",
                  )
                : marker?.next && detail?.evaluation
                  ? t(
                      "沿用系列，尚未核实双次实测。请核对新候选、共同私题来源和两侧原答。也可手动记录。",
                      "Series reused. Check the new candidate and both answers on a shared personal task, or record a self-report.",
                    )
                  : t(
                      "已保留首次记录。从原报告沿用题包，换一个新候选完成正式评测。",
                      "First comparison saved. Reuse its tasks with a new candidate.",
                    )}
            {marker?.first.kind === "internal" && t("（内部演练）", " (Internal rehearsal)")}
          </p>
          <p className="text-xs text-slate-400">
            {t(
              "清除后停止本机关联。原报告、个人决定和已导出的文件保留。",
              "Clearing stops local follow-up. Reports, personal decisions and exported files remain available.",
            )}
          </p>
          <button type="button" className={style} disabled={binding} onClick={clear}>
            {t("清除本机复用记录", "Clear local follow-up")}
          </button>
        </div>
      )}
      <FollowUpNotes
        key={marker ? marker.first.participant + (marker.pair ? "-linked" : "") : "manual"}
        marker={marker}
        detail={detail}
        isEnglish={isEnglish}
      />
    </>
  );
}
