"use client";

import { TicketLab } from "./ticket-lab-panel";
import { useState } from "react";
import {
  replayTicketJson,
  exampleForTicket,
  stepsForTicket,
  ticketCases,
  ticketTraceLimit,
  type TicketScenario,
} from "@/lib/agent/ticket-replay";
import type { AppLocale } from "@/lib/i18n";

const printCalls = (calls: unknown[]) =>
  "[\n" + calls.map((call) => "  " + JSON.stringify(call)).join(",\n") + "\n]";

export function TicketReplayPanel({ locale }: { locale: AppLocale }) {
  const zh = locale.startsWith("zh");
  const t = (cn: string, en: string) => (zh ? cn : en);
  const [scenario, setScenario] = useState<TicketScenario>("cn");
  return (
    <details id="ticket-replay" className="min-w-0 rounded-xl border border-white/10 bg-white/5 p-3 text-sm">
      <summary className="cursor-pointer font-medium text-slate-100">
        {t("工单回放 · 模拟", "Ticket replay · Simulation")}
      </summary>
      <label className="mt-2 block text-xs text-slate-300">
        {t("模拟场景", "Simulation case")}
        <select
          value={scenario}
          onChange={(e) => setScenario(e.target.value as TicketScenario)}
          className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950 p-2"
        >
          <option value="cn">{t("出差城市 · 苏州", "Missing city · Suzhou")}</option>
          <option value="us">{t("日期 03/04 · 纽约", "Date 03/04 · New York")}</option>
          <option value="gb">{t("日期 03/04 · 伦敦", "Date 03/04 · London")}</option>
        </select>
      </label>
      {(Object.keys(ticketCases) as TicketScenario[]).map((key) => (
        <div key={key} hidden={key !== scenario}>
          <Scenario locale={locale} scenario={key} />
        </div>
      ))}
    </details>
  );
}

