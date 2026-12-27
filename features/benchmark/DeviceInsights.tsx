"use client";
import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useDeviceReportText } from "./device-report-copy";
import { loadCurve, recoveryProbe, runCoverage, scheduledLoad, taskDrift } from "./device-insights";
import { DeviceTargetReplay } from "./DeviceTargetReplay";
import { DeviceReplication, DeviceObservation } from "./DeviceReplication";
import type { Receipt } from "./device-receipt";
import styles from "./DeviceInsight.module.css";

const StartupCheck = dynamic(() => import("./StartupCheck").then(m => m.StartupCheck));
const StopReview = dynamic(() => import("./StopReview"));

type Props = { report: Receipt };

function Coverage({ report }: Props) {
  const ui = useInterfaceText();
  const { t, locale } = useDeviceReportText();
  const result = runCoverage(report);
  const next = recoveryProbe(report);
  return (
    <>
      <dl className={styles.box}>
        <div>
          <dt>{t("完整窗口")}</dt>
          <dd>
            {result.completed} / {result.windows}
          </dd>
        </div>
        <div>
          <dt>{ui("计时请求总数", "Planned timed requests", "計時請求總數", "계획된 측정 요청", "計測予定件数")}</dt>
          <dd>{result.timed}</dd>
        </div>
        <div>
          <dt>{ui("已用 / 时限", "Elapsed / limit", "已用 / 時限", "경과 / 제한", "経過 / 制限")}</dt>
          <dd>
            {(result.elapsedMs / 1000).toLocaleString(locale)} / {result.budget / 1000} s
          </dd>
        </div>
      </dl>
      <dl className={styles.box}>
        <div>
          <dt>
            {ui(
              "未开启窗口中的请求",
              "Tasks in unopened windows",
              "未開啟視窗中的請求",
              "미시작 구간의 요청",
              "未開始区間の予定件数",
            )}
          </dt>
          <dd>{result.unstarted}</dd>
        </div>
        <div>
          <dt>
            {ui("已开窗但未派发", "Unsent in started windows", "已開窗但未派發", "시작한 구간의 미전송", "開始済み区間の未送信")}
          </dt>
          <dd>{result.unsent}</dd>
        </div>
        <div>
          <dt>{t("派发后未完成")}</dt>
          <dd>{result.failed}</dd>
        </div>
        <div>
          <dt>{ui("所有错误答案", "All incorrect answers", "所有錯誤答案", "전체 오답", "全誤答")}</dt>
          <dd>{result.wrong}</dd>
        </div>
        <div>
          <dt>{t("答对但迟到")}</dt>
          <dd>{result.late}</dd>
        </div>
        <div>
          <dt>{t("按时且正确")}</dt>
          <dd>{result.passed}</dd>
        </div>
      </dl>
      <p className="analysis-note">
        {ui(
          "从头复测最多调用模型（含预热）",
          "Full restart limit, including warmup",
          "從頭複測最多呼叫模型（含預熱）",
          "예열 포함 전체 재실행 최대 호출 수",
          "再実行時の最大呼び出し数（予熱を含む）",
        )}{" "}
        · {result.restart}
      </p>
      {next && (
        <details className={styles.row}>
          <summary>
            {ui(
              "先检查一次串行服务",
              "Check the service in serial first",
              "先檢查一次串行服務",
              "단일 요청부터 확인",
              "まず直列で動作確認",
            )}{" "}
            · {ui("最多", "Up to", "最多", "최대", "最大")} {next.calls}
          </summary>
          <p>
            {ui(
              "替换 MODEL_ID 和端口，确认服务在本机且未转发后运行。只检查一窗，不复现原负载。",
              "Replace MODEL_ID and the port. Check for forwarding before running locally. One window only, outside the original load test.",
              "替換 MODEL_ID 和連接埠，確認服務在本機且未轉送後執行。僅檢查一窗，不重現原負載。",
              "MODEL_ID와 포트를 바꾸고 로컬 실행과 전달 여부를 확인하세요. 기존 부하와 별개로 한 구간만 검사합니다.",
              "MODEL_ID とポートを置き換え、ローカル実行と転送先を確認してください。元の負荷試験とは別に1区間だけ確認します。",
            )}
          </p>
          <code className="block break-all">{next.command}</code>
        </details>
      )}
    </>
  );
}

