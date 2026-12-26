"use client";

import { useState } from "react";
import { diagnosticCommand, inspectInterference, resultLabels } from "./device-interference";
import type { Receipt } from "./device-receipt";
import { workloadOf } from "./device-tasks";
import { loadSummary } from "./device-comparison";

export function DeviceInterference({ mixed, control }: { mixed: Receipt; control?: Receipt }) {
  const [limit, setLimit] = useState(8);
  const pairing = control && workloadOf(control.recipe.id) === "control";
  const view = inspectInterference(mixed, pairing ? control : undefined);
  if (!view || (!pairing && !view.failures.length && !view.longMisses)) return null;
  const cmd = diagnosticCommand(mixed.recipe);
  const { failures, blockers, matched } = view;
  const first = matched[0];
  const stats = pairing ? loadSummary(control.stages) : null;
  const paired = new Map(matched.map((r) => [r.stage + "-" + r.index, r]));
  return (
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="text-lg font-semibold">混合收据逐题复核</h2>
      {view.longMisses && !pairing && (
        <div className="space-y-2 text-sm leading-6">
          <p>
            长收据有未按时答对的题目。请在同一台设备将 MODEL_ID 换成原模型，确认本机执行后添加{" "}
            <code>--local-execution</code>，再导入 control.json 作为第二份对照。
          </p>
          <code className="block break-all rounded-lg bg-slate-100 p-3">{cmd}</code>
          <p>每笔实付金额各测四次，交替使用货架编号与作废标价。最多覆盖 30 笔，跳过与作废标价冲突的金额。</p>
        </div>
      )}
      {pairing && stats && (
        <p className="text-sm leading-6">
          对照按时答对 {stats.correctTimely} / {stats.planned} · 每分钟有效任务{" "}
          {stats.goodput?.toFixed(1) ?? "—"} · 首字 P50{" "}
          {stats.first ? Math.round(stats.first.min) + " ms" : "—"}。
          两份摘要的题型不同，仅用于复核同金额错题。不能据此比较设备性能或确定单一原因。
        </p>
      )}
      {pairing && !blockers.length && (mixed.pressure?.peak==="warning" || control.pressure?.peak==="warning") &&
        <p className="text-sm text-amber-900">运行中出现过内存压力警告。先核对同一金额的答题表现，等待压力正常后再复测耗时。</p>}
      {blockers.length > 0 && <p className="text-sm text-amber-900">{blockers.join(" ")}</p>}
      {pairing && !blockers.length && !first && (
        <p className="text-sm">没有可配对的固定在途长题。定时到达和未完成请求仅列出结果。</p>
      )}
      {first && (
        <p className="text-sm leading-6">
          下表按 1 条编号、1 条标价、24 条编号、24 条标价展示对照结果。重复测量同一笔金额仅供复查。
        </p>
      )}
      {failures.length > 0 && (
        <ul className="divide-y divide-slate-100 text-sm">
          {failures.slice(0, limit).map((r) => {
            const key = r.stage + "-" + r.index;
            const pair = paired.get(key);
            return (
              <li key={key} className="space-y-1 py-2">
                <div>
                  {r.mode === "closed" ? r.level + " 个在途" : "定时到达"} · 第 {r.window} 窗第 {r.index + 1}{" "}
                  题 · {r.index % 2 ? "长" : "短"}收据 · 实付 {r.amount} · {resultLabels[r.code]}
                </div>
                {pair && (
                  <p className="text-slate-600">
                    {pair.controls?.map((x) => resultLabels[x]).join(" / ")} {pair.explanation}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {limit < failures.length && (
        <button type="button" className="text-teal-800 underline" onClick={() => setLimit((n) => n + 20)}>
          显示更多未达标题目（剩余 {failures.length - limit}）
        </button>
      )}
    </section>
  );
}
