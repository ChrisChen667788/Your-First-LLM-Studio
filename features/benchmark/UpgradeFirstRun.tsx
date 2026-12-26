"use client";
import React, { useEffect, useState } from "react";
import examples from "./offline-pairs.json";
import type { readDesktopFirstRunReadiness } from "@/features/desktop/first-run-readiness";

type Diagnostics = ReturnType<typeof readDesktopFirstRunReadiness> & { gateway: string; preview?: { version: string; buildId: string } };
export function UpgradeFirstRun({ onReplay, showExample, refreshKey, isEnglish = false, localCount }: {
  refreshKey?: number;
  showExample?: boolean;
  onReplay: (prompt: string) => void;
  isEnglish?: boolean;
  localCount?: number;
}) {
  const t = (zh: string, en: string) => isEnglish ? en : zh;
  const action = localCount === 0 ? t("连接本机服务", "Connect a local server")
    : localCount === 1 ? t("添加对照模型", "Add a second model")
    : t("用我的模型跑一次", "Choose my models");
  // Wait for the catalog to settle before treating the default as an explicit user choice.
  const [selection, setExample] = useState<number | null>();
  const example = selection === undefined ? (showExample || localCount === 0 ? 0 : null) : selection;
  const [host, setHost] = useState<Diagnostics | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/desktop/readiness", { cache: "no-store", signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error();
        return r.json();
      })
      .then((result) => {
        if (controller.signal.aborted) return;
        if (!result?.host || !Array.isArray(result.checks)) throw new Error();
        setHost(result);
        setFailed(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) { setHost(null); setFailed(true); }
      });
    return () => controller.abort();
  }, [refreshKey]);
  const current = example === null ? null : examples.cases[example];
  const check = (id: string) => host?.checks.find((c) => c.id === id)?.status;
  function go() {
    setExample(null);
    const field = document.querySelector<HTMLSelectElement>("#upgrade-plan select");
    if (localCount !== undefined ? localCount < 2 : field && field.options.length < 3) {
      const setup = document.querySelector<HTMLDetailsElement>("#upgrade-plan details[data-endpoint]");
      if (setup) {
        setup.open = true;
        setup.querySelector("summary")?.focus();
        setup.scrollIntoView({ block: "center" });
        return;
      }
    }
    field?.focus();
    document.getElementById("upgrade-plan")?.scrollIntoView({ block: "start" });
  }
  return (
    <section
      aria-label={t("首次比较", "First comparison")}
      className="intro-panel"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-semibold">{t("用相同任务比较两套配置", "Compare two models on the same tasks")}</h2>
          <p className="mt-1 text-sm text-slate-400">{localCount === 0
            ? t("暂无本机模型。可先看保存的回答，无需下载模型或发送题目。", "No local models listed. Explore recorded answers without downloading a model or sending a task.")
            : localCount === 1
              ? t("已有一份配置。请在服务中添加第二个模型后刷新，或连接另一个服务。", "One configuration listed. Add a second model and refresh, or connect another service.")
              : t("选择当前模型和候选模型，用自己的任务对照。", "Choose a baseline and a candidate to compare on your own tasks.")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" aria-expanded={!!current} className="rounded-lg border border-white/15 px-4 py-2 text-sm"
            onClick={() => setExample(example === null ? 0 : null)}>
            {current ? t("收起离线示例","Hide example") : t("看离线示例","View offline example")}
          </button>
          <button type="button" className="studio-primary" onClick={go}>{action}</button>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-white/10 pt-3 text-sm text-slate-400">
        <span>{host ? [host.host.platform === "darwin" ? "macOS" : host.host.platform,host.host.architecture,
          Math.round(host.host.memoryBytes / 2 ** 30) + " GiB", "Node " + host.host.nodeVersion].join(" · ")
          : failed ? t("无法读取设备信息，可继续查看示例。","Device details unavailable. Offline examples still work.") : t("正在检查本机环境…","Checking this device…")}</span>
        {host?.gateway === "reachable" && <span className="text-emerald-200">{t("MLX 网关已连接", "MLX gateway connected")}</span>}
        {host?.gateway === "offline" && check("apple-silicon") === "pass" && <span>{t("MLX 未连接。使用 Ollama 或 LM Studio 无需启动 MLX。", "MLX is offline. Ollama and LM Studio can run independently.")}</span>}
        {host?.gateway === "unchecked" && <span>{t("未能确认 MLX 网关状态。", "MLX gateway status unknown.")}</span>}
        {host?.gateway === "missing-runtime" && <span className="text-amber-200">{t("无法加载 MLX。请检查 Python 和 mlx-lm 后重启网关。", "MLX failed to load. Check Python and mlx-lm, then restart the gateway.")}</span>}
        {host?.preview && <span>{t("预览版", "Preview")} {host.preview.version.split("-")[0]} · {t("构建", "Build")} {host.preview.buildId}</span>}
        <a href="/models" className="text-cyan-200 hover:underline">{t("管理模型 →", "Manage models →")}</a>
      </div>
      {host && check("application-storage") === "blocked" && (
        <p role="alert" className="text-amber-200">
          {host.storageConflict
            ? t("发现两处历史数据。请用 --data-dir 指定要打开的目录后重启。", "Two data folders contain prior work. Choose one with --data-dir and restart.")
            : t("答卷目录不可用。请接回原盘、核对写入权限，并将数据目录放在公开资源和构建目录之外。", "Answer storage unavailable. Reconnect the drive, check write access and keep data outside public or build folders.")}
        </p>
      )}
      {host && check("node-runtime") === "blocked" && <p className="text-amber-200">{t("请使用 Node 22.13 至 22.x 或预览包内置的运行时。", "Use Node 22.13 through 22.x or the runtime bundled with the preview.")}</p>}
      {host && check("apple-silicon") === "blocked" && <p className="mt-2 text-sm text-slate-300">{t("这台设备无法运行 Apple Silicon 版 MLX，可连接已有的本机推理服务。", "Apple Silicon MLX is unavailable here. Connect an existing local inference service.")}</p>}
      {host && check("apple-silicon") === "pass" && host.gateway !== "reachable" && !host.preview && (
        <details className="mt-2 text-sm text-slate-300">
          <summary className="cursor-pointer text-cyan-200">{t("使用 MLX 网关", "Use the MLX gateway")}</summary>
          <p className="mt-2">{t("在项目目录激活已安装 mlx-lm 的 Python 环境，运行以下命令，再点「重新检查本机」。",
            "From the project folder, activate a Python environment with mlx-lm. Run this command, then select Check again.")}</p>
          <code className="break-all">python scripts/local_model_gateway_supervisor.py</code>
        </details>
      )}
      {current && (
        <div className="mt-4 space-y-3 border-t border-white/10 pt-4">
          <p className="text-xs text-slate-400">
            {examples.date} · {examples.device} · {t("历史原答，每题各一次", "Original Chinese tasks and recorded answers, one run each")}
          </p>
          <div className="flex gap-4">
            {examples.cases.map((item, i) => (
              <button
                type="button"
                key={isEnglish ? (["Rescheduled meeting", "Python fix"][i] ?? item.title) : item.title}
                aria-pressed={i === example}
                className={
                  i === example ? "border-b-2 border-cyan-200 pb-1 text-cyan-200" : "pb-1 text-slate-300"
                }
                onClick={() => setExample(i)}
              >
                {isEnglish ? (["Rescheduled meeting", "Python fix"][i] ?? item.title) : item.title}
              </button>
            ))}
          </div>
          <p lang="zh-CN" dir="auto" className="whitespace-pre-wrap text-sm">{current.prompt}</p>
          <div className="grid gap-3 md:grid-cols-2">
            {current.answers.map((a, i) => (
              <div key={a.model} className="rounded-xl bg-white/5 p-4">
                <p className="text-xs text-slate-300">
                  {i ? t("候选","Candidate") : t("当前","Baseline")} · {a.model} · {a.ms} ms
                </p>
                <pre dir="auto" className="my-3 whitespace-pre-wrap break-words text-lg">{a.answer}</pre>
                <p className="text-xs text-slate-400">{t("模板", "Template")} {a.template.slice(0, 12)}</p>
              </div>
            ))}
          </div>
          <p className="text-cyan-100">{isEnglish && example !== null ? ([
            "The final time was Thursday at 10 am. The baseline kept the old time. The candidate used the confirmed time.",
            "An empty list should return 0. Only the candidate handled the empty list before dividing.",
          ][example] ?? current.explanation) : current.explanation}</p>
          <p className="text-sm text-slate-300">
            {t("两套配置的模板不同，单题结果无法说明模型整体优劣。", "The templates differ. One example cannot establish which model is better overall.")}
          </p>
          <button
            type="button"
            onClick={() => {
              onReplay(current.prompt);
              go();
            }}
            className="text-sm text-cyan-200 underline"
          >
            {t("用我的配置复测这题（计入已见材料）", "Retest this task with my models (counts as seen)")}
          </button>
        </div>
      )}
    </section>
  );
}