function Curve({ report }: Props) {
  const ui = useInterfaceText();
  const { t, locale } = useDeviceReportText();
  const data = loadCurve(report);
  const fmt = (value: number | null, unit = "") =>
    value === null ? "—" : value.toLocaleString(locale, { maximumFractionDigits: 3 }) + unit;
  return (
    <>
      <p className="analysis-note">
        {ui(
          "以单请求为基准。吞吐量按整档总时长计算，延迟取最慢窗口的分位数。未达在途数、缺窗或计时不足时留空。",
          "Relative to one in flight. Throughput uses total level time. Latency shows the worst window percentile. Missing load, windows or timings stay blank.",
          "以單請求為基準。吞吐量按整檔總時長計算，延遲取最慢視窗的分位數。未達在途數、缺窗或計時不足時留空。",
          "단일 요청 대비 처리량은 단계 총시간으로 계산합니다. 지연은 구간 중 가장 큰 백분위입니다. 부하, 구간 또는 측정값이 부족하면 비워 둡니다.",
          "同時1件を基準に、各段階の総時間で処理量を算出。遅延は区間ごとの分位点の最大値です。負荷、区間や計測値が不足すると空欄になります。",
        )}
      </p>
      {data.map((row) => (
        <div className={styles.row} key={row.level}>
          <strong>{t("{0} 个在途", row.level)}</strong>
          {row.rate === null ? (
            <p>{t("窗口证据不足")}</p>
          ) : (
            <dl className={styles.box}>
              <div>
                <dt>{t("项/分")}</dt>
                <dd>{fmt(row.rate)}</dd>
              </div>
              <div>
                <dt>{ui("最慢窗有效吞吐", "Lowest goodput", "最慢窗有效吞吐", "최소 유효 처리량", "最低有効処理量")}</dt>
                <dd>{fmt(row.low)}</dd>
              </div>
              <div>
                <dt>
                  {ui(
                    "比前一档增加（项/分）",
                    "Change vs previous / min",
                    "比前一檔增加（項/分）",
                    "이전 단계 대비 분당 증감",
                    "直前段階との差 / 分",
                  )}
                </dt>
                <dd>{fmt(row.incremental)}</dd>
              </div>
              <div>
                <dt>
                  {ui(
                    "吞吐倍数 / 每路效率",
                    "Speedup / per-slot efficiency",
                    "吞吐倍數 / 每路效率",
                    "처리 배율 / 슬롯별 효율",
                    "処理倍率 / 枠あたり効率",
                  )}
                </dt>
                <dd>
                  {fmt(row.relative, "×")} / {fmt(row.efficiency, "%")}
                </dd>
              </div>
              <div>
                <dt>
                  {ui(
                    "整题 / 首字 P50 倍数",
                    "Total / first text P50 ratios",
                    "整題 / 首字 P50 倍數",
                    "전체 / 첫 글자 P50 배율",
                    "全体 / 初回表示 P50 比",
                  )}
                </dt>
                <dd>
                  {fmt(row.slowdown, "×")} / {fmt(row.firstRatio, "×")}
                </dd>
              </div>
              <div>
                <dt>P50 / P95 / P99 · ms</dt>
                <dd>{[row.p50, row.p95, row.p99].map((v) => fmt(v)).join(" / ")}</dd>
              </div>
            </dl>
          )}
        </div>
      ))}
      <p className="analysis-note">
        {ui(
          "每路效率为吞吐倍数除以在途数。首字只用相同来源。P95 和 P99 每窗至少需 20 和 100 次成功。",
          "Efficiency divides speedup by in-flight slots. First-text ratios require the same clock. P95 and P99 require 20 and 100 successes per window.",
          "每路效率為吞吐倍數除以在途數。首字僅用相同來源。P95 和 P99 每窗至少需 20 和 100 次成功。",
          "효율은 처리 배율을 동시 요청 수로 나눈 값입니다. 첫 글자는 같은 출처만 비교합니다. 구간당 P95는 20회, P99는 100회 성공이 필요합니다.",
          "効率は処理倍率を同時件数で割った値です。初回表示は同じ計測元に限定。P95 と P99 の表示には各区間で20件と100件の成功が必要です。",
        )}
      </p>
    </>
  );
}

