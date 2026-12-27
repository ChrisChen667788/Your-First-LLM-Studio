"use client";

import { useDeviceReportText } from "./device-report-copy";

import { StudioIcon } from "@/components/layout/StudioIcon";
import { useState } from "react";
import dynamic from "next/dynamic";
import { DeviceWindowCompare, RecipeDifferences } from "./DeviceWindowCompare";
import { CommonLevel } from "./DeviceGoalPanel";
import { compareDevices, deviceOrigins, loadSummary, type DeviceOrigin } from "./device-comparison";
import type { Receipt } from "./device-receipt";

const DeviceRecoveryPair = dynamic(() => import("./DeviceRecoveryPair").then(m => m.DeviceRecoveryPair), { ssr: false });

const hint = "text-sm leading-6 text-slate-600";
const compact = (value: number) => value.toLocaleString("zh-CN", { maximumFractionDigits: 3 });

function range(value: ReturnType<typeof loadSummary>["first"], missing: string) {
  if (!value) return missing;
  return compact(value.min) + (value.min === value.max ? "" : "–" + compact(value.max)) + " ms";
}

function RunInfo({ data, side }: { data: Receipt; side: "A" | "B" }) {
  const { locale, t } = useDeviceReportText();
  const { controller, artifact, recipe } = data;
  const source = data.execution.source;
  const execution =
    source === "user-declared-local"
      ? t("声明本机执行")
      : source === "user-declared-remote"
        ? t("声明远端执行，仅显示控制机")
        : t("执行位置未知，仅显示控制机");
  const os =
    ({ darwin: "macOS", win32: "Windows", linux: "Linux" } as Record<string, string>)[controller.platform] ??
    controller.platform;
  const goal = recipe.goals;
  const planned = recipe.windows * (recipe.levels.length + Number(recipe.rate !== null));
  const closed = data.stages.filter((s) => !s.incomplete).length;
  const model =
    artifact?.status === "catalog-match"
      ? `Ollama ${artifact.version} · ${artifact.quantization} · ${artifact.digest.slice(0, 12)}`
      : artifact?.status === "changed"
        ? t("模型目录或引擎版本有变化")
        : recipe.api === "ollama"
          ? t("Ollama · 未核实模型目录与版本")
          : t("OpenAI 兼容接口 · 未核实权重");
  return (
    <div data-run={side} className="device-run min-w-0 break-words">
      <h3 className="font-semibold">
        <span>{side}</span> · {controller.chip || t("芯片未知")} ·{" "}
        {controller.memoryGiB ? compact(controller.memoryGiB) + " GiB" : t("内存未知")}
      </h3>
      <p>
        {os} · {controller.platform === "darwin" ? "Darwin " : t("内核 ")}{controller.release} · {controller.arch} · Node {controller.node}
      </p>
      <p className={hint}>{execution}</p>
      <p className={hint}>{model}</p>
      <p className={hint}>{t("题目语言")} {new Intl.DisplayNames([locale], {type: "language"}).of(recipe.inputLanguage ?? "zh")}</p>
      <p>
        {recipe.levels.join(" / ")} {t("档")}{recipe.rate !== null && " + " + t("{0} 次/秒", recipe.rate)} · {t("每窗 {0} 次", recipe.requests)} · {t("完整窗口")} {closed}/{planned}
      </p>
      <p className={hint}>
        {goal
          ? t("每题 {0} ms · 至少 {1} 项/分 · 允许未达标 {2}%", compact(recipe.deadlineMs), goal.minGoodput, goal.maxMissPct) + " · " +
            (goal.firstP50Ms === null ? t("不限首字") : t("首字 P50 ≤ ") + compact(goal.firstP50Ms) + " ms")
          : t("未设负载目标")}
      </p>
      <details className="pt-1 text-xs leading-5 text-slate-600">
        <summary className="cursor-pointer text-teal-800">{t("查看 {0} 的记录编号与校验值", side)}</summary>
        <div className="mt-2 space-y-1 break-all">
          <p>{t("开始时间")} {new Date(data.startedAt).toLocaleString(locale, { hour12: false })}</p>
          <p>{t("运行")} {data.runId}</p>
          {data.repeat && <p>{t("配方来源")} {data.repeat.originRunId}</p>}
          <p>
            {t("配方")} {recipe.id} · {data.recipeSha256}
          </p>
          <p>{t("公开任务")} {recipe.tasksSha256}</p>
          <p>{t("模型名")} {data.modelHash}</p>
          {artifact?.status === "catalog-match" && <p>{t("模型目录")} {artifact.digest}</p>}
        </div>
      </details>
    </div>
  );
}

