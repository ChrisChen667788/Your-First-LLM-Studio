import React, { useMemo, useState } from "react";
import { calibration, contrast } from "./controlled-comparison";
import { citationOutcome } from "./long-context";
import { buildUpgradePairs, type UpgradePair, type UpgradeReportInput } from "./upgrade-report";
import { reportInput, type UpgradeDetail, type UpgradeSession, type UpgradeSettings } from "./upgrade-session";
import { sameUpgradeScope } from "./upgrade-regression-types";
import { sides } from "./upgrade-accounting";

const button =
  "rounded-md border border-cyan-300/30 px-3 py-1.5 text-cyan-100 hover:bg-cyan-400/10 disabled:opacity-50";
export function ControlTemplates({
  prior,
  settings,
  apply,
  en,
}: {
  prior?: UpgradeSession;
  settings: UpgradeSettings;
  apply: (s: UpgradeSettings) => void;
  en: boolean;
}) {
  const t = (zh: string, eng: string) => (en ? eng : zh);
  const base = prior?.settings ?? settings;
  const window = base.contextWindow === 4096 ? 8192 : 4096;
  return (
    <div className="my-3 space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={button} onClick={() => apply({ ...base, changeKind: "quantization" })}>
          {t("同基座双量化", "Compare two precisions")}
        </button>
        {prior && (
          <button
            type="button"
            className={button}
            onClick={() => apply({ ...base, changeKind: "model", contextWindow: window })}
          >
            {t("沿用上次参数，仅调整窗口", "Reuse previous settings and change context")} · {base.contextWindow} →{" "}
            {window}
          </button>
        )}
      </div>
      <p>
        {settings.changeKind === "quantization"
          ? t(
              "选用同一基座修订的两份量化权重。运行后核对分词器、输入、模板和实际精度。",
              "Choose two quantizations of one pinned base. We check the tokenizer, inputs, template and measured precision.",
            )
          : t(
              "对照上下文时，从原报告续测并保留原题和模型。报告会逐模型核对两次运行。",
              "To compare context limits, reuse a report with the same tasks and models. Each model is checked across runs.",
            )}
      </p>
      {prior && (
        <p>
          {t("与上次相比", "Changes since the last run")} ·{" "}
          {(["contextWindow", "maxTokens", "thinkingMode"] as const).map((k, i) => (
            <span key={k} className="mr-3">
              {(en ? ["Context", "Output", "Mode"] : ["窗口", "输出上限", "思考模式"])[i]} {base[k]}
              {base[k] !== settings[k] ? " → " + settings[k] : ""}{" "}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
const reasons = {
  task: ["题面或规则变更", "Task or rule changed"],
  grade: ["判分或配对未核实", "Grade or pair unverified"],
  model: ["模型或基座未对齐", "Model or base unverified"],
  delivery: ["未核实完整输入", "Delivery unverified"],
  weights: ["权重摘要", "Weight digest"],
  input: ["输入序列", "Token sequence"],
  tokenizer: ["分词器", "Tokenizer"],
  template: ["模板", "Template"],
  runtime: ["后端版本", "Runtime"],
  adapter: ["适配器状态", "Adapter state"],
  decode: ["输出参数", "Decoding"],
  window: ["上下文窗口", "Context limit"],
  precision: ["量化精度", "Precision"],
};
const outcomes = {
  unknown: ["待核实", "Unknown"],
  "input-limit": ["输入被截断", "Input truncated"],
  "output-limit": ["输出到达上限", "Output limit"],
  pass: ["通过", "Pass"],
  omitted: ["漏答", "Omission"],
  format: ["字段或格式错误", "Field or format error"],
  unsupported: ["无依据作答", "Unsupported answer"],
  unsupportedFormat: ["格式错误且无依据作答", "Invalid format and unsupported answer"],
  mismatch: ["答案或引文不符", "Answer or quote mismatch"],
};
function signed(x: number | null, unit: string, scale = 1) {
  return x === null ? "—" : (x > 0 ? "+" : "") + (x / scale).toFixed(scale === 1 ? 0 : 1) + " " + unit;
}
export function ControlReview({
  input,
  pairs,
  session,
  en,
  inspect,
}: {
  input: UpgradeReportInput;
  pairs: UpgradePair[];
  session?: UpgradeSession;
  en: boolean;
  inspect: (id: string) => void;
}) {
  const t = (zh: string, eng: string) => (en ? eng : zh);
  const [prior, setPrior] = useState<UpgradeReportInput>();
  const [state, setState] = useState<"ready" | "loading" | "failed">("ready");
  const link = session?.plan.input.reuseOf;
  const data = useMemo(() => calibration(pairs.filter((p) => !p.preference)), [pairs]);
  const probes = pairs.filter((p) => p.contextProbe);
  const results = useMemo(
    () =>
      prior
        ? contrast({ input, pairs }, { input: prior, pairs: buildUpgradePairs(prior) })
        : input.changeKind === "quantization"
          ? contrast({ input, pairs })
          : [],
    [input, pairs, prior],
  );
  if (!pairs.some((p) => !p.preference) || (!link && !results.length && !probes.length && !data.length))
    return null;
  async function load() {
    if (!link) return;
    setState("loading");
    try {
      const r = await fetch("/api/benchmarks/upgrade?id=" + encodeURIComponent(link.id), {
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      });
      if (!r.ok) throw Error();
      const d: UpgradeDetail = await r.json();
      if (
        !d.evaluation ||
        !session ||
        d.session.id !== link.id ||
        !d.session.plan.manifestDigest ||
        d.session.jobs.evaluation?.status !== "completed" ||
        d.session.jobs.evaluation.runId !== link.runId ||
        d.evaluation.runId !== link.runId ||
        !sameUpgradeScope(session.plan.input.pack.scope, d.session.plan.input.pack.scope)
      )
        throw Error();
      const old = reportInput(d.session, d.evaluation);
      buildUpgradePairs(old);
      setPrior(old);
      setState("ready");
    } catch {
      setState("failed");
    }
  }
  return (
    <details className="space-y-3 rounded-lg border border-slate-700 p-3 text-sm">
      <summary className="cursor-pointer font-semibold">
        {t("核对运行条件与耗时", "Check conditions and timing")}
      </summary>
      {link && (
        <button
          type="button"
          className={button}
          disabled={state === "loading"}
          onClick={() => (prior ? setPrior(undefined) : void load())}
        >
          {prior
            ? t("返回本次对照", "Back to this run")
            : t("与原报告逐模型对照窗口", "Compare context with the original run")}
        </button>
      )}
      {state === "failed" && (
        <p role="alert">
          {t(
            "未能核实原运行与题包，请重新打开原报告。",
            "Could not verify the original run and worksheet. Reopen the report.",
          )}
        </p>
      )}
      {!!results.length && (
        <p>
          {prior
            ? t("只变窗口 · 同模型跨次观察", "Context only · same model across runs")
            : t("只变量化 · 同一基座", "Precision only · same base")}{" "}
          ·{" "}
          {t(
            "仅列可核实的同题配对。等待和峰值只统计加载状态相同、未重试的请求。",
            "Verified pairs only. Timing and peak memory require matching load states and no retries.",
          )}
        </p>
      )}
      {results.map((r) => (
        <div key={r.side} className="space-y-1">
          <strong>
            {prior
              ? r.side === "baseline"
                ? t("当前", "Baseline")
                : t("候选", "Candidate")
              : t("当前与候选", "Baseline vs candidate")}{" "}
            · {r.verified}/{r.total}
          </strong>
          {!!r.verified && (
            <p>
              {r.from} → {r.to} · {t("严格通过", "Strict passes")} {r.was} → {r.win} ·{" "}
              {t("等待中位差", "Median wait delta")} {signed(r.ms, "ms")} (n={r.timed}) ·{" "}
              {t("峰值中位差", "Median peak delta")} {signed(r.memory, "MiB", 1048576)} (n={r.memoryPairs})
            </p>
          )}
          {!!r.gaps.length && (
            <p>
              {t("未对齐或缺失", "Different or missing")} · {r.gaps.map((g) => reasons[g][+en]).join(" · ")}
            </p>
          )}
          {r.first && (
            <button type="button" className={button} onClick={() => inspect(r.first!)}>
              {r.loss ? t("查看首条退步", "First regression") : t("查看首条改善", "First improvement")}
            </button>
          )}
        </div>
      ))}
      {!!probes.length && (
        <section>
          <h4 className="font-semibold">{t("引文位置与送达", "Quote location and delivery")}</h4>
          <p>
            {t(
              "同源变体只计一份来源。逐题列出实际 token 数，等字数不保证等 token。",
              "Variants share a source. Equal character counts can yield different token counts.",
            )}
          </p>
          {probes.map((p) => (
            <button
              key={p.id}
              type="button"
              className="block py-1 text-left text-cyan-200"
              onClick={() => inspect(p.id)}
            >
              {en
                ? (({ 开头: "Start", 中段: "Middle", 末尾: "End", 无答案: "Absent" } as Record<string, string>)[
                    p.stratum
                  ] ?? p.stratum)
                : p.stratum}{" "}
              · #{p.round}
              {sides.map((s, i) => {
                const a = p[s],
                  window = input.frozen?.identities[i].requestedContextWindow;
                const observed = citationOutcome(
                  a,
                  window,
                  p.jsonRule?.fields.find((f) => f.key === "answer")?.type === "null",
                );
                const verified = i ? p.candidateVerified : p.baselineVerified;
                const status = verified || observed === "input-limit" || observed === "output-limit" ? observed : "unknown";
                return (
                  <span key={s}>
                    {" "}
                    · {i ? t("候选", "Candidate") : t("当前", "Baseline")} {a?.runtimeEvidence?.inputTokens ?? "—"}{" "}
                    {outcomes[status][+en]}
                  </span>
                );
              })}
            </button>
          ))}
        </section>
      )}
      {!!data.length && (
        <section>
          <h4 className="font-semibold">{t("按来源校验等待时间", "Check wait estimates by source")}</h4>
          <p>
            {t(
              "每份来源取一次中位数。至少三份独立来源且加载状态已知时，逐份留出核对平均绝对误差。",
              "Each source contributes one median. Leave-one-source-out error requires three sources and a known load state.",
            )}
          </p>
          {data.map((r, i) => (
            <p key={i}>
              {r.side === "baseline" ? t("当前", "Baseline") : t("候选", "Candidate")} · {r.language} · {r.size}{" "}
              tokens ·{" "}
              {r.state === "cold"
                ? t("需加载", "Cold")
                : r.state === "resident"
                  ? t("已驻留", "Resident")
                  : t("状态未知", "Unknown")}{" "}
              · {r.count} {t("来源", "sources")} / {r.n} {t("次", "calls")} · {t("实测中位数", "Measured median")}{" "}
              {Math.round(r.actual!)} ms ·{" "}
              {r.mae === null
                ? t("暂不估时", "No estimate")
                : t("预计每次", "Per call") +
                  " " +
                  Math.round(r.estimate!) +
                  " ms · MAE " +
                  Math.round(r.mae) +
                  " ms"}
            </p>
          ))}
        </section>
      )}
    </details>
  );
}