function Arrivals({ report }: Props) {
  const ui = useInterfaceText();
  const { t, locale } = useDeviceReportText();
  const data = scheduledLoad(report);
  const fmt = (n: number | null) => (n === null ? "—" : n.toLocaleString(locale, { maximumFractionDigits: 3 }));
  if (!data) return <p>{t("计划窗口未完整测量")}</p>;
  return (
    <>
      <p>{t("定时档按含排空的总时长计算，不用于判定连续达标档位。")}</p>
      <dl className={styles.box}>
        <div>
          <dt>{t("请求速率")}</dt>
          <dd>{fmt(data.rate)} /s</dd>
        </div>
        <div>
          <dt>{ui("已派发 / 计划", "Sent / planned", "已派發 / 計畫", "전송 / 계획", "送信済み / 予定")}</dt>
          <dd>
            {data.admitted} / {data.planned}
          </dd>
        </div>
        <div>
          <dt>{ui("曾排队 / 拒绝", "Queued / rejected", "曾排隊 / 拒絕", "대기 / 거부", "待機 / 拒否")}</dt>
          <dd>
            {fmt(data.queued)} / {data.full}
          </dd>
        </div>
        <div>
          <dt>{ui("最慢窗排队 P50", "Worst queue P50", "最慢窗排隊 P50", "최대 대기 P50", "最大待機 P50")}</dt>
          <dd>{fmt(data.worstQueue)} ms</dd>
        </div>
        <div>
          <dt>
            {t("排空时长")} · {t("排空占比")}
          </dt>
          <dd>
            {fmt(data.drain)} ms / {fmt(data.drainPct)}%
          </dd>
        </div>
        <div>
          <dt>
            {ui(
              "仅投递时长 / 含排空（项/分）",
              "Schedule only / with drain per min",
              "僅投遞時長 / 含排空（項/分）",
              "예약 구간만 / 소진 포함 분당",
              "投入時間のみ / 排出込みの分あたり件数",
            )}
          </dt>
          <dd>
            {fmt(data.onSchedule)} / {fmt(data.actual)}
          </dd>
        </div>
      </dl>
      {data.full > 0 && <p>{t("队列已满。降低投递速率，另开窗口复测。")}</p>}
      {data.windows.map((row) => (
        <p key={row.index}>
          {t("第 {0} 窗", row.index)} · {fmt(row.rate)} {t("项/分")} · {t("排空时长")} {fmt(row.drain)} ms ·{" "}
          {ui("拒绝", "Rejected", "拒絕", "거부", "拒否")} {row.rejected}
        </p>
      ))}
    </>
  );
}

