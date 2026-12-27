"use client";

import { useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useDeviceReportText } from "./device-report-copy";
import { readDetails } from "./DeviceTimeline";
import { windowPair } from "./device-recovery";
import { elapsed, type DeviceRow } from "./device-breakdown";
import type { Receipt } from "./device-receipt";
import pane from "./DeviceInsight.module.css";
import css from "./DeviceRecovery.module.css";

type Slot = ReturnType<typeof windowPair>["slots"][number];
type Props = { first: Receipt; second: Receipt };

export function DeviceRecoveryPair(props: Props) {
  const t = useInterfaceText();
  const [open, setOpen] = useState(false);
  return (
    <details
      className={`analysis-pane ${css.panel} ${pane.pane}`}
      data-recovery-pair=""
      onToggle={(ev) => setOpen(ev.currentTarget.open)}
    >
      <summary>
        {t(
          "两次运行覆盖了哪些窗口？",
          "Which windows were covered?",
          "兩次執行涵蓋了哪些視窗？",
          "두 실행에서 측정한 구간",
          "両方で計測できた区間",
        )}
      </summary>
      {open && <PairReview {...props} />}
    </details>
  );
}

function PairReview({ first, second }: Props) {
  const t = useInterfaceText();
  const { t: m } = useDeviceReportText();
  const view = windowPair(first, second);
  const [key, setKey] = useState("");
  const active =
    view.slots.find((s) => s.key === key) ??
    view.slots.find((s) => s.mode === "a" || s.mode === "b") ??
    view.slots[0];
  const judgement = {
    equal: t("一致", "Same", "相同", "동일", "一致"),
    different: t("不同", "Different", "不同", "다름", "異なる"),
    unknown: t("未知", "Unknown", "未知", "알 수 없음", "不明"),
  };
  const mode = {
    both: t("均完成", "Both complete", "均完成", "모두 완료", "両方完了"),
    a: t("仅 A 完成", "A only", "僅 A 完成", "A만 완료", "A のみ完了"),
    b: t("仅 B 完成", "B only", "僅 B 完成", "B만 완료", "B のみ完了"),
    neither: t("均未完成", "Neither complete", "均未完成", "모두 미완료", "両方未完了"),
  };
  if (view.identical) return <p className={css.notice}>{m("同一次运行，重复导入不会增加复测次数。")}</p>;
  return (
    <div className={css.stack}>
      <p>
        {t(
          "按并发、到达率和窗序对齐。只核对覆盖，不合并两轮请求。关闭将清除这里导入的明细。",
          "Matched by concurrency, rate and window number. Only coverage is compared. Runs stay separate. Closing clears details imported here.",
          "依並行數、到達率和視窗順序對齊。僅覆核涵蓋範圍，不合併兩次請求。關閉會清除此處的明細。",
          "동시 요청 수, 도착률, 구간 순서로 측정 범위만 확인합니다. 두 실행을 합치지 않습니다. 닫으면 여기서 불러온 내역이 지워집니다.",
          "同時数、到着率、区間番号で対応付け、範囲だけを比較します。結果は統合せず、閉じるとここで読み込んだ明細を消去します。",
        )}
      </p>
      {!view.sameRecipe && (
        <p className={css.notice}>
          {t(
            "配方不同。同一档位不代表相同测试条件。",
            "Recipes differ. Equal load levels do not establish comparable conditions.",
            "配方不同，相同檔位不代表相同測試條件。",
            "설정이 달라 같은 부하 단계도 시험 조건이 다를 수 있습니다.",
            "設定が異なるため、同じ段階でも計測条件は一致しない場合があります。",
          )}
        </p>
      )}
      <dl className={css.metrics}>
        {(
          [
            [mode.both, view.both],
            [mode.a, view.onlyA],
            [mode.b, view.onlyB],
          ] as const
        ).map(([label, count]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd data-paired-count="">{count}</dd>
          </div>
        ))}
      </dl>
      <div className={pane.flex}>
        <span>
          {t("预热前后驻留", "Residency around warm-up", "預熱前後駐留", "예열 전후 상주", "予熱前後の常駐")} ·{" "}
          {judgement[view.residency]}
        </span>
        <span>
          {t(
            "预热输入及缓存量",
            "Warm-up input and cache counts",
            "預熱輸入與快取量",
            "예열 입력 및 캐시 수",
            "予熱時の入力とキャッシュ量",
          )}{" "}
          · {judgement[view.cache]}
        </span>
        <span>
          {t("压力传感器", "Pressure sensor", "壓力感測器", "압력 센서", "圧力センサー")} · {judgement[view.sensor]}
        </span>
      </div>
      <div className={css.list}>
        {view.slots.map((s) => {
          const plan = s.a ?? s.b!;
          return (
            <button
              type="button"
              key={s.key}
              data-paired-slot={s.key}
              disabled={!s.a?.stage && !s.b?.stage}
              data-state={s.mode === "a" || s.mode === "b" ? "partial" : "other"}
              aria-pressed={active.key === s.key}
              onClick={() => setKey(s.key)}
            >
              <span>
                {m("目标并发 {0}", plan.level)}
                {plan.rate !== null ? " · " + m("目标每秒 {0} 次", plan.rate) : ""} · #{plan.window}
              </span>
              <span>{mode[s.mode]}</span>
            </button>
          );
        })}
      </div>
      <p role="status">
        {mode[active.mode]} ·{" "}
        {t("响应计时来源", "Response timing source", "回應計時來源", "응답 측정 출처", "応答の計測元")} ·{" "}
        {judgement[active.source]}
      </p>
      <div className={css.pair}>
        <PairSide report={first} entry={active.a} side="A" />
        <PairSide report={second} entry={active.b} side="B" />
      </div>
    </div>
  );
}