export function DeviceComparison({
  first,
  second,
  origin,
  setOrigin,
}: {
  first: Receipt;
  second: Receipt;
  origin: DeviceOrigin;
  setOrigin: (origin: DeviceOrigin) => void;
}) {
  const { t, message } = useDeviceReportText();
  const view = compareDevices(first, second, origin, message);
  const peak = Math.max(1, ...view.rows.flatMap(row => [row.first.goodput ?? 0, row.second.goodput ?? 0]));
  return (
    <section
      aria-label={t("两次运行对照")}
      className="run-comparison space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div aria-live="polite">
          <h2 className="text-lg font-semibold">
            {view.protocol ? t("仅协议验证") : view.blocked.length ? t("暂不能对照") : t("同一配方的两次运行")}
          </h2>
          {!view.protocol && <p className={hint}>{message(view.hardware)}</p>}
        </div>
        <label className="min-w-0 text-sm text-slate-700">
          {t("测试来源")} <select
            className="mt-1 block w-full max-w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
            value={origin}
            onChange={(e) => setOrigin(e.target.value as DeviceOrigin)}
          >
            {Object.entries(deviceOrigins).map(([v, label]) => (
              <option key={v} value={v}>
                {message(label)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {view.blocked.length > 0 && (
        <ul
          role="status"
          className="list-disc space-y-1 rounded-xl bg-amber-50 py-3 pl-8 pr-3 text-sm text-amber-900"
        >
          {view.blocked.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}
      {!view.protocol && <DeviceRecoveryPair first={first} second={second} />}
      {view.blocked.length > 0 && <RecipeDifferences first={first} second={second} />}
      {view.protocol && (
        <p className={hint}>{t("本次只检查摘要格式、配方和计数。模拟数据不能验证设备表现或选定档位。")}</p>
      )}
      {view.comparable && (
        <>
          <p className={hint}>{t("公开题、运行参数、模型目录摘要、量化和引擎版本一致。")}{" "}{message(view.originHint)}</p>
          {view.agreement ? (
            <>
              <CommonLevel first={first} second={second} />
              <div className="space-y-2 text-sm">
                <p className="font-medium" role="status">
                  {view.agreement === "neither" ? t("两次均未通过 1 档") :
                    view.agreement === "agree" ? t("连续达标档位一致") : t("连续达标档位不同")}
                  {view.differences.length > 0 && " · " + t("{0} 个窗口的达标结果不同", view.differences.length)}
                </p>
                {view.differences.map(d => (
                  <div className="device-exception" key={d.level + "/" + d.window}>
                    <strong><StudioIcon name="alert" size={15} />{t("{0} 档第 {1} 窗", d.level, d.window)}</strong>
                    {[d.left, d.right].map((item, index) =>
                      <span key={index} data-status={item.status}>
                        <b>{index === 0 ? "A" : "B"}</b> {item.status === "pass" ? t("达标") : item.reasons.map(message).join(" · ")}
                        {item.firstP50Ms !== null && <>  {t("· 首字 P50")} {compact(item.firstP50Ms)} ms</>}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              <strong>{t("达标档位待确认")}</strong>
              {view.gaps.map((reason) => (
                <p key={reason}>{reason}</p>
              ))}
            </div>
          )}
          <DeviceWindowCompare key={first.runId + second.runId} first={first} second={second} />
          <div className="device-pair-table overflow-x-auto" role="region" aria-label={t("逐档对照")} tabIndex={0}>
            <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
              <caption className="pb-2 text-left font-medium">{t("逐档对照")}</caption>
              <thead>
                <tr>
                  {[
                    t("负载"),
                    t("运行"),
                    t("计划"),
                    t("答对"),
                    t("按时"),
                    t("按时且答对"),
                    t("首字 P50"),
                    t("总耗时 P50"),
                    t("有效任务/分"),
                  ].map((label) => (
                    <th scope="col" key={label} className="p-2 font-medium first:text-left">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              {view.rows.map((row) => (
                <tbody key={row.label} className="border-t border-slate-200">
                  {[row.first, row.second].map((s, i) => (
                    <tr key={i}>
                      {i === 0 && (
                        <th scope="rowgroup" rowSpan={2} className="p-2 text-left font-medium">
                          {row.label}
                        </th>
                      )}
                      <th scope="row" className="p-2">
                        {i ? "B" : "A"}
                      </th>
                      {[
                        s.planned,
                        s.correct,
                        s.timely,
                        s.correctTimely,
                        range(s.first,t("未测")),
                        range(s.elapsed,t("未测")),

                      ].map((v, j) => (
                        <td key={j} className="p-2">
                          {v}
                        </td>
                      ))}
                      <td className="p-2">
                        <span className="device-meter" data-side={i ? "B" : "A"}>
                          {s.goodput !== null && (
                            <span aria-hidden="true"><i style={{ width: (s.goodput / peak) * 100 + "%" }} /></span>
                          )}
                          {s.goodput?.toFixed(1) ?? t("未测")}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
          <p className="text-xs leading-5 text-slate-500">
            {t("按时包含答错的请求。P50 为各窗口中位数的范围。每分钟任务量按全部窗口时长折算，含排空。定时档不参与连续档位判定。")}</p>
        </>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        <RunInfo data={first} side="A" />
        <RunInfo data={second} side="B" />
      </div>
      <div className={"border-t border-slate-100 pt-3 " + hint}>
        <p>
          {t("摘要仅记录控制机信息和执行位置声明，无法证明操作人或设备身份。结果适用于这两次运行，不能单独归因于硬件。")}</p>
        {view.warnings.length > 0 && (
          <details className="mt-2">
            <summary className="cursor-pointer text-teal-800">
              {t("环境差异与缺失指标 ·")} {view.warnings.length}
            </summary>
            {view.warnings.map((note) => (
              <p key={note}>{note}</p>
            ))}
          </details>
        )}
      </div>
    </section>
  );
}

export function TransferCommand({ data }: { data: Receipt }) {
  const { t } = useDeviceReportText();
  const [local, setLocal] = useState(false);
  const [copied, setCopied] = useState<"ok" | "failed" | "">("");
  const cmd =
    "node scripts/local-device-check.mjs --recipe device-recipe.json --model MODEL_ID " +
    (data.recipe.api === "ollama" ? "--verify-artifact " : "") +
    (local ? "--local-execution " : "") +
    "--out repeat.json";
  return (
    <div className="mt-3 space-y-2 border-t border-teal-200 pt-3">
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={local}
          onChange={(e) => {
            setLocal(e.target.checked);
            setCopied("");
          }}
        />
        {t("我确认目标设备直接运行模型")} </label>
      <code className="block break-all">{cmd}</code>
      <button
        type="button"
        className="font-medium underline underline-offset-4"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(cmd);
            setCopied("ok");
          } catch {
            setCopied("failed");
          }
        }}
      >
        {copied === "ok" ? t("已复制复测命令") : copied === "failed" ? t("请手动复制") : t("复制复测命令")}
      </button>
    </div>
  );
}