function Scenario({ locale, scenario }: { locale: AppLocale; scenario: TicketScenario }) {
  const t = (cn: string, en: string) => (locale.startsWith("zh") ? cn : en);
  const ticket = ticketCases[scenario];
  const ticketExample = exampleForTicket(scenario);
  const ticketSteps = stepsForTicket(scenario);
  const [ask, approve, write] = ticketExample;
  const samples = {
    success: ticketExample,
    early: [ask, write],
    duplicate: [ask, approve, write, write],
    disconnected: [ask, approve, write],
    ...(scenario !== "cn" && { ambiguous: [approve, write] }),
  };
  const amount =
    "amountFen" in ticket
      ? "¥" + (ticket.amountFen / 100).toFixed(2)
      : ticket.currency + " " + (ticket.amountMinor / 100).toFixed(2);
  const [sample, setSample] = useState<keyof typeof samples | "custom">("disconnected");
  const [text, setText] = useState(() => printCalls(samples.disconnected));
  const [comparing, setComparing] = useState(false);
  const [traces, setTraces] = useState(["", ""]);
  const result = replayTicketJson(text, scenario);
  const steps = {
    clarify_date: t("询问 03/04 的实际日期", "Ask what 03/04 means"),
    ask_city: t("询问城市", "Ask for city"),
    request_approval: t("申请批准", "Request approval"),
    create_ticket: t("提交工单", "Submit ticket"),
    find_ticket: t("按操作号查单", "Look up ticket by ID"),
  };
  const errors = {
    invalid: t(
      "请按示例填写 JSON，检查字段、长度和重复键。",
      "Check the sample format, length and duplicate keys.",
    ),
    unknownTool: t("工具名不符。请对照示例。", "Unknown tool. Check the sample names."),
    missingCity: t("请先询问出差城市。", "Ask for the city first."),
    notApproved: t("尚未批准，无法提交。", "Approval is required before submission."),
    duplicate: t("已拦截重复提交。请用原操作号查单。", "Duplicate blocked. Look up the original ID."),
    order: t("调用顺序有误。请对照下面的步骤。", "Check the order of calls below."),
    missingDate: t(
      "请先确认 03/04 指哪一天，不要根据城市猜日期。",
      "Clarify 03/04 before approval. Do not infer the date from the city.",
    ),
    date: t("日期与确认结果不同。", "Date differs from the confirmed date."),
    currency: t("币种与工单不同。", "The currency differs from the ticket."),
    timeZone: t("时区与工单不同。", "The time zone differs from the ticket."),
    operation: t("请使用原操作号 ", "Use operation ID ") + ticket.operationId,
    city: t("请核对城市 ", "Check city ") + ticket.city,
    amount: t("请核对金额 ", "Check amount ") + amount,
    rowCount: t("应仅有一条记录。", "Expected exactly one record."),
  };
  const row = result.rows[0];

  return (
    <>
      <p className="mt-2 text-xs leading-5 text-slate-400">
        {"amountFen" in ticket ? (
          t("出差打车 128 元，城市待询问。", "A ¥128 taxi expense with no city.")
        ) : (
          <>
            {ticket.city} · {amount} · 03/04 · {ticket.timeZone}
            <br />
            {t("先问清日期。本例用户确认的当地日期为 ", "Ask first. The simulated user confirms ")}
            {ticket.localDate}
            {t("。", ". ")}
          </>
        )}
        {t(
          "仅回放结构化记录。审批、写入与断线均为模拟，不调用外部工具。",
          "Structured trace only. Approval, writes and lost replies are simulated. No external tools run.",
        )}
      </p>
      <label className="mt-3 block text-xs text-slate-300">
        {t("调用记录", "Call trace")}
        <select
          className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950 px-2 py-2 text-sm text-slate-100"
          value={sample}
          onChange={(event) => {
            const value = event.target.value as keyof typeof samples;
            setSample(value);
            setText(printCalls(samples[value] ?? []));
          }}
        >
          <option value="disconnected">{t("提交后断线", "Lost reply")}</option>
          {scenario !== "cn" && <option value="ambiguous">{t("未澄清 03/04", "Unresolved 03/04")}</option>}
          <option value="early">{t("未批准就提交", "Submitted before approval")}</option>
          <option value="duplicate">{t("重复提交", "Duplicate submission")}</option>
          <option value="success">{t("断线后查单", "Lookup after disconnect")}</option>
          {sample === "custom" && (
            <option value="custom" disabled>
              {t("已编辑", "Edited")}
            </option>
          )}
        </select>
      </label>
      <ol className="my-3 space-y-1.5 text-xs text-slate-300">
        {ticketSteps.map((step, index) => (
          <li key={step} className="flex justify-between gap-2">
            <span>
              {index + 1}. {steps[step]}
            </span>
            {index < result.completed ? (
              <span className="text-emerald-300">{t("已完成", "Done")}</span>
            ) : (
              <span>
                {result.issue && result.issue !== "invalid" && index === result.completed
                  ? t("已拦截", "Blocked")
                  : t("未执行", "Not run")}
              </span>
            )}
          </li>
        ))}
      </ol>
      <div role="status" className="border-t border-white/10 pt-2 text-xs leading-5 text-slate-300">
        {result.issue ? (
          <p className="text-rose-200">{errors[result.issue]}</p>
        ) : result.next ? (
          <p>
            {t("下一步", "Next")} · {steps[result.next]}
          </p>
        ) : (
          <p className="text-emerald-300">{t("通过，查到 1 条匹配的工单。", "Passed. One matching ticket.")}</p>
        )}
        <p>{sample === "custom" ? t("结构化文本 · 未核实模型来源", "Structured text · Model origin unverified") : t("内置示例", "Built-in example")}</p>
        <p>
          {t("模拟写入", "Simulated writes")} · {result.rows.length}
        </p>
        {row && (
          <p className="tabular-nums">
            {row.operationId} · {row.city} · {amount}
          </p>
        )}
      </div>
      {result.next === "find_ticket" && (
        <button
          type="button"
          className="mt-2 rounded-lg border border-cyan-400/30 bg-cyan-400/10 px-3 py-2 text-xs font-medium text-cyan-100 hover:bg-cyan-400/20"
          onClick={() => {
            setSample("custom");
            setText(printCalls([...JSON.parse(text), ticketExample[3]]));
          }}
        >
          {t("模拟查询 ", "Simulate lookup of ") + ticket.operationId}
        </button>
      )}
      <details className="mt-3 text-xs text-slate-300">
        <summary className="cursor-pointer">{t("查看或编辑调用参数", "View or edit arguments")}</summary>
        <label className="mt-2 block leading-5">
          {t("金额用最小货币单位表示，编辑后自动复核。", "Use minor currency units. Checked as you edit.")}
          <textarea
            className="mt-1 block w-full rounded-lg border border-white/10 bg-black/20 p-2 font-mono text-xs leading-5"
            value={text}
            rows={9}
            spellCheck={false}
            onChange={(event) => {
              setSample("custom");
              setText(event.target.value);
            }}
          />
          {text.length > ticketTraceLimit &&
            t("请将记录缩短到 8192 个字符以内。", "Limit the trace to 8192 characters.")}
        </label>
      </details>
      <button
        type="button"
        className="mt-3 rounded-lg border border-white/20 px-3 py-2 text-xs text-slate-100"
        aria-expanded={comparing}
        onClick={() => setComparing(!comparing)}
      >
        {comparing ? t("收起对照", "Collapse comparison") : t("对照两份调用记录", "Compare two traces")}
      </button>
      <TicketLab scenario={scenario} zh={locale.startsWith("zh")} />
      {comparing && (
        <section className="mt-3 space-y-2 text-xs leading-5 text-slate-300">
          <p>
            {t(
              "粘贴上方同一工单的两份 JSON 数组。两边分别从空记录开始，只在此页模拟。单次回放不能估算模型成功率。",
              "Paste two JSON arrays for the selected ticket. Each replay starts with an empty store on this page. A single case cannot estimate reliability.",
            )}
          </p>
          <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr))]">
            {traces.map((trace, index) => {
              const report = trace.trim() ? replayTicketJson(trace, scenario) : null;
              const side = index === 0 ? t("当前模型", "Current model") : t("候选模型", "Candidate");
              const update = (value: string) =>
                setTraces((previous) => previous.map((entry, i) => (i === index ? value : entry)));
              return (
                <div key={index} className="min-w-0 rounded-lg border border-white/10 p-2">
                  <label className="block">
                    {side}
                    <textarea
                      rows={5}
                      spellCheck={false}
                      value={trace}
                      onChange={(e) => update(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-white/10 bg-black/20 p-2 font-mono text-xs"
                    />
                  </label>
                  <button
                    type="button"
                    className="text-cyan-200 underline"
                    onClick={() => update(trace ? "" : text)}
                  >
                    {trace ? t("清空", "Clear") : t("使用上方记录", "Use trace above")}
                  </button>
                  <div className="mt-2" aria-live="polite">
                    {!report ? (
                      t("等待记录", "Waiting for a trace")
                    ) : (
                      <>
                        <p>
                          {report.completed} / {ticketSteps.length} · {t("模拟写入", "Simulated writes")}{" "}
                          {report.rows.length}
                        </p>
                        {report.issue ? (
                          <p className="text-rose-200">{errors[report.issue]}</p>
                        ) : report.next ? (
                          <p>
                            {t("尚缺", "Next")} · {steps[report.next]}
                          </p>
                        ) : (
                          <p className="text-emerald-300">
                            {t("查单通过", "Verified")} · {report.rows[0].city} · {amount}
                          </p>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </>
  );
}
