"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { UpgradeArtwork } from "./UpgradeArtwork";
import { type FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { agentTargets as builtinAgentTargets } from "@/lib/agent/catalog";
import { BENCHMARK_RUN_API_PATH } from "@/features/benchmark/contracts";
import type { AgentBenchmarkResponse } from "@/lib/agent/types";

export function BenchmarkRescueConsole() {
  const ui = useInterfaceText();
  const suites = [
    { id: "daily-regression", label: ui("日常回归", "Daily regression", "日常迴歸", "일일 회귀", "日次回帰") },
    { id: "weekly-regression", label: ui("周级回归", "Weekly regression", "每週迴歸", "주간 회귀", "週次回帰") },
    { id: "milestone-formal", label: ui("正式报告版", "Formal report", "正式報告版", "공식 보고서", "正式レポート") },
    { id: "milestone-full", label: ui("全量版", "Full suite", "完整版", "전체 모음", "全件評価") }
  ];
  const [agentTargets, setAvailableTargets] = useState(builtinAgentTargets);
  const [stale, setStale] = useState(false);
  const [targetId, setTargetId] = useState("local-qwen35-0.8b-4bit");
  const [suiteId, setSuiteId] = useState("milestone-formal");
  const [contextWindow, setContextWindow] = useState(32768);
  const [runs, setRuns] = useState(1);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<AgentBenchmarkResponse | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadAvailableTargets() {
      try {
        const response = await fetch("/api/agent/targets", { cache: "no-store" });
        const payload = (await response.json()) as { targets?: typeof builtinAgentTargets };
        if (cancelled) return;
        if (!response.ok || !Array.isArray(payload.targets) || !payload.targets.length) {
          setStale(true);
          return;
        }
        setStale(false);
        setAvailableTargets(payload.targets);
      } catch {
        if (!cancelled) setStale(true);
      }
    }

    void loadAvailableTargets();
    const timer = window.setInterval(() => {
      void loadAvailableTargets();
    }, 30000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  // Do not silently redirect a run if the last selected model disappears during refresh.
  const selected = agentTargets.find(target => target.id === targetId);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !selected) return;
    setPending(true);
    setError("");
    setResult(null);

    try {
      const next = await fetch(BENCHMARK_RUN_API_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetIds: [targetId],
          benchmarkMode: "suite",
          suiteId,
          runs,
          contextWindow,
          maxTokens: 128,
          providerProfile: "balanced",
          thinkingMode: "standard"
        })
      });
      const data = (await next.json()) as AgentBenchmarkResponse & { error?: string };
      if (!next.ok || !Array.isArray(data.results)) {
        throw new Error(data.error || ui("未获得有效答卷。", "No usable result was returned.", "未獲得有效答卷。", "유효한 답변이 없습니다.", "有効な回答が得られませんでした。"));
      }
      setResult(data);
    } catch (benchmarkError) {
      setError(benchmarkError instanceof Error && !(benchmarkError instanceof SyntaxError) && !(benchmarkError instanceof TypeError)
        ? benchmarkError.message
        : ui("未收到有效响应。请在历史答卷中核对运行状态，避免重复请求。", "No response received. Check the run history before retrying.", "未收到有效響應。請在歷程答卷中核對執行狀態，避免重復請求。", "응답을 받지 못했습니다. 중복 요청을 방지하려면 실행 기록을 먼저 확인하세요.", "応答がありません。重複を避けるため、再試行の前に実行履歴を確認してください。"));
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="workbench quick-suite px-4 py-6 sm:px-7">
      <div className="mx-auto w-full max-w-5xl space-y-5">
        <header className="eval-heading">
          <div>
            <h1>{ui("简易评测", "Basic benchmark", "簡易評測", "간편 평가", "簡易評価")}</h1>
            <p>{ui("用一个模型运行预设评测集。每次最多输出 128 tokens。", "Run a preset suite on one model with up to 128 output tokens per answer.", "用一個模型執行預設評測集。每次最多輸出 128 tokens。", "모델 하나로 사전 설정된 평가를 실행합니다. 답변당 최대 128토큰입니다.", "1つのモデルで既定の評価を実行します。回答は各128トークンまでです。")}</p>
          </div>
          <Link href="/benchmarks">← {ui("返回模型评测", "Back to model evaluation", "返回模型評測", "벤치마크로 돌아가기", "ベンチマークに戻る")}</Link>
        </header>
        <form onSubmit={handleSubmit} aria-busy={pending} className="eval-panel">
          <fieldset disabled={pending}>
            <legend className="sr-only">{ui("评测设置", "Evaluation settings", "評測設定", "평가 설정", "評価設定")}</legend>
            <label>
              {ui("测试目标", "Model", "測試目標", "평가 모델", "評価モデル")}
              <select required value={selected ? targetId : ""} onChange={event => setTargetId(event.target.value)}>
                {!selected && <option value="">{ui("请重新选择模型", "Choose another model", "請重新選擇模型", "모델을 다시 선택하세요", "モデルを再選択してください")}</option>}
                {agentTargets.map(target => (
                  <option key={target.id} value={target.id}>{target.label}</option>
                ))}
              </select>
            </label>
            <label>
              {ui("评测集", "Suite", "評測集", "평가 모음", "評価スイート")}
              <select value={suiteId} onChange={event => setSuiteId(event.target.value)}>
                {suites.map(suite => (
                  <option key={suite.id} value={suite.id}>{suite.label}</option>
                ))}
              </select>
            </label>
            <label>
              {ui("上下文长度", "Context window", "上下文長度", "컨텍스트 길이", "コンテキスト長")}
              <select value={contextWindow} onChange={event => setContextWindow(Number(event.target.value))}>
                {[4096, 8192, 16384, 32768].map(option => (
                  <option key={option} value={option}>{option / 1024}K</option>
                ))}
              </select>
            </label>
            <label>
              {ui("每题次数", "Runs per task", "每題次數", "문제당 실행 횟수", "1問あたりの実行回数")}
              <input type="number" required min={1} max={5} value={runs || ""} onChange={event => setRuns(Number(event.target.value))} />
            </label>
          </fieldset>
          {stale && <p className="mt-3 text-amber-200" role="status">
            {ui("未能刷新模型目录，当前列表可能已过期。请确认模型仍可用。", "The model list may be out of date. Check availability before running.", "未能重新整理模型目錄，當前列表可能已過期。請確認模型仍可用。", "모델 목록을 갱신하지 못했습니다. 실행할 모델을 사용할 수 있는지 확인하세요.", "一覧を更新できませんでした。モデルが利用可能か確認してください。")}
          </p>}
          {!selected && <p className="mt-3 text-amber-200" role="alert">{ui("所选目标已不可用，请另选模型。", "The selected model is unavailable. Choose another model.", "所選目標已不可用，請另選模型。", "선택한 모델을 사용할 수 없습니다. 다른 모델을 선택하세요.", "選択したモデルは利用できません。別のモデルを選択してください。")}</p>}
          <div className="quick-run">
            <div>
              {selected && <p className={selected.execution === "local" ? "text-slate-400" : "text-amber-200"}>
                {selected.execution === "local" ? ui("本机配置", "Local configuration", "本機設定", "로컬 구성", "ローカル設定") : ui("题目将发送至", "Tasks will be sent to", "題目將發送至", "문제 전송 대상", "課題の送信先")} · {selected.providerLabel}
                {selected.modelDefault && <> · <bdi>{selected.modelDefault}</bdi></>}
              </p>}
              <p className="text-slate-400">{ui("均衡策略 · 标准思考模式", "Balanced profile · Standard thinking", "均衡策略 · 標準思考模式", "균형 전략 · 표준 추론 모드", "バランス重視 · 標準思考モード")}</p>
            </div>
            <button type="submit" disabled={pending || !selected} className="studio-primary disabled:opacity-60">
              <StudioIcon name={pending ? "clock" : "play"} size={16}/>{pending ? ui("运行中…", "Running…", "執行中…", "실행 중…", "実行中…") : ui("开始评测", "Run suite", "開始評測", "평가 시작", "評価を開始")}
            </button>
          </div>
          {error && <p role="alert" className="mt-4 text-rose-300">{error}</p>}
        </form>

        <section className="eval-panel" aria-labelledby="suite-results">
          <div className="eval-input">
            <h2 id="suite-results">{ui("评测结果", "Results", "評測結果", "평가 결과", "評価結果")}</h2>
            <Link href="/benchmarks#benchmark-history"><StudioIcon name="history" size={16}/> {ui("历史答卷", "Run history", "歷程答卷", "실행 기록", "実行履歴")}</Link>
          </div>
          {!result && !pending && !error && <div className="quick-empty"><UpgradeArtwork kind="suite" /></div>}
          <p role="status" className={result ? "sr-only" : "quick-status"}>
            {pending && <progress aria-label={ui("评测进行中", "Running benchmark", "評測進行中", "평가 중", "評価中")} />}
            {pending ? ui("评测正在运行，请保持页面打开。", "Running the suite. Keep this page open.", "評測正在執行，請保持頁面打開。", "평가 중입니다. 페이지를 닫지 마세요.", "評価中です。このページを開いたままにしてください。")
              : result ? ui("评测已返回结果。", "Results available.", "評測已返回結果。", "평가 결과를 받았습니다.", "評価結果を受信しました。")
                : error ? ui("本次未获得结果。", "No result for this run.", "本次未獲得結果。", "이번 실행 결과가 없습니다.", "今回の結果はありません。")
                  : ui("运行后可查看首字延迟、吞吐和通过率。", "Time to first token, throughput and pass rate will appear here.", "執行後可檢視首字延遲、吞吐和通過率。", "실행 후 첫 토큰 지연 시간, 처리량 및 통과율을 확인할 수 있습니다.", "実行後に最初のトークンまでの時間、スループット、合格率を確認できます。")}
          </p>
          {result && <>
            <dl>
              <div><dt>{ui("运行编号", "Run ID", "執行編號", "실행 ID", "実行ID")}</dt><dd>{result.runId || "—"}</dd></div>
              <div><dt>{ui("评测集", "Suite", "評測集", "평가 모음", "評価スイート")}</dt><dd>{suites.find(option => option.id === result.suiteId)?.label || result.suiteLabel || "—"}</dd></div>
              <div><dt>{ui("任务数", "Workloads", "任務數", "작업 수", "課題数")}</dt><dd>{result.suiteWorkloadCount ?? "—"}</dd></div>
              <div><dt>{ui("生成时间", "Generated at", "生成時間", "생성 시각", "生成日時")}</dt><dd>{result.generatedAt || "—"}</dd></div>
            </dl>
            <div className="overflow-x-auto" role="region" tabIndex={0} aria-label={ui("模型指标", "Model metrics", "模型指標", "모델 지표", "モデル指標")}>
              <table>
                <caption className="sr-only">{ui("本次运行的模型指标", "Model metrics for this run", "本次執行的模型指標", "이번 실행의 모델 지표", "今回の評価のモデル指標")}</caption>
                <thead><tr>
                  <th scope="col">{ui("目标", "Model", "目標", "대상", "対象")}</th>
                  <th scope="col">{ui("上下文", "Context", "上下文", "컨텍스트", "コンテキスト")}</th>
                  <th scope="col">{ui("成功", "Successful", "成功", "성공", "成功")}</th>
                  <th scope="col">{ui("平均首字延迟", "Avg. TTFT", "平均首字延遲", "평균 첫 토큰 지연", "平均初回応答時間")}</th>
                  <th scope="col">{ui("平均耗时", "Avg. latency", "平均耗時", "평균 소요 시간", "平均所要時間")}</th>
                  <th scope="col">{ui("平均吞吐", "Avg. throughput", "平均吞吐", "평균 처리량", "平均スループット")}</th>
                  <th scope="col">{ui("通过率", "Pass rate", "通過率", "통과율", "合格率")}</th>
                </tr></thead>
                <tbody>
                  {result.results.map(item => (
                    <tr key={`${item.targetId}:${item.providerProfile || "na"}:${item.thinkingMode || "na"}`}>
                      <th scope="row">{item.targetLabel}</th>
                      <td>{Math.floor(item.contextWindow / 1024)}K</td>
                      <td>{item.okRuns}/{item.runs}</td>
                      <td>{metric(item.avgFirstTokenLatencyMs, " ms", 1)}</td>
                      <td>{metric(item.avgLatencyMs, " ms", 1)}</td>
                      <td>{metric(item.avgTokenThroughputTps, " tok/s")}</td>
                      <td>{metric(item.passRate, "%")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>}
        </section>
      </div>
    </main>
  );
}

function metric(value: number | null | undefined, unit: string, digits = 2) {
  return typeof value === "number" && Number.isFinite(value) ? value.toFixed(digits) + unit : "—";
}
