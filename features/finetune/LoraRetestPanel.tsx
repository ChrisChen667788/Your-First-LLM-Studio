"use client";

import { useEffect, useRef, useState } from "react";
import type { AgentFineTuneJob } from "@/lib/agent/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { retestMessage } from "./lora-retest-copy";
import { readLoraJson, inspectLoraRetest, loraCases, type LoraRetest } from "./lora-retest";

const local = (english: boolean) => (zh: string, en: string) => (english ? en : zh);
const button =
  "rounded-lg border border-cyan-300/30 bg-cyan-300/10 px-3 py-2 text-cyan-100 hover:bg-cyan-300/20 disabled:opacity-50";
const field = "block w-full min-w-0 rounded-lg border border-white/20 bg-slate-950 p-2 text-sm";
const ms = (n: number | null) => (n === null ? "—" : n.toFixed(1) + " ms");
const mib = (n: number | null) => (n === null ? "—" : (n / 1048576).toFixed(1) + " MiB");

function save(report: LoraRetest) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(report.data, null, 2)], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.download = "lora-" + report.data.adapterSha256.slice(0, 10) + ".json";
  anchor.href = url;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function LoraRetestResult({
  report,
  imported,
  english = false,
}: {
  report: LoraRetest;
  imported: boolean;
  english?: boolean;
}) {
  const { data, planned, sources, verified, expected, restored, gaps, roundTrip, rollback } = report;
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      planned.findIndex(
        (r, i) =>
          !r.complete ||
          !r.verified ||
          !r.independent ||
          (roundTrip && !rollback[i].stable) ||
          r.baseline?.strict !== r.candidate?.strict,
      ),
    ),
  );
  const current = planned[index] ?? planned[0];
  const check = rollback[index] ?? rollback[0];
  const t = local(english);
  const labels = {
    unverified: t("证据不足，暂不建议更换", "More evidence needed before switching"),
    regression: t("部分回答变差，请核对原答", "Some answers regressed. Review the originals."),
    observed: t(
      "本组有改善，建议增加独立样本后再决定",
      "Gains observed. Check more independent samples before switching.",
    ),
    "no-gain": t("未观察到任务质量提升", "No observed gain in task quality"),
  };
  const sides = {
    baseline: t("基座", "Base"),
    candidate: t("挂载后", "With LoRA"),
    rollback: t("卸载后", "After unload"),
  };
  const unknown = t("未核实", "Unverified");
  const columns: Array<keyof typeof sides> = roundTrip
    ? ["baseline", "candidate", "rollback"]
    : ["baseline", "candidate"];
  return (
    <div className="mt-4 space-y-3 border-t border-white/10 pt-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h4 className="text-lg font-semibold text-white">{labels[report.verdict]}</h4>
          {data.model && (
            <p className="mt-1 break-all text-slate-300">
              {data.model} · {data.checkpoint}
            </p>
          )}
          <p className="mt-1 text-cyan-100">
            {verified}/{expected} {t("对已核实", "pairs verified")} · {sources}{" "}
            {t("个去重且未发现重合的来源", "distinct sources without detected overlap")}
          </p>
          <p className="mt-1 text-sm text-slate-300">
            {t("按来源看整题通过情况", "Strict outcomes by source")} · {t("只改善", "Improved")}{" "}
            {report.bySource.improved} · {t("只退步", "Regressed")} {report.bySource.regressed} ·{" "}
            {t("有好有坏", "Mixed")} {report.bySource.mixed}
          </p>
          {verified > 0 && verified === report.unchanged && (
            <p className="mt-1 text-sm">
              {t(
                "已核实的原答逐字相同。可换一批独立任务再试。",
                "All verified pairs were identical. Try another independent set.",
              )}
            </p>
          )}
          <p className="mt-1 text-xs text-slate-400">
            {imported
              ? t(
                  "本地复算导入记录，未核实设备或文件来源",
                  "Recomputed locally. Device and file origin not verified.",
                )
              : t("本机隔离进程实测", "Local isolated process")}{" "}
            · {t("换种子不增加独立题量", "Seeds do not add independent tasks")}
          </p>
        </div>
        <button type="button" className={button} onClick={() => save(report)}>
          {t("导出含题目和原答的 JSON", "Export JSON with prompts and answers")}
        </button>
      </div>
      {!!gaps.length && (
        <ul role="status" className="list-inside list-disc text-amber-200">
          {gaps.map((gap) => (
            <li key={gap}>{retestMessage(gap, english)}</li>
          ))}
        </ul>
      )}
      <div className="overflow-x-auto">
        <table className="w-full whitespace-nowrap text-right tabular-nums">
          <thead>
            <tr>
              {(english
                ? [
                    "Configuration",
                    "Valid JSON",
                    "Types",
                    "Correct values",
                    "Unknown values",
                    "Strict pass",
                    "Median",
                    "MLX peak",
                  ]
                : [
                    "配置",
                    "JSON 可解析",
                    "类型正确",
                    "业务值正确",
                    "业务值未知",
                    "整题通过",
                    "推理中位",
                    "MLX 峰值",
                  ]
              ).map((name) => (
                <th key={name} className="p-2 font-normal text-slate-400 first:text-left">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(["baseline", "candidate"] as const).map((side) => {
              const n = report[side];
              return (
                <tr key={side} className="border-t border-white/10">
                  <th scope="row" className="p-2 text-left">
                    {sides[side]}
                  </th>
                  {[n.parse, n.types, n.value, n.unknownValue, n.strict].map((v, i) => (
                    <td className="p-2" key={i}>
                      {v}/{expected}
                    </td>
                  ))}
                  <td className="p-2">{ms(n.medianMs)}</td>
                  <td className="p-2">{mib(n.peakBytes)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <section className="rounded-lg bg-white/5 p-3 text-xs leading-6">
        <p>
          {t("格式恢复 / 退步", "Format gains / losses")} {report.formatGains} / {report.formatLosses} ·{" "}
          {t("业务值改正 / 退步", "Value gains / losses")} {report.gains} / {report.losses} ·{" "}
          {t("中位用时变化", "Median change")}{" "}
          {report.delayMs == null ? unknown : (report.delayMs > 0 ? "+" : "") + ms(report.delayMs)}
        </p>
        {roundTrip ? (
          <>
            <p>
              {t("训练种子", "Training seed")} {data.restoration?.trainSeed ?? unknown} ·{" "}
              {t("基座张量摘要", "Base tensor fingerprints")}{" "}
              {data.restoration && data.restoration.before === data.restoration.after
                ? t("一致", "match")
                : unknown}
            </p>
            {report.coverage.map((row) => (
              <p key={row.seed}>
                {t("生成种子", "Seed")} {row.seed} · {t("已核实", "Verified")} {row.pairs}/{data.cases.length} ·{" "}
                {t("来源", "Sources")} {row.sources} ·{" "}
                {t("卸载后分项判分一致", "Matching field grades after unload")} {row.stable}/{data.cases.length} ·{" "}
                {t("原答逐字相同", "Identical text")} {row.exact}/{data.cases.length}
              </p>
            ))}
            <p>
              {report.decodeVerified
                ? t(
                    "三组回答的输入摘要、温度、输出预算与实际词元数已核对。",
                    "Checked input fingerprints, temperature, output budgets and token counts for all three arms.",
                  )
                : report.detailed
                  ? t("逐次解码记录不一致。", "Per-call decoding records differ.")
                  : t(
                      "此版记录缺少逐次解码明细，只能核对题级输入摘要。",
                      "This earlier file records task-level fingerprints only. Per-call decoding is unavailable.",
                    )}
            </p>
          </>
        ) : (
          <p>
            {t(
              "旧档仅检查固定题和残留层，未核对整组卸载复测及基座张量。",
              "Legacy file. Only the sentinel and remaining layers were checked.",
            )}
          </p>
        )}
      </section>
      <p className="text-xs leading-5 text-slate-400">
        {t(
          "分母含全部计划配对，耗时只计已核实配对。代码块、解析失败和类型错误不算已知业务值。各配置均预热，单轮无法证明加速。峰值仅统计 MLX。",
          "Counts use planned pairs. Timings use verified pairs. Fenced JSON, parse errors and wrong types leave values unknown. Each configuration was warmed up. One run cannot prove a speedup. Peaks cover MLX only.",
        )}
      </p>
      <div className="grid gap-2 md:grid-cols-2">
        <div className="rounded-xl bg-white/5 p-3">
          <p>
            {t("加载基座", "Load base")} {ms(data.cost.loadMs)} · {t("挂载", "Mount")} {ms(data.cost.mountMs)}
          </p>
          <p className="mt-1 text-slate-400">
            {t("训练", "Training")} {data.audit.train} · {t("验证", "Validation")} {data.audit.validation} ·{" "}
            {t("重合题号", "Overlapping tasks")} <bdi>{data.audit.overlap.join(", ") || "—"}</bdi>
          </p>
        </div>
        <div className="rounded-xl bg-white/5 p-3">
          <p className={restored ? "text-emerald-200" : "text-amber-200"}>
            {t("卸载", "Unload")} · {restored ? t("检查通过", "Checks passed") : unknown} ·{" "}
            {ms(data.cost.unloadMs)} · {t("剩余 LoRA 张量", "Remaining tensors")} {data.sentinel.remaining}
          </p>
          <p className="mt-1 break-words text-slate-400">
            {t("固定检查题", "Sentinel")} “{data.sentinel.before.text}” → “{data.sentinel.after.text}”
          </p>
        </div>
      </div>
      <label className="block">
        {t("逐题核对原答和参考值", "Review answers and references")}
        <select className={field + " mt-2"} value={index} onChange={(e) => setIndex(Number(e.target.value))}>
          {planned.map((p, i) => (
            <option key={i} value={i}>
              {p.task.id} · {t("种子", "Seed")} {p.seed} ·{" "}
              {!p.independent
                ? t("来源重合", "Overlap")
                : !p.complete
                  ? t("缺答或未完成", "Incomplete")
                  : !p.verified
                    ? unknown
                    : roundTrip && !rollback[i].stable
                      ? t("卸载待查", "Check rollback")
                      : p.candidate?.strict
                        ? t("候选通过", "Candidate passed")
                        : t("候选未通过", "Candidate failed")}
            </option>
          ))}
        </select>
      </label>
      <p dir="auto" className="whitespace-pre-wrap break-all">
        {current.task.instruction}
        {"\n"}
        {current.task.material}
      </p>
      <p className="break-all text-cyan-100">
        {t("参考值", "Reference")} {JSON.stringify(current.task.expected)} · {t("来源", "Source")}{" "}
        <bdi>{current.task.source}</bdi>
        {current.task.originalSourceGroupId && (
          <>
            {" "}
            · {t("原作", "Original")} <bdi>{current.task.originalSourceGroupId}</bdi>
          </>
        )}
      </p>
      <div className={roundTrip ? "grid gap-2 lg:grid-cols-3" : "grid gap-2 md:grid-cols-2"}>
        {columns.map((side) => {
          const score = side === "rollback" ? check.score : current[side];
          const raw = current.raw?.[side],
            detail = raw?.decode;
          const failure = score?.failure;
          return (
            <div key={side} className="min-w-0 rounded-xl bg-black/30 p-3">
              <p>
                {sides[side]} · {t("生效种子", "Effective seed")} {raw?.effectiveSeed ?? unknown} ·{" "}
                {ms(raw?.ms ?? null)} · {raw?.finish ?? "—"}
              </p>
              <p className="my-2 break-words text-slate-400">
                {!score
                  ? t("缺答或生成未完成", "Missing or incomplete")
                  : !english
                    ? score.note
                    : failure
                      ? (failure.differencePath ?? failure.key ?? failure.kind) +
                        " · expected " +
                        failure.expected +
                        ", actual " +
                        (failure.actual ?? "missing")
                      : score.strict
                        ? "Values and format passed"
                        : "Check the values"}
              </p>
              {detail && (
                <p className="text-xs">
                  {t("输入 / 输出", "Input / output")} {detail.promptTokens} / {detail.outputTokens} tokens · T{" "}
                  {detail.temperature} · {t("上限", "Limit")} {detail.limit} · {detail.inputSha256.slice(0, 12)}
                </p>
              )}
              <pre dir="auto" className="max-h-48 overflow-y-auto whitespace-pre-wrap break-all">
                {raw?.text || "—"}
              </pre>
            </div>
          );
        })}
      </div>
      <details className="break-all text-xs leading-6 text-slate-300">
        <summary className="cursor-pointer text-sm text-cyan-200">
          {data.bits ?? unknown} bit · LoRA {data.adapterSha256.slice(0, 12)} ·{" "}
          {t("核对配置与材料", "Inspect configuration and sources")}
        </summary>
        <p>
          MLX-LM {data.mlxLm} · {t("标准模式", "Standard")} · {t("温度", "Temperature")} {data.temperature} ·{" "}
          {t("输出预算", "Output limit")} {data.limit} tokens · {data.mounted} {t("个张量", "tensors")} ·{" "}
          {report.evaluator}
        </p>
        <p>
          {t(
            "仅按文本包含和来源标记核对现有训练与验证材料，无法排除近似材料或更早的预训练。",
            "Checks use text containment and source IDs in available training and validation materials. Near-duplicates and prior pretraining remain unknown.",
          )}
        </p>
        <p>
          {t("检查题", "Sentinel")} <bdi>{data.sentinel.prompt}</bdi>
        </p>
        {(["baseRevision", "baseSha256", "checkpointSha256", "adapterSha256", "templateSha256"] as const).map(
          (k) => (
            <p key={k}>
              {k} · {data[k]}
            </p>
          ),
        )}
        {data.runAt && (
          <p>
            {data.runAt} · runnerSha256 · {data.runnerSha256}
          </p>
        )}
        {data.promptSetSha256 && <p>promptSetSha256 · {data.promptSetSha256}</p>}
        {data.restoration && (
          <>
            <p>
              {t("输入摘要", "Input digest")} · {data.restoration.inputs[current.task.id]}
            </p>
            <p>
              {t("挂载前", "Before mount")} · {data.restoration.before}
            </p>
            <p>
              {t("卸载后", "After unload")} · {data.restoration.after}
            </p>
          </>
        )}
        <p>dataSha256 · {data.audit.dataSha256}</p>
      </details>
    </div>
  );
}

export function LoraRetestPanel({ jobs }: { jobs: AgentFineTuneJob[] }) {
  const english = !useLocale().locale.startsWith("zh");
  const t = local(english);
  const [selection, setSelection] = useState("");
  const [custom, setCustom] = useState("");
  const [result, setResult] = useState<{ report: LoraRetest; imported: boolean }>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState<"run" | "read" | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const choices = jobs
    .filter((j) => j.status === "completed")
    .flatMap((job) => {
      const steps = [
        ...new Set(
          [job.bestCheckpoint?.step, ...(job.checkpointEvents ?? []).map((e) => e.step)].filter(
            (s): s is number => !!s,
          ),
        ),
      ];
      return [...steps, undefined].map((step) => ({
        id: job.id,
        step,
        key: job.id + "-" + (step ?? "output"),
        label:
          job.adapterName +
          " · " +
          (step
            ? t("第 " + step + " 步", "Step " + step) +
              (step === job.bestCheckpoint?.step ? t("（已选最佳）", " (selected best)") : "")
            : t("作业输出", "Job output")) +
          " · " +
          (job.baseModelRef?.split("/").filter(Boolean).at(-1)?.slice(0, 20) || t("原基座", "Base")),
      }));
    });
  const selected = choices.find((c) => c.key === selection);
  async function run() {
    if (!selected || pending) return;
    const controller = new AbortController();
    active.current = controller;
    setError("");
    setPending("run");
    setResult(undefined);
    try {
      const cases = custom.trim() ? loraCases.max(20).parse(readLoraJson(custom)) : undefined;
      const response = await fetch("/api/finetune", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({ action: "retest-lora", id: selected.id, step: selected.step, cases }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "复测未完成。");
      setResult({ report: inspectLoraRetest(payload.receipt), imported: false });
    } catch (e) {
      setError(
        controller.signal.aborted
          ? "已请求停止，未取得完整的卸载记录。"
          : e instanceof Error && e.name === "Error"
            ? e.message
            : "请检查题目 JSON 与本机服务。",
      );
    } finally {
      active.current = null;
      setPending(null);
    }
  }
  async function load(file: File) {
    setError("");
    setResult(undefined);
    setPending("read");
    try {
      if (file.size > 4 * 1024 * 1024) throw new Error("单个文件不能超过 4 MiB。");
      setResult({ report: inspectLoraRetest(readLoraJson(await file.text())), imported: true });
    } catch (e) {
      setError(e instanceof Error && e.name === "Error" ? e.message : "无法读取复测 JSON。");
    } finally {
      setPending(null);
    }
  }
  return (
    <section
      id="lora-retest"
      aria-label={t("LoRA 独立复测", "Independent LoRA replay")}
      className="my-4 scroll-mt-28 rounded-2xl border border-cyan-300/20 bg-slate-950/70 p-4 text-sm text-slate-100"
    >
      <h3 className="text-lg font-semibold">{t("LoRA 复测", "LoRA replay")}</h3>
      <p className="mt-1 leading-6 text-slate-400">
        {t(
          "基座、挂载 LoRA、卸载后各答一次。默认 3 题 × 3 个种子，共 27 次作答，另有 3 次检查与预热。仅使用本机已有的 MLX 权重。",
          "Compare the same base before, during and after LoRA. The default 3 tasks and 3 seeds produce 27 answers plus 3 warm-up and check calls. Uses installed MLX weights only.",
        )}
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="min-w-0 flex-1 basis-64">
          {t("已完成的作业与检查点", "Completed job and checkpoint")}
          <select
            className={field + " mt-1"}
            disabled={!!pending}
            value={selection}
            onChange={(e) => setSelection(e.target.value)}
          >
            <option value="">
              {choices.length
                ? t("选择复测对象", "Choose a checkpoint")
                : t("当前工作区无已完成作业，可导入记录", "No completed jobs. Import a replay file.")}
            </option>
            {choices.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className={button} disabled={!selected || !!pending} onClick={run}>
          {pending ? t("正在核对…", "Checking…") : t("开始本机复测", "Run locally")}
        </button>
        {pending === "run" && (
          <button type="button" className={button} onClick={() => active.current?.abort()}>
            {t("停止复测", "Stop replay")}
          </button>
        )}
        <label className={button + " cursor-pointer focus-within:ring"}>
          {t("导入复测 JSON", "Import replay JSON")}
          <input
            aria-label={t("导入 LoRA 复测记录", "Import LoRA replay")}
            className="sr-only"
            type="file"
            accept=".json"
            disabled={!!pending}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void load(file);
            }}
          />
        </label>
      </div>
      <details className="mt-3">
        <summary className="cursor-pointer text-cyan-200">
          {custom.trim() ? t("使用自选材料", "Custom cases enabled") : t("使用新测试题", "Use custom cases")}
        </summary>
        <p className="my-2 text-xs leading-5 text-slate-300">
          {t(
            "请使用未参与训练或检查点筛选的材料。同一来源填相同的 source，译本可用 originalSourceGroupId 标注原作。最多 20 题，留空恢复默认题目。仅提交给本机服务。",
            "Use material excluded from training and checkpoint selection. Reuse source IDs or link translations via originalSourceGroupId. Up to 20 cases. Leave blank for defaults. Sent to your local service only.",
          )}
        </p>
        <textarea
          className={field}
          aria-label={t("自选材料 JSON", "Custom cases JSON")}
          disabled={!!pending}
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          placeholder={
            english
              ? '[{"id":"m1","source":"minutes","instruction":"Return JSON with room as a string.","material":"The meeting moved to B02.","expected":{"room":"B02"}}]'
              : '[{"id":"m1","source":"会议记录","instruction":"只输出 JSON，字段 room 为会议室编号字符串。","material":"例会移至 B02 会议室。","expected":{"room":"B02"}}]'
          }
        />
      </details>
      {error && (
        <p role="alert" className="mt-3 text-amber-200">
          {retestMessage(error, english)}
        </p>
      )}
      {result && <LoraRetestResult english={english} key={result.report.data.adapterSha256} {...result} />}
    </section>
  );
}
