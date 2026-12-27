import type { Stage } from "./device-receipt";
import type { interfaceText } from "@/components/layout/workspace-routes";

type T = ReturnType<typeof interfaceText>;
type Metric = {
  title: string;
  read: (stage: Stage) => number | null | undefined;
  unit?: "ms" | "/s" | "/min";
  exception?: boolean;
};

export function windowColumns(t: T) {
  return {
    planned: { title: t("计划", "Planned", "計畫", "계획", "予定"), read: (s) => s.planned },
    dispatched: { title: t("派发", "Sent", "已送出", "전송", "送信"), read: (s) => s.dispatched },
    succeeded: { title: t("成功", "Succeeded", "成功", "성공", "成功"), read: (s) => s.succeeded },
    correctTimely: {
      title: t("按时且正确", "On time & correct", "準時且正確", "시간 내 정답", "期限内の正解"),
      read: (s) => s.correctTimely,
    },
    first: {
      title: t("首字 P50", "First text P50", "首字 P50", "첫 글자 P50", "初回表示 P50"),
      read: (s) => (!s.incomplete && s.firstVisibleCount === s.succeeded ? s.firstVisibleP50Ms : null),
      unit: "ms",
    },
    elapsed: {
      title: t("总耗时 P50", "Total P50", "總耗時 P50", "전체 P50", "合計 P50"),
      read: (s) => s.incomplete ? null : s.p50Ms,
      unit: "ms",
    },
    goodput: {
      title: t("按时且正确", "On time & correct", "準時且正確", "시간 내 정답", "期限内の正解"),
      read: (s) => s.incomplete ? null : s.businessGoodputPerMin,
      unit: "/min",
    },
    timely: {
      title: t("按时", "On time", "準時", "시간 내 완료", "期限内"),
      read: (s) => s.incomplete ? null : s.serviceGoodputRps,
      unit: "/s",
    },
    wrong: {
      title: t("答错", "Wrong", "答錯", "오답", "誤答"),
      read: (s) => s.succeeded - s.correct,
      exception: true,
    },
    late: {
      title: t("正确但超时限", "Late correct", "正確但逾時限", "지연 정답", "期限後の正解"),
      read: (s) => s.correct - s.correctTimely,
      exception: true,
    },
    timeouts: {
      title: t("超时", "Timeouts", "逾時", "시간 초과", "タイムアウト"),
      read: (s) => s.timeouts,
      exception: true,
    },
    cancelled: {
      title: t("取消", "Cancelled", "取消", "취소", "キャンセル"),
      read: (s) => s.cancelled,
      exception: true,
    },
    failed: { title: t("失败", "Failed", "失敗", "실패", "失敗"), read: (s) => s.failed, exception: true },
    unsent: {
      title: t("未派发", "Not sent", "未送出", "미전송", "未送信"),
      read: (s) => s.unsent,
      exception: true,
    },
    queueFull: {
      title: t("其中队满", "Of which queue full", "其中佇列已滿", "대기열 초과", "うち満杯"),
      read: (s) => s.queueFull,
      exception: true,
    },
    queued: { title: t("入队", "Queued", "排隊", "대기", "キュー数"), read: (s) => s.queued },
    queue: {
      title: t("排队 P50", "Queue P50", "排隊 P50", "대기 P50", "待ち P50"),
      read: (s) => s.incomplete ? null : s.queueP50Ms,
      unit: "ms",
    },
    drain: { title: t("排空", "Drain", "清空", "소진", "排出"), read: (s) => s.incomplete ? null : s.drainMs, unit: "ms" },
    firstDelta: {
      title: t("首增量 P50", "First delta P50", "首增量 P50", "첫 증분 P50", "初回差分 P50"),
      read: (s) => s.incomplete ? null : s.firstDeltaP50Ms,
      unit: "ms",
    },
    p95: { title: "P95", read: (s) => s.incomplete ? null : s.p95Ms, unit: "ms" },
    p99: { title: "P99", read: (s) => s.incomplete ? null : s.p99Ms, unit: "ms" },
  } satisfies Record<string, Metric>;
}

export type WindowMetric = keyof ReturnType<typeof windowColumns>;
export type WindowSort = { key: WindowMetric; order: "ascending" | "descending" };
export const windowViews = {
  summary: ["planned", "dispatched", "succeeded", "correctTimely", "first", "elapsed", "goodput"],
  waits: ["queued", "queue", "drain", "firstDelta", "first", "elapsed", "p95", "p99"],
  misses: ["wrong", "late", "timeouts", "cancelled", "failed", "unsent", "queueFull"],
  rates: ["planned", "succeeded", "correctTimely", "timely", "goodput"],
} as const satisfies Record<string, readonly WindowMetric[]>;

export function orderedWindows(
  stages: Stage[],
  onlyMisses: boolean,
  metric?: Metric,
  order: WindowSort["order"] = "ascending",
) {
  const rows = stages
    .map((stage, index) => ({ index, stage }))
    .filter(({ stage }) => !onlyMisses || stage.correctTimely < stage.planned || stage.incomplete);
  if (metric)
    rows.sort((a, b) => {
      const left = metric.read(a.stage),
        right = metric.read(b.stage);
      // Unobserved values stay below measured results in either direction.
      if (left == null || right == null) return Number(left == null) - Number(right == null);
      return order === "ascending" ? left - right : right - left;
    });
  return rows;
}

export function metricTitle(metric: Metric) {
  return metric.title + (metric.unit ? " (" + metric.unit + ")" : "");
}
export function metricText(metric: Metric, stage: Stage) {
  const n = metric.read(stage);
  if (n == null) return "—";
  if (metric.unit === "ms") return Math.round(n).toString();
  if (metric.unit === "/s") return n.toFixed(2);
  if (metric.unit === "/min") return n.toFixed(1);
  return n.toString();
}
export function windowName(stage: Stage, t: T) {
  const level =
    stage.mode === "closed"
      ? stage.level + t(" 个在途", " in flight", " 個在途", " 동시 요청", " 並列")
      : stage.rate + " /s";
  return (
    level +
    " · #" +
    stage.window +
    (stage.incomplete ? " · " + t("中断", "Stopped", "中斷", "중단", "中断") : "")
  );
}

// Only displayed metrics and their unit-bearing labels leave the view, never run IDs, prompts or model metadata.
export function copyWindowRows(stages: Stage[], metrics: Metric[], t: T) {
  return [
    [
      t("负载 · 窗口", "Load · Window", "負載 · 視窗", "부하 · 구간", "負荷 · 区間"),
      ...metrics.map(metricTitle),
    ],
    ...stages.map((s) => [windowName(s, t), ...metrics.map((metric) => metricText(metric, s))]),
  ]
    .map((row) => row.join("\t"))
    .join("\n");
}