function TaskDrift({ report }: Props) {
  const ui = useInterfaceText();
  const { t } = useDeviceReportText();
  const [level, setLevel] = useState(
    () =>
      report.recipe.levels.findLast((n) =>
        report.stages.some((s) => s.mode === "closed" && s.level === n && s.window === report.recipe.windows && !s.incomplete),
      ) ?? report.recipe.levels[0],
  );
  const [show, setShow] = useState("all");
  const [page, setPage] = useState(0);
  const data = useMemo(() => taskDrift(report, level), [report, level]);
  const codes: Record<string, string> = {
    P: t("按时答对"),
    W: t("答错"),
    L: t("答对但迟到"),
    X: t("迟到且答错"),
    "-": t("未完成"),
  };
  const filtered = data?.filter((row) => {
    if (show === "unstable") return !row.stable;
    if (show === "regressed") return row.changed !== null && row.changed < 0;
    if (show === "repaired") return row.changed !== null && row.changed > 0;
    if (show === "wrong") return row.wrong > 0;
    if (show === "late") return row.late > 0;
    if (show === "persistent") return !row.passed;
    return true;
  });
  return (
    <>
      <p className="analysis-note">
        {ui(
          "一行对应同一道公开题。按窗口顺序查看结果，重复运行不增加独立题数。",
          "Each row tracks one public task in window order. Repeats do not add independent tasks.",
          "一列對應同一道公開題。依視窗順序查看結果，重複執行不增加獨立題數。",
          "각 행은 구간 순서로 동일 공개 문제를 추적합니다. 반복은 독립 문제를 추가하지 않습니다.",
          "各行は同じ公開問題の区間順の結果です。繰り返しても独立した問題は増えません。",
        )}
      </p>
      <div className={styles.box}>
        <label>
          {t("在途档位")}
          <select
            value={level}
            onChange={(e) => {
              setLevel(Number(e.target.value));
              setShow("all");
              setPage(0);
            }}
          >
            {report.recipe.levels.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        {data && (
          <label>
            {ui("变化类型", "Outcome filter", "變化類型", "변화 유형", "変化の種類")}
            <select
              value={show}
              onChange={(e) => {
                setShow(e.target.value);
                setPage(0);
              }}
            >
              <option value="all">{t("全部请求")}</option>
              <option value="unstable">{ui("结果波动", "Unstable outcomes", "結果波動", "결과 변동", "結果の変動")}</option>
              <option value="persistent">
                {ui("从未按时答对", "Never passed", "從未準時答對", "한 번도 통과하지 못함", "期限内の正解なし")}
              </option>
              <option value="wrong">{t("答错")}</option>
              <option value="late">{t("答对但迟到")}</option>
              {level !== 1 && data[0]?.baseline != null && (
                <>
                  <option value="regressed">
                    {ui(
                      "比单请求少通过",
                      "Fewer passes than serial",
                      "比單請求少通過",
                      "단일 요청보다 통과 감소",
                      "直列より合格減",
                    )}
                  </option>
                  <option value="repaired">
                    {ui(
                      "比单请求多通过",
                      "More passes than serial",
                      "比單請求多通過",
                      "단일 요청보다 통과 증가",
                      "直列より合格増",
                    )}
                  </option>
                </>
              )}
            </select>
          </label>
        )}
      </div>
      {!data || !filtered ? (
        <p>
          {ui(
            "需至少两个完整达到负载的窗口及逐题标记。请用长短交替或四组干扰配方复测。",
            "Use mixed or control tasks with markers and at least two complete windows reaching the target load.",
            "需至少兩個完整達到負載的視窗及逐題標記。請用長短交替或四組干擾配方複測。",
            "해당 부하에 도달한 전체 구간 2개 이상과 문제별 기록이 필요합니다. 혼합 또는 대조 과제로 다시 실행하세요.",
            "負荷に達した完全な区間が2つ以上と各問の記録が必要です。長短交互または4条件の課題で再測定してください。",
          )}
        </p>
      ) : (
        <>
          <p role="status">
            {filtered.length} / {data.length} · {ui("结果波动", "Unstable", "結果波動", "변동", "変動")}{" "}
            {data.filter((row) => !row.stable).length}
          </p>
          {filtered.slice(page * 6, page * 6 + 6).map((row) => (
            <div key={row.task} className={styles.row}>
              <strong>
                #{row.task} · <code>amount</code> {row.amount}
              </strong>
              <p>{row.codes.map((code) => codes[code]).join(" → ")}</p>
              <p className="analysis-note">
                {t("按时答对")} {row.passed}/{row.codes.length}
                {row.baseline !== null && (
                  <>
                    {" "}
                    · {ui("单请求", "Serial", "單請求", "단일 요청", "直列")} {row.baseline}/{row.codes.length}
                  </>
                )}
              </p>
            </div>
          ))}
          {filtered.length > 6 && (
            <div className={styles.flex}>
              <button className="analysis-action" type="button" disabled={!page} onClick={() => setPage((p) => p - 1)}>
                {ui("上一页", "Previous", "上一頁", "이전", "前へ")}
              </button>
              <span aria-live="polite">
                {page + 1} / {Math.ceil(filtered.length / 6)}
              </span>
              <button
                className="analysis-action"
                type="button"
                disabled={(page + 1) * 6 >= filtered.length}
                onClick={() => setPage((p) => p + 1)}
              >
                {ui("下一页", "Next", "下一頁", "다음", "次へ")}
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}

export function DeviceInsights({ report, second, pairKey }: Props & { second?: Receipt; pairKey?: number }) {
  const [expanded, setExpanded] = useState(false);
  const ui = useInterfaceText();
  const [view, setView] = useState("coverage");
  const choices = [
    ["coverage", ui("计划与完成情况", "Plan and completion", "計畫與完成情況", "계획 및 완료", "計画と完了状況")],
    [
      "curve",
      ui(
        "负载增益与尾部延迟",
        "Load scaling and tail latency",
        "負載增益與尾端延遲",
        "부하 증가 및 꼬리 지연",
        "負荷増加とテール遅延",
      ),
    ],
    ["startup", ui("启动诊断", "Startup check", "啟動診斷", "시작 진단", "起動診断")],
    ["tasks", ui("同题跨窗变化", "Tasks across windows", "同題跨窗變化", "구간별 문제 변화", "区間ごとの同一問題の変化")],
    ["goals", ui("试算负载目标", "Try other load targets", "試算負載目標", "부하 목표 시뮬레이션", "負荷目標の試算")],
    ...(report.recipe.rate
      ? [["arrivals", ui("定时投递与排空", "Arrivals and drain time", "定時投遞與清空", "예약 도착 및 소진", "定時投入と排出")]]
      : []),
    ["interruptions", ui("中止记录与反馈","Stop reports and feedback","中止記錄與回饋","중단 기록 및 피드백","停止記録とフィードバック")],
    ["repeats", ui("多份摘要复核", "Review multiple runs", "多份摘要複核", "여러 실행 검토", "複数の実行を検証")],
    [
      "share",
      ui("分享去标识摘要", "Share a redacted summary", "分享去識別摘要", "식별자 제거 요약 공유", "識別情報を除いて共有"),
    ],
  ];
  const [opened, setOpened] = useState(false);
  return (
    <details
      className={"analysis-pane " + styles.pane}
      data-load="insights"
      onToggle={(e) => {
        if (e.currentTarget.open) setOpened(true);
        setExpanded(e.currentTarget.open);
      }}
    >
      <summary>
        {ui(
          "复核负载与复测结果",
          "Inspect load and repeat runs",
          "複核負載與複測結果",
          "부하 및 반복 실행 검토",
          "負荷と再測定の検証",
        )}
      </summary>
      {opened && (
        <>
          <div className={styles.box}>
            <label>
              {ui("查看内容", "View", "檢視內容", "보기", "表示内容")}
              <select value={view} onChange={(e) => setView(e.currentTarget.value)}>
                {choices.map(([key, title]) => (
                  <option key={key} value={key}>
                    {title}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className={styles.group}>
            {view === "coverage" && <Coverage report={report} />}
            {expanded && view === "startup" && <StartupCheck key={second ? "pair-" + pairKey : "single"} report={report} second={second} />}
            {view === "curve" && <Curve report={report} />}
            {view === "tasks" && <TaskDrift report={report} />}
            {view === "goals" && <DeviceTargetReplay report={report} />}
            {view === "arrivals" && <Arrivals report={report} />}
            <div hidden={view !== "repeats"} className={styles.group}>
              <DeviceReplication report={report} />
            </div>
            {view === "interruptions" && <StopReview report={report} />}
            {view === "share" && <DeviceObservation report={report} />}
          </div>
        </>
      )}
    </details>
  );
}
