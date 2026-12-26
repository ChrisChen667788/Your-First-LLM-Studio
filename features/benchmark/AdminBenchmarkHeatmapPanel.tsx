"use client";

import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";
import type { AdminBenchmarkHeatmapMetricKey } from "@/features/admin/dashboard-filter-state";
import {
  buildDirectionalHeatmapCellClass,
} from "./analysis-formatters";

type HeatmapRow = {
  providerProfile: string;
  cells: Array<{
    thinkingMode: string;
    sampleCount: number;
    avgFirstTokenLatencyMs: number;
    avgLatencyMs: number;
    avgTokenThroughputTps: number;
    avgSuccessRate: number;
  }>;
};

type HeatmapTarget = {
  id: string;
  label: string;
  modelDefault: string;
  thinkingModelDefault?: string;
};

export function AdminBenchmarkHeatmapPanel({
  locale,
  rows,
  targets,
  selectedTargetIds,
  targetVersions,
  metric,
  setMetric,
  windowMinutes,
  setWindowMinutes,
  promptScope,
  setPromptScope,
  sampleStatus,
  setSampleStatus,
  labels,
}: {
  locale: AppLocale;
  rows: HeatmapRow[];
  targets: HeatmapTarget[];
  selectedTargetIds: string[];
  targetVersions: Array<{
    targetId: string;
    standardResolvedModel: string;
    thinkingResolvedModel?: string | null;
  }>;
  metric: AdminBenchmarkHeatmapMetricKey;
  setMetric: (value: AdminBenchmarkHeatmapMetricKey) => void;
  windowMinutes: number;
  setWindowMinutes: (value: number) => void;
  promptScope: "all" | "fixed-only";
  setPromptScope: (value: "all" | "fixed-only") => void;
  sampleStatus: "all" | "success" | "failed";
  setSampleStatus: (value: "all" | "success" | "failed") => void;
  labels: Record<string, string>;
}) {
  const t = interfaceText(locale);
  const selectedTargets = targets.filter(target => selectedTargetIds.includes(target.id));
  const first = selectedTargets[0];
  const version = targetVersions.find(entry => entry.targetId === first?.id);
  const standard = version?.standardResolvedModel ?? first?.modelDefault;
  const thinking = version ? version.thinkingResolvedModel : first?.thinkingModelDefault;
  const noSamples = t("暂无样本", "No samples yet", "尚無樣本", "표본 없음", "サンプルなし");
  const profile = t("服务策略", "Service profile", "服務策略", "서비스 설정", "サービス設定");
  const title = t("策略与思考模式对比", "Service profiles by reasoning mode", "策略與思考模式比較", "서비스 설정과 추론 모드 비교", "サービス設定と思考モードの比較");
  const filters = {
    time: t("时间范围", "Time window", "時間範圍", "시간 범위", "期間"),
    prompt: t("提示词", "Prompts", "提示詞", "프롬프트", "プロンプト"),
    sample: t("样本状态", "Sample status", "樣本狀態", "표본 상태", "サンプルの状態"),
    metric: t("指标", "Metric", "指標", "지표", "指標"),
  };
  const metrics = {
    "first-token": t("首字等待", "First token", "首字等待", "첫 토큰 지연", "初回トークン時間"),
    "total-latency": t("总耗时", "Total time", "總耗時", "총 소요 시간", "所要時間"),
    throughput: t("吞吐量", "Throughput", "吞吐量", "처리량", "スループット"),
    "success-rate": t("成功率", "Success rate", "成功率", "성공률", "成功率"),
  };
  const modes = Array.from(new Set(["standard", "thinking", ...rows.flatMap(row => row.cells.map(cell => cell.thinkingMode))]));
  const modeName = (key: string) => key === "standard" ? t("标准", "Standard", "標準", "표준", "標準")
    : key === "thinking" ? t("思考", "Reasoning", "思考", "추론", "思考") : key;
  const profiles: Record<string, string> = {
    speed: t("速度优先", "Speed", "速度優先", "속도 우선", "速度優先"),
    balanced: t("均衡", "Balanced", "均衡", "균형", "バランス"),
    "tool-first": t("工具优先", "Tools first", "工具優先", "도구 우선", "ツール優先"),
    default: t("默认", "Default", "預設", "기본", "既定"),
  };
  const hints: Record<string, string> = {
    "speed:standard": t("短答与首字延迟测试", "Short replies and first-token checks", "短答與首字延遲測試", "짧은 답변 및 첫 토큰 지연 확인", "短い回答と初回トークン時間の確認"),
    "speed:thinking": t("小规模推理试跑", "Short exploratory reasoning runs", "小規模推論試跑", "소규모 추론 시험", "小規模な推論の試行"),
    "balanced:standard": t("日常任务对比", "Everyday comparisons", "日常任務比較", "일상 작업 비교", "日常の作業比較"),
    "balanced:thinking": t("复杂问答与长推理", "Complex questions and longer reasoning", "複雜問答與長推論", "복잡한 질의응답과 긴 추론", "複雑な質問と長い推論"),
    "tool-first:standard": t("工具调用与代码问答", "Tool calls and code questions", "工具呼叫與程式碼問答", "도구 호출과 코드 질의응답", "ツール呼び出しとコードの質問"),
    "tool-first:thinking": t("多步工具推理", "Multi-step reasoning with tools", "多步驟工具推論", "다단계 도구 추론", "ツールを使った多段階の推論"),
  };
  const values = rows
    .flatMap(row => row.cells.filter(cell => cell.sampleCount > 0).map(cell => metricValue(cell, metric)))
    .filter(value => Number.isFinite(value) && value >= 0);
  const min = values.length ? Math.min(...values) : 0;
  const max = values.length ? Math.max(...values) : 0;
  const higherIsBetter = metric === "throughput" || metric === "success-rate";
  const control = "min-h-8 max-w-full rounded-lg border border-white/10 bg-black/25 px-3 py-1 text-xs text-slate-100";
  const keys = Object.keys(metrics) as AdminBenchmarkHeatmapMetricKey[];
  return (
    <section className="min-w-0 space-y-3 rounded-2xl border border-white/10 bg-black/20 p-4">
      <h3 className="font-medium text-slate-100">{title}</h3>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label={filters.time} value={windowMinutes} onChange={event => setWindowMinutes(Number(event.target.value))} className={control}>
          {[60, 180, 720, 1440].map(value => <option key={value} value={value}>
            {filters.time} · {value / 60}{t(" 小时", " h", " 小時", "시간", "時間")}
          </option>)}
        </select>
        <select aria-label={filters.prompt} value={promptScope} onChange={event => setPromptScope(event.target.value as typeof promptScope)} className={control}>
          <option value="all">{t("全部提示词", "All prompts", "全部提示詞", "모든 프롬프트", "すべてのプロンプト")}</option>
          <option value="fixed-only">{t("仅固定题组", "Fixed sets only", "僅固定題組", "고정 문제만", "固定セットのみ")}</option>
        </select>
        <select aria-label={filters.sample} value={sampleStatus} onChange={event => setSampleStatus(event.target.value as typeof sampleStatus)} className={control}>
          <option value="all">{t("全部样本", "All samples", "全部樣本", "모든 표본", "全サンプル")}</option>
          <option value="success">{t("成功样本", "Successful samples", "成功樣本", "성공한 표본", "成功したサンプル")}</option>
          <option value="failed">{t("失败样本", "Failed samples", "失敗樣本", "실패한 표본", "失敗したサンプル")}</option>
        </select>
        <select aria-label={filters.metric} value={metric} onChange={event => setMetric(event.target.value as AdminBenchmarkHeatmapMetricKey)} className={control}>
          {keys.map(key => <option key={key} value={key}>{filters.metric} · {metrics[key]}</option>)}
        </select>
      </div>
      <div className="space-y-1 text-xs leading-5 text-slate-400 [overflow-wrap:anywhere]">
        <p className="font-medium text-slate-100" role="status">
          {!first ? t("尚未选择评测对象。", "No target selected.", "尚未選取評測對象。", "평가 대상을 선택하지 않았습니다.", "評価対象が未選択です。")
            : selectedTargets.length === 1 ? <>
              <bdi>{first.label}</bdi> · <bdi>{standard}</bdi>
              {thinking && thinking !== standard && <> · {modeName("thinking")} <bdi>{thinking}</bdi></>}
            </> : <>
              {t("合并评测对象", "Aggregated targets", "彙整評測對象", "통합 평가 대상", "集計対象")} {selectedTargets.length} ·{" "}
              <bdi>{selectedTargets.slice(0, 3).map(target => target.label).join(" / ")}</bdi>
              {selectedTargets.length > 3 && " +" + (selectedTargets.length - 3)}
            </>}
        </p>
        <p>{t("按所选对象汇总策略表现，不能用于单个模型排名。", "This compares strategies across selected targets. It cannot rank individual models.", "依所選對象彙整策略表現，無法用於個別模型排名。", "선택한 대상의 전략별 결과입니다. 개별 모델 순위로 사용할 수 없습니다.", "選択した対象の設定別集計です。個々のモデルの順位は判断できません。")}</p>
      </div>
      {!rows.length ? <p className="py-4 text-center text-sm text-slate-400" role="status">{noSamples}</p> :
        <div tabIndex={0} role="region" aria-label={title} className="overflow-x-auto rounded-xl border border-white/10">
          <table className="w-full min-w-[32rem] text-left text-sm">
            <caption className="sr-only">{title} · {metrics[metric]}</caption>
            <thead className="bg-white/5 text-xs text-slate-400"><tr>
              <th scope="col" className="px-3 py-2">{profile}</th>
              {modes.map(mode => <th scope="col" className="px-3 py-2" key={mode}>{modeName(mode)}</th>)}
            </tr></thead>
            <tbody>{rows.map(row => (
              <tr key={row.providerProfile} className="border-t border-white/10">
                <th scope="row" className="max-w-40 px-3 py-2 font-medium text-slate-100 [overflow-wrap:anywhere]">
                  {Object.hasOwn(profiles, row.providerProfile) ? profiles[row.providerProfile] : row.providerProfile}
                </th>
                {modes.map(mode => {
                  const cell = row.cells.find(entry => entry.thinkingMode === mode);
                  if (!cell?.sampleCount) return <td key={mode} className="px-3 py-4 text-xs text-slate-400">{noSamples}</td>;
                  const value = metricValue(cell, metric);
                  const hint = hints[row.providerProfile + ":" + mode];
                  return (
                    <td key={mode} className="min-w-48 px-2 py-2 align-top">
                      <div className={`space-y-2 rounded-lg border border-white/10 p-3 tabular-nums ${buildDirectionalHeatmapCellClass(value, min, max, higherIsBetter)}`}>
                        <div className="flex flex-wrap items-baseline justify-between gap-1">
                          <strong className="text-base font-semibold text-white">{formatMetric(cell, metric, labels.tokensPerSecond)}</strong>
                          <span className="text-xs text-slate-300">n={cell.sampleCount}</span>
                        </div>
                        <dl className="space-y-1 text-xs text-slate-200">
                          {keys.filter(key => key !== metric).map(key => (
                            <div key={key} className="flex flex-wrap justify-between gap-x-2">
                              <dt>{metrics[key]}</dt><dd>{formatMetric(cell, key, labels.tokensPerSecond)}</dd>
                            </div>
                          ))}
                        </dl>
                        {hint && <p className="border-t border-white/10 pt-2 text-xs text-slate-300">
                          {t("适用", "Use for", "適用", "권장 용도", "用途")} · {hint}
                        </p>}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}</tbody>
          </table>
        </div>}
    </section>
  );
}

function metricValue(cell: HeatmapRow["cells"][number], metric: AdminBenchmarkHeatmapMetricKey) {
  if (metric === "first-token") return cell.avgFirstTokenLatencyMs;
  if (metric === "throughput") return cell.avgTokenThroughputTps;
  if (metric === "success-rate") return cell.avgSuccessRate;
  return cell.avgLatencyMs;
}

function formatMetric(cell: HeatmapRow["cells"][number], metric: AdminBenchmarkHeatmapMetricKey, tokensPerSecond: string) {
  if (metric === "first-token") return `${cell.avgFirstTokenLatencyMs.toFixed(1)} ms`;
  if (metric === "throughput") return `${cell.avgTokenThroughputTps.toFixed(2)} ${tokensPerSecond}`;
  if (metric === "success-rate") return `${cell.avgSuccessRate.toFixed(1)}%`;
  return `${cell.avgLatencyMs.toFixed(1)} ms`;
}
