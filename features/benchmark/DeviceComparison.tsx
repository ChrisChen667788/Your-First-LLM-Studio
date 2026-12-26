"use client";

import { useState } from "react";
import { CommonLevel } from "./DeviceGoalPanel";
import { compareDevices, deviceOrigins, loadSummary, type DeviceOrigin } from "./device-comparison";
import { deviceLanguages } from "./device-tasks";
import type { Receipt } from "./device-receipt";

const hint = "text-sm leading-6 text-slate-600";
const compact = (value: number) => value.toLocaleString("zh-CN", { maximumFractionDigits: 3 });

function range(value: ReturnType<typeof loadSummary>["first"]) {
  if (!value) return "未测";
  return compact(value.min) + (value.min === value.max ? "" : "–" + compact(value.max)) + " ms";
}

function RunInfo({ data, side }: { data: Receipt; side: "A" | "B" }) {
  const { controller, artifact, recipe } = data;
  const source = data.execution.source;
  const execution =
    source === "user-declared-local"
      ? "声明本机执行"
      : source === "user-declared-remote"
        ? "声明远端执行，仅显示控制机"
        : "执行位置未知，仅显示控制机";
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
        ? "模型目录或引擎版本有变化"
        : recipe.api === "ollama"
          ? "Ollama · 未核实模型目录与版本"
          : "OpenAI 兼容接口 · 未核实权重";
  return (
    <div className="min-w-0 space-y-1 break-words rounded-xl bg-slate-50 p-4 text-sm">
      <h3 className="font-semibold">
        {side} · {controller.chip || "芯片未知"} ·{" "}
        {controller.memoryGiB ? compact(controller.memoryGiB) + " GiB" : "内存未知"}
      </h3>
      <p>
        {os} · {controller.platform === "darwin" ? "Darwin " : "内核 "}{controller.release} · {controller.arch} · Node {controller.node}
      </p>
      <p className={hint}>{execution}</p>
      <p className={hint}>{model}</p>
      <p className={hint}>题目语言 {deviceLanguages[recipe.inputLanguage ?? "zh"]}</p>
      <p>
        {recipe.levels.join(" / ")} 档{recipe.rate !== null && " + 每秒 " + recipe.rate + " 次"} · 每窗{" "}
        {recipe.requests} 次 · 完整窗口 {closed}/{planned}
      </p>
      <p className={hint}>
        {goal
          ? `每题 ${compact(recipe.deadlineMs)} ms · 至少 ${goal.minGoodput} 项/分 · 允许未达标 ${goal.maxMissPct}% · ` +
            (goal.firstP50Ms === null ? "不限首字" : "首字 P50 ≤ " + compact(goal.firstP50Ms) + " ms")
          : "未设负载目标"}
      </p>
      <details className="pt-1 text-xs leading-5 text-slate-600">
        <summary className="cursor-pointer text-teal-800">查看 {side} 的记录编号与校验值</summary>
        <div className="mt-2 space-y-1 break-all">
          <p>开始时间 {new Date(data.startedAt).toLocaleString("zh-CN", { hour12: false })}</p>
          <p>运行 {data.runId}</p>
          {data.repeat && <p>配方来源 {data.repeat.originRunId}</p>}
          <p>
            配方 {recipe.id} · {data.recipeSha256}
          </p>
          <p>公开任务 {recipe.tasksSha256}</p>
          <p>模型名 {data.modelHash}</p>
          {artifact?.status === "catalog-match" && <p>模型目录 {artifact.digest}</p>}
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
  const view = compareDevices(first, second, origin);
  return (
    <section
      aria-label="两次运行对照"
      className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div aria-live="polite">
          <h2 className="text-lg font-semibold">
            {view.protocol ? "仅协议验证" : view.blocked.length ? "暂不能对照" : "同一配方的两次运行"}
          </h2>
          {!view.protocol && <p className={hint}>{view.hardware}</p>}
        </div>
        <label className="min-w-0 text-sm text-slate-700">
          测试来源
          <select
            className="mt-1 block w-full max-w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
            value={origin}
            onChange={(e) => setOrigin(e.target.value as DeviceOrigin)}
          >
            {Object.entries(deviceOrigins).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <RunInfo data={first} side="A" />
        <RunInfo data={second} side="B" />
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
      {view.protocol && (
        <p className={hint}>本次只检查摘要格式、配方和计数。模拟数据不能验证设备表现或选定档位。</p>
      )}
      {view.comparable && (
        <>
          <p className={hint}>公开题、运行参数、模型目录摘要、量化和引擎版本一致。{view.originHint}</p>
          {view.agreement ? (
            <>
              <CommonLevel first={first} second={second} />
              <div className="space-y-2 text-sm">
                <p className="font-medium" role="status">
                  {view.agreement === "neither" ? "两次均未通过 1 档" :
                    view.agreement === "agree" ? "连续达标档位一致" : "连续达标档位不同"}
                  {view.differences.length > 0 && ` · ${view.differences.length} 个窗口的达标结果不同`}
                </p>
                {view.differences.map((d) => (
                  <p key={d.level + "/" + d.window} className={hint}>
                    {d.level} 档第 {d.window} 窗 · A{" "}
                    {d.left.status === "pass" ? "达标" : d.left.reasons.join("、")}
                    　B {d.right.status === "pass" ? "达标" : d.right.reasons.join("、")}
                  </p>
                ))}
              </div>
            </>
          ) : (
            <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              <strong>达标档位待确认</strong>
              {view.gaps.map((reason) => (
                <p key={reason}>{reason}</p>
              ))}
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
              <caption className="pb-2 text-left font-medium">逐档对照</caption>
              <thead>
                <tr>
                  {[
                    "负载",
                    "运行",
                    "计划",
                    "答对",
                    "按时",
                    "按时且答对",
                    "首字 P50",
                    "总耗时 P50",
                    "有效任务/分",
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
                        range(s.first),
                        range(s.elapsed),
                        s.goodput?.toFixed(1) ?? "未测",
                      ].map((v, j) => (
                        <td key={j} className="p-2">
                          {v}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
          <p className="text-xs leading-5 text-slate-500">
            按时包含答错的请求。P50
            为各窗口中位数的范围。每分钟任务量按全部窗口时长折算，含排空。定时档不参与连续档位判定。
          </p>
        </>
      )}
      <div className={"border-t border-slate-100 pt-3 " + hint}>
        <p>
          摘要仅记录控制机信息和执行位置声明，无法证明操作人或设备身份。结果适用于这两次运行，不能单独归因于硬件。
        </p>
        {view.warnings.length > 0 && (
          <details className="mt-2">
            <summary className="cursor-pointer text-teal-800">
              环境差异与缺失指标 · {view.warnings.length}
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
  const [local, setLocal] = useState(false);
  const [copied, setCopied] = useState("");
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
        我确认目标设备直接运行模型
      </label>
      <code className="block break-all">{cmd}</code>
      <button
        type="button"
        className="font-medium underline underline-offset-4"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(cmd);
            setCopied("已复制复测命令");
          } catch {
            setCopied("请手动复制");
          }
        }}
      >
        {copied || "复制复测命令"}
      </button>
    </div>
  );
}