function PairSide({ side, report, entry }: { side: "A" | "B"; report: Receipt; entry: Slot["a"] }) {
  const t = useInterfaceText();
  const { t: m, message } = useDeviceReportText();
  const [all, setAll] = useState<DeviceRow[][]>();
  const [reading, setReading] = useState(false);
  const [error, setError] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLOListElement>(null);
  const token = useRef(0);
  const stage = entry?.stage;
  const selected = entry && all?.[entry.index];
  async function load(file: File) {
    const task = ++token.current;
    setError(false);
    setReading(true);
    try {
      const parsed = await readDetails(file, report);
      if (task === token.current) setAll(parsed);
    } catch {
      if (task === token.current) setError(true);
    } finally {
      if (task === token.current) setReading(false);
    }
  }
  const label =
    t("本窗请求", "Requests in this window", "本視窗請求", "이 구간의 요청", "この区間のリクエスト") + " " + side;
  return (
    <div data-pair-side={side}>
      <strong>
        {side} ·{" "}
        {!entry
          ? t("配方未包含", "Not planned", "配方未包含", "계획에 없음", "予定外")
          : !stage
            ? t("未开始", "Not started", "未開始", "시작 전", "未開始")
            : stage.incomplete
              ? t("中止", "Stopped", "中止", "중단", "中断")
              : t("完成", "Complete", "完成", "완료", "完了")}
      </strong>
      {stage && (
        <p>
          {m("派发")} {stage.dispatched} / {stage.planned} · {m("成功")} {stage.succeeded}
        </p>
      )}
      {report.stages.length > 0 && (
        <div className={pane.flex}>
          <label className={`analysis-action ${css.file}`}>
            {t("载入逐题明细", "Open request details", "載入逐題明細", "요청 내역 열기", "リクエスト明細を開く")}{" "}
            {side}
            <input
              ref={input}
              type="file"
              className="sr-only"
              accept="application/json,.json"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void load(file);
              }}
            />
          </label>
          {(all || reading) && (
            <button
              type="button"
              className="analysis-action"
              onClick={() => {
                ++token.current;
                setAll(undefined);
                setReading(false);
                setError(false);
                input.current?.focus();
              }}
            >
              {t("清除", "Clear", "清除", "지우기", "解除")} {side}
            </button>
          )}
        </div>
      )}
      {error && (
        <p role="alert">
          {m("请检查明细是否来自同一次运行，计数、时序和配方是否一致。")}
          {all && m("仍显示上次导入的明细。")}
        </p>
      )}
      {reading && <p role="status">{m("正在核对明细…")}</p>}
      {stage && selected && (
        <>
          <button
            type="button"
            className="analysis-action"
            data-open-requests=""
            onClick={() => {
              panel.current?.focus();
              panel.current?.scrollIntoView({ block: "center" });
            }}
          >
            {label} · {selected.length}
          </button>
          <ol key={entry.index} className={css.rows} aria-label={label} ref={panel} tabIndex={0}>
            {selected.map((row, i) => (
              <li key={i}>
                #{i + 1} ·{" "}
                {row.status === "success"
                  ? row.correct
                    ? row.timely
                      ? m("按时答对")
                      : m("迟到")
                    : m("答错")
                  : message(
                      row.status === "unsent"
                        ? "未派发"
                        : row.status === "queue-full"
                          ? "队满"
                          : row.status === "cancelled"
                            ? "客户端取消"
                            : "未完成请求",
                    )}{" "}
                · {elapsed(row) === null ? "—" : elapsed(row) + " ms"}
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
