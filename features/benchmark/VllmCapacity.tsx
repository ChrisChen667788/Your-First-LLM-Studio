"use client";

import { useState, useRef, useEffect, useMemo, type ReactNode } from "react";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { readServeFile, ServeError, type ServeRun } from "./vllm-serve";
import {
  accounting,
  failureGroups,
  serveTraffic,
  reportedClocks,
  budgetFromFields,
  compareServe,
  byLength,
  replay,
  rowFilters,
  selectRows,
  serveProfiles,
  shareServe,
  type RowFilter,
  type ServeBudget,
} from "./vllm-capacity";
import base from "./DeviceInsight.module.css";
import styles from "./VllmCapacity.module.css";

function useCapacityText() {
  const t = useInterfaceText();
  const { locale } = useLocale();
  const formatter = useMemo(() => new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }), [locale]);
  const fmt = (n: number | null) =>
    n === null ? "—" : n !== 0 && Math.abs(n) < 0.001 ? n.toExponential(2) : formatter.format(n);
  return {
    t,
    fmt,
    queue: t("客户端排队", "Client queue", "用戶端排隊", "클라이언트 대기", "クライアント待機"),
    error: t("失败", "Failed", "失敗", "실패", "失敗"),
    unknown: t("缺测", "Unmeasured", "缺測", "미측정", "未計測"),
    pass: t("达标", "Within budget", "達標", "기준 충족", "基準内"),
    miss: t("超时限", "Over budget", "超時限", "기준 초과", "基準超過"),
    requested: t("计划", "Requested", "計畫", "계획", "予定"),
    measured: t("已计时", "Timed", "已計時", "측정됨", "計測済み"),
    queueLoss: t(
      "仅因排队超时",
      "Missed only due to queueing",
      "僅因排隊超時",
      "대기로 인한 초과",
      "待機だけで超過",
    ),
    end: t("整题", "End to end", "整題", "전체 응답", "応答完了"),
    change: t("变化", "Change", "變化", "변화", "変化"),
    all: t("全部", "All", "全部", "전체", "すべて"),
  };
}

function Grid({ title, headers, rows }: { title: string; headers: string[]; rows: ReactNode[][] }) {
  return (
    <div className={styles.sheet} role="region" tabIndex={0} aria-label={title}>
      <table>
        <caption className="sr-only">{title}</caption>
        <thead>
          <tr>
            {headers.map((h) => (
              <th scope="col" key={h}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Tiles({ cells }: { cells: [string, ReactNode][] }) {
  return (
    <dl className={base.box}>
      {cells.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function FailureReview({ run }: { run: ServeRun }) {
  const { t, fmt } = useCapacityText();
  const groups = failureGroups(run);
  if (run.failed === 0 || run.completed === run.requested) return null;
  if (!groups) return <p data-failures="missing" className="analysis-note">
    {t("缺少失败分类。错误原文不会用于推断状态码。","No failure breakdown. Error text is never used to infer codes.",
      "缺少失敗分類。不從錯誤原文推測狀態碼。","실패 분류가 없습니다. 오류 문구로 코드를 추정하지 않습니다.",
      "失敗の内訳がありません。エラー文からコードは推定しません。")}
  </p>;
  return <details data-failures="reported">
    <summary>{t("失败分类","Failure breakdown","失敗分類","실패 내역","失敗の内訳")} · {fmt(run.failed)}
      {run.failuresDerived && " · " + t("按分类合计","Summed from statuses","按分類加總","분류 합계","内訳の合計")}
    </summary>
    <div className={styles.statuses}>
      {run.failuresByStatus?.map(({code,count})=><span key={code ?? "unknown"}>
        {code === null ? t("无状态码","No status","無狀態碼","상태 코드 없음","コードなし") : "HTTP "+code}
        <strong>{fmt(count)}</strong>
      </span>)}
    </div>
    <p>{t("仅汇总正式请求。不能按状态码定位具体题目。","Measured requests only. Counts cannot identify individual requests.",
      "僅統計正式請求，無法從狀態碼定位題目。","측정 요청만 집계합니다. 상태 코드로 개별 요청을 식별할 수 없습니다.",
      "計測した要求のみ。件数から個々の要求は特定できません。")}</p>
    <ul className={styles.hints}>
      {!!groups.busy && <li>{t("429 或 503，先降速复测，核对限流和服务状态。","429 or 503. Retry at a lower rate and check service limits.",
        "429 或 503，先降速複測，檢查限流與服務狀態。","429 또는 503. 속도를 낮추고 서비스 제한을 확인하세요.",
        "429 または 503。レートを下げ、サービスの制限を確認してください。")}</li>}
      {!!groups.access && <li>{t("401、403 或 404，检查权限、服务路径和模型名。","401, 403 or 404. Check access, endpoint and model name.",
        "401、403 或 404，檢查權限、服務路徑與模型名稱。","401, 403 또는 404. 권한, 경로, 모델 이름을 확인하세요.",
        "401、403、404 は権限、接続先、モデル名を確認してください。")}</li>}
      {!!groups.unknown && <li>{t("未收到状态码，先检查连接和流式响应。不能据此判断过载。","Missing status. Check connectivity and stream validity before inferring overload.",
        "無狀態碼，請先檢查連線與串流回應。無法據此判定超載。","상태 코드가 없습니다. 과부하로 단정하기 전에 연결과 스트림을 확인하세요.",
        "コード未記録。過負荷と決めつけず接続とストリームを確認してください。")}</li>}
      {!!groups.client && <li>{t("其他 4xx，核对请求参数及输入长度。","Other 4xx. Review parameters and input length.",
        "其他 4xx，核對請求參數與輸入長度。","기타 4xx. 매개변수와 입력 길이를 확인하세요.","その他の 4xx はパラメータと入力長を確認してください。")}</li>}
      {!!groups.server && <li>{t("其他 5xx，先检查服务日志和内存。","Other 5xx. Check server logs and memory.",
        "其他 5xx，先檢查服務日誌與記憶體。","기타 5xx. 서버 로그와 메모리를 확인하세요.","その他の 5xx はサーバーログとメモリを確認してください。")}</li>}
      {!!groups.other && <li>{t("即使返回 2xx，流式内容也可能未通过客户端检查。","Even a 2xx response can fail client stream checks.",
        "即使收到 2xx，串流內容也可能未通過用戶端檢查。","2xx 응답도 스트림 검사에서 실패할 수 있습니다.","2xx でもストリーム検証に失敗する場合があります。")}</li>}
    </ul>
  </details>;
}

function Source({ run, slot }: { run: ServeRun; slot: string }) {
  const { t, fmt, error, queue, end, unknown } = useCapacityText();
  const group = {
    scheduled: t("定速投递", "Scheduled", "定速投遞", "일정 속도", "定率"),
    closed: t("固定在途上限", "Fixed concurrency cap", "固定在途上限", "동시성 제한", "同時実行上限"),
    unpaced: t("不限速", "Unpaced", "不限速", "속도 무제한", "レート制限なし"),
    variable: t("变速投递", "Variable rate", "變速投遞", "가변 속도", "可変レート"),
    unknown,
  }[serveTraffic(run)];
  const labels = {
    ttft: "TTFT",
    itl: "ITL",
    tpot: "TPOT",
    client_queue_time: queue,
    e2el: end,
    e2el_including_client_queue: t(
      "整题含排队",
      "End to end incl. queue",
      "整題含排隊",
      "대기 포함 전체",
      "待機込み",
    ),
  };
  const { missing, met, avgInput, avgOutput, completion, failedRps, observedRps } = accounting(run);
  const stats = reportedClocks(run);
  return (
    <div data-source={slot}>
      <div className="analysis-head">
        <h3>
          {slot} · {group} · {fmt(run.seconds)} s
        </h3>
        <span className="analysis-badge">
          {run.rows
            ? t("有逐项计时", "Request timings", "有逐項計時", "개별 측정", "個別計測あり")
            : t("仅看汇总", "Summary only", "僅看彙總", "요약만", "概要のみ")}
        </span>
      </div>
      <Tiles
        cells={[
          [
            t("完成 / 计划", "Completed / requested", "完成 / 計畫", "완료 / 계획", "完了 / 予定"),
            fmt(run.completed) + " / " + fmt(run.requested),
          ],
          [
            error + " / " + t("未覆盖", "Unaccounted", "未覆蓋", "미집계", "未集計"),
            fmt(run.failed) + " / " + fmt(missing),
          ],
          [t("完成率", "Completion", "完成率", "완료율", "完了率"), fmt(completion * 100) + "%"],
          [t("每秒完成", "Completed/s", "每秒完成", "초당 완료", "完了数/秒"), fmt(run.requestRps)],
          [
            t("每秒输出 token", "Output tokens/s", "每秒輸出 token", "출력 토큰/초", "出力トークン/秒"),
            fmt(run.outTps),
          ],
          [t("每秒总 token", "Total tokens/s", "每秒總 token", "전체 토큰/초", "総トークン/秒"), fmt(run.totalTps)],
        ]}
      />
      <FailureReview run={run} />
      <details data-original="">
        <summary>
          {t(
            "原始流量和延迟",
            "Original traffic and latency",
            "原始流量與延遲",
            "원본 부하 및 지연",
            "元の負荷と遅延",
          )}{" "}
          · {slot}
        </summary>
        <Tiles
          cells={[
            [
              t("设置速率 / 秒", "Target requests/s", "設定速率 / 秒", "설정 요청/초", "設定リクエスト/秒"),
              run.ramp ? group : run.rate === "inf" ? "∞" : fmt(run.rate),
            ],
            [
              t("每秒已记录 / 失败", "Recorded / failed per s", "每秒已記錄 / 失敗", "초당 기록 / 실패", "記録数 / 失敗数毎秒"),
              fmt(observedRps) + " / " + fmt(failedRps),
            ],
            [t("突发系数", "Burstiness", "突發係數", "버스트 계수", "バースト係数"), fmt(run.burst)],
            [
              t(
                "并发上限 / 成功请求重叠峰值",
                "Cap / peak overlapping successes",
                "並行上限 / 成功請求重疊峰值",
                "동시성 제한 / 성공 요청 중첩 최대",
                "同時実行上限 / 成功要求の重複ピーク",
              ),
              (run.knownCap && run.cap === null ? "∞" : fmt(run.cap)) + " / " + fmt(run.successOverlap),
            ],
            [
              t("单秒峰值 · 请求数 / 输出 token", "One-second peaks · requests / output tokens",
                "單秒峰值 · 請求數 / 輸出 token","1초 최대 · 요청 / 출력 토큰","1 秒間の最大値 · 要求数 / 出力トークン"),
              fmt(run.peak) + " / " + fmt(run.peakTokens),
            ],
            [
              t(
                "每次成功输入 / 输出 token",
                "Input / output tokens per success",
                "每次成功輸入 / 輸出 token",
                "성공당 입력 / 출력 토큰",
                "成功あたりの入出力トークン",
              ),
              fmt(avgInput) + " / " + fmt(avgOutput),
            ],
            [
              t(
                "原始达标数 / 每秒达标",
                "Original SLO count / rate per s",
                "原始達標數 / 每秒達標",
                "원래 기준 충족 수 / 초당",
                "元の基準達成数 / 秒あたり",
              ),
              fmt(met) + " / " + fmt(run.goodRps),
            ],
          ]}
        />
        <p className="analysis-note">
          {t("每秒已记录按完成与失败合计除以用时。同一秒可先后处理多个请求，两种单秒峰值也可能出现在不同时间。重叠峰值只看有起止计时的成功请求。",
            "Recorded/s divides completions plus failures by duration. Sequential requests can share a second. The two bucket peaks may differ in time. Overlap uses timed successes only.",
            "每秒記錄數按完成與失敗合計除以用時。同秒可先後處理多項請求，兩種單秒峰值也可能出現在不同時間。重疊峰值只計有起訖時間的成功請求。",
            "초당 기록은 완료와 실패의 합을 소요 시간으로 나눈 값입니다. 같은 초에 순차 요청이 가능하며 두 최대값의 시점은 다를 수 있습니다. 중첩은 시간이 확인된 성공 요청만 계산합니다.",
            "毎秒の記録数は完了と失敗の合計を所要時間で割った値です。1 秒内に複数の逐次要求が入り、ピークの秒が異なる場合もあります。重複は時刻が分かる成功要求のみです。")}
        </p>
        <p>
          {t(
            "原始达标数由 request_goodput 和实测秒数反算，门槛请查看原命令。",
            "Original SLO counts use request_goodput × duration. Check the original command for its thresholds.",
            "原始達標數由 request_goodput 和實測秒數反算，門檻請查看原命令。",
            "원래 충족 수는 request_goodput과 측정 시간의 곱입니다. 기준은 원래 명령에서 확인하세요.",
            "元の基準達成数は request_goodput と秒数の積です。閾値は実行コマンドで確認してください。",
          )}
        </p>
        {stats.length > 0 && (
          <Grid
            title={slot + " · ms"}
            headers={["ms", t("均值", "Mean", "平均", "평균", "平均"), "P50", "P95", "P99"]}
            rows={stats.map((r) => [labels[r.clock], fmt(r.mean), fmt(r.p50), fmt(r.p95), fmt(r.p99)])}
          />
        )}
        <p className="analysis-note">
          {t(
            "TTFT 是首个 token 到达时间，不保证看到正文。TPOT 不含首个 token，ITL 为相邻 token 间隔。完成不足 20 或 100 条分别隐藏 P95 或 P99。缺测记为 —。",
            "TTFT measures first token arrival, which may precede visible text. TPOT excludes the first token. ITL is inter-token latency. P95 and P99 require 20 and 100 completions respectively. A dash marks missing data.",
            "TTFT 是首個 token 到達時間，不保證看到正文。TPOT 不含首個 token，ITL 為相鄰 token 間隔。完成不足 20 或 100 條分別隱藏 P95 或 P99。缺測記為 —。",
            "TTFT는 첫 토큰 도착 시간으로 본문 표시 전일 수 있습니다. TPOT는 첫 토큰을 제외하고 ITL은 토큰 간격입니다. P95와 P99는 각각 20건과 100건 이상의 완료가 필요합니다. 미측정은 —입니다.",
            "TTFT は最初のトークン到着までの時間で、本文表示より早い場合があります。TPOT は最初のトークンを除き、ITL はトークン間隔です。P95 と P99 は各 20 件と 100 件以上の完了が必要です。未計測は — です。",
          )}
        </p>
      </details>
      {!run.rows && (
        <p className="analysis-note">
          {t(
            "逐项回放需要 latencies。有失败时还需 errors 标记。",
            "Replay needs latencies and, for failed runs, per-request error flags.",
            "逐項回放需要 latencies，有失敗時還需 errors 標記。",
            "개별 재생에는 latencies가 필요하며 실패 시 errors도 필요합니다.",
            "再計算には latencies が必要です。失敗があれば errors も必要です。",
          )}
        </p>
      )}
    </div>
  );
}

type Trial = NonNullable<ReturnType<typeof replay>>;

function TimingRows({ rows }: { rows: Trial["rows"] }) {
  const labels = useCapacityText();
  const { t, fmt, queue, queueLoss, end, all, miss, error, unknown } = labels;
  const [filter, setFilter] = useState<RowFilter>("all");
  const [sort, setSort] = useState<Parameters<typeof selectRows>[2]>("request");
  const [page, setPage] = useState(0);
  const filters = { all, miss, error, unknown, queueLoss, late: end, lateFirst: "TTFT", slowDecode: "TPOT" };
  const sorts = { request: "#", elapsed: end, firstElapsed: "TTFT", queue, decode: "TPOT" };
  const items = useMemo(() => selectRows(rows, filter, sort), [rows, filter, sort]);
  const pages = Math.ceil(items.length / 8);
  const at = Math.max(0, Math.min(page, pages - 1));
  const title = t("查找慢请求", "Find slow requests", "尋找慢請求", "느린 요청 찾기", "遅いリクエストを探す");
  return (
    <details>
      <summary>{title}</summary>
      <div className={base.box}>
        <label>
          {t("未达标条件", "Missed condition", "未達標條件", "미충족 조건", "未達条件")}
          <select
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value as RowFilter);
              setPage(0);
            }}
          >
            {rowFilters.map((k) => (
              <option key={k} value={k}>
                {filters[k]}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t(
            "原序号或耗时降序",
            "Original order or slowest first",
            "原序號或耗時降序",
            "원래 순서 또는 느린 순",
            "元の順序または遅い順",
          )}
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as typeof sort);
              setPage(0);
            }}
          >
            {Object.entries(sorts).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      {pages === 0 ? (
        <p role="status">{t("无匹配请求", "No matching requests", "無符合的請求", "해당 요청 없음", "該当なし")}</p>
      ) : (
        <Grid
          title={title}
          headers={[
            "#",
            t("结果", "Outcome", "結果", "결과", "結果"),
            end + " (ms)",
            queue + " (ms)",
            "TTFT (ms)",
            "TPOT (ms)",
            t("输入 / 输出 token", "In / out tokens", "輸入 / 輸出 token", "입력 / 출력 토큰", "入出力トークン"),
          ]}
          rows={items
            .slice(at * 8, at * 8 + 8)
            .map((r) => [
              r.request,
              labels[r.verdict],
              fmt(r.elapsed),
              fmt(r.queue),
              fmt(r.firstElapsed),
              fmt(r.decode),
              fmt(r.input) + " / " + fmt(r.output),
            ])}
        />
      )}
      {pages > 1 && (
        <div className={styles.controls}>
          <button className="analysis-action" type="button" disabled={!at} onClick={() => setPage(at - 1)}>
            {t("上一页", "Previous", "上一頁", "이전", "前へ")}
          </button>
          <span role="status">
            {at + 1} / {pages}
          </span>
          <button
            className="analysis-action"
            type="button"
            disabled={at + 1 >= pages}
            onClick={() => setPage(at + 1)}
          >
            {t("下一页", "Next", "下一頁", "다음", "次へ")}
          </button>
        </div>
      )}
    </details>
  );
}

function LengthGroups({ rows }: { rows: Trial["rows"] }) {
  const { t, fmt, requested, unknown, pass, measured } = useCapacityText();
  const [axis, setAxis] = useState<"input" | "output">("input");
  const [boundary, setBoundary] = useState("1024");
  const title = t("按长度核对", "Check by length", "依長度核對", "길이별 확인", "長さ別に確認");
  const groups = useMemo(
    () => byLength(rows, axis, /^\d{1,9}$/.test(boundary) ? +boundary : 0),
    [rows, axis, boundary],
  );
  const names = ["≤ " + boundary, "> " + boundary, unknown];
  return (
    <details>
      <summary>{title}</summary>
      <div className={base.box}>
        <label>
          {t("按哪项分组", "Group by", "分組依據", "그룹 기준", "分類基準")}
          <select value={axis} onChange={(e) => setAxis(e.target.value as typeof axis)}>
            <option value="input">
              {t("输入 token", "Input tokens", "輸入 token", "입력 토큰", "入力トークン")}
            </option>
            <option value="output">
              {t("输出 token", "Output tokens", "輸出 token", "출력 토큰", "出力トークン")}
            </option>
          </select>
        </label>
        <label>
          {t("分界值", "Split at", "分界值", "경계값", "境界値")}
          <input
            inputMode="numeric"
            maxLength={9}
            value={boundary}
            onChange={(e) => setBoundary(e.target.value)}
            aria-invalid={!groups}
          />
        </label>
      </div>
      {groups ? (
        <Grid
          title={title}
          headers={[
            "Tokens",
            pass + " / " + requested,
            measured,
            "P50 (ms)",
            "P95 (ms)",
            "P99 (ms)",
            t("最慢 (ms)", "Slowest (ms)", "最慢 (ms)", "최대 (ms)", "最長 (ms)"),
          ]}
          rows={groups.map((g, i) => [
            names[i],
            g.pass + " / " + g.requested,
            g.measured,
            fmt(g.p50),
            fmt(g.p95),
            fmt(g.p99),
            fmt(g.peak),
          ])}
        />
      ) : (
        <p role="alert">1 – 100,000,000</p>
      )}
      <p className="analysis-note">
        {t(
          "分组仅计有记录的请求。分位按成功且计时完整的请求线性插值。",
          "Groups include recorded requests only. Percentiles interpolate successful timings.",
          "分組僅計有記錄的請求。分位按成功且計時完整的請求線性內插。",
          "기록된 요청만 묶고 성공한 측정값으로 백분위를 보간합니다.",
          "記録のあるリクエストのみを集計し、成功した計測値から分位点を線形補間します。",
        )}
      </p>
    </details>
  );
}

function Limits({ trial, slot }: { trial: Trial; slot: string }) {
  const { t, fmt, error, miss, pass, unknown, queueLoss, end } = useCapacityText();
  const { stats: s } = trial;
  return (
    <div className={styles.summary} data-replay={slot}>
      <Tiles
        cells={[
          [slot + " · " + pass, s.pass + " / " + s.requested],
          [
            t("每秒达标范围", "Within budget/s", "每秒達標範圍", "초당 기준 충족 범위", "秒間達成数の範囲"),
            s.unknown ? fmt(trial.minRps) + " – " + fmt(trial.maxRps) : fmt(trial.minRps),
          ],
          [miss + " / " + error, s.misses + " / " + s.errors],
          [
            unknown + " / " + t("无记录", "Absent", "無記錄", "기록 없음", "記録なし"),
            s.unknown + " / " + s.absent,
          ],
        ]}
      />
      <div className={styles.track} aria-hidden="true">
        {[s.pass, s.misses, s.errors, s.unknown + s.absent].map((n, i) => (
          <i key={i} style={{ width: (n / s.requested) * 100 + "%" }} />
        ))}
      </div>
      <p>
        {t(
          "超出时限，可重叠",
          "Limits exceeded, overlaps allowed",
          "超出時限，可重疊",
          "제한 초과, 중복 가능",
          "超過件数、重複あり",
        )}{" "}
        · {end} {s.late} · TTFT {s.lateFirst} · TPOT {s.slowDecode} · {queueLoss} {s.queueLoss}
      </p>
      {s.recoverCount > 0 && (
        <p>
          {t(
            "只放宽整题时限到",
            "If only the deadline rises to",
            "只放寬整題時限到",
            "전체 허용 시간을 늘릴 경우",
            "応答完了期限のみ延長",
          )}{" "}
          <strong>{fmt(s.recoverAt)} ms</strong> · {pass} +{s.recoverCount}
        </p>
      )}
      <TimingRows rows={trial.rows} />
      <LengthGroups rows={trial.rows} />
    </div>
  );
}

function Comparison({
  comparison,
  confirm,
  change,
}: {
  comparison: ReturnType<typeof compareServe>;
  confirm: boolean;
  change: (ok: boolean) => void;
}) {
  const { t, fmt, pass } = useCapacityText();
  const { model, reasons, delta } = comparison;
  const names = {
    evidence: t("失败记录缺失、无状态码或需核对服务配置", "Missing failure evidence, no status or service setup needs review",
      "失敗記錄不足、無狀態碼或需核對服務設定","실패 기록, 상태 코드 또는 서비스 설정 확인 필요",
      "失敗記録、コードまたはサービス設定を確認"),
    peak: t("成功请求重叠数超过配置上限", "Overlapping successes exceed the configured cap",
      "成功請求重疊數超過設定上限","성공 요청 중첩이 설정 상한을 초과함","成功要求の重複数が設定上限を超過"),
    backend: t("接口类型不同", "Different backends", "介面類型不同", "백엔드 다름", "バックエンド相違"),
    tokenizer: t(
      "分词器不同或未知",
      "Tokenizer differs or is unknown",
      "分詞器不同或未知",
      "토크나이저 다름 또는 미상",
      "トークナイザー相違または不明",
    ),
    traffic: t(
      "速率、突发、并发不一致或无法固定",
      "Traffic profile differs or is incomplete",
      "速率、突發、並行不一致或無法固定",
      "부하 조건 불일치 또는 불명",
      "負荷条件が異なるか不明",
    ),
    length: t(
      "输入长度或顺序未对齐",
      "Input lengths or order differ",
      "輸入長度或順序未對齊",
      "입력 길이 또는 순서 불일치",
      "入力長または順序が不一致",
    ),
    coverage: t(
      "计划数或逐项记录不齐",
      "Incomplete or unequal coverage",
      "計畫數或逐項記錄不齊",
      "측정 범위 누락 또는 차이",
      "記録不足または件数不一致",
    ),
    timing: t("缺少关键计时", "Missing required timings", "缺少關鍵計時", "필수 측정 누락", "必要な計測値なし"),
    same: t("两份记录疑似重复", "Possible duplicate", "兩份記錄疑似重複", "중복 기록 가능성", "記録の重複の疑い"),
    confirmation: t(
      "需先核对原任务",
      "Check the original tasks",
      "請先確認原任務",
      "원래 작업 확인 필요",
      "元のタスクを確認",
    ),
  };
  const gained = t("恢复达标", "Recovered", "恢復達標", "회복", "改善");
  const lost = t("转为未达标", "Regressed", "轉為未達標", "악화", "悪化");
  return (
    <div className={base.group} data-pair="serve">
      <h3>
        B − A ·{" "}
        {model === null
          ? t("模型标识未知", "Model ID unknown", "模型識別未知", "모델 ID 미상", "モデル ID 不明")
          : model
            ? t("模型标识相同", "Same model ID", "模型識別相同", "같은 모델 ID", "同じモデル ID")
            : t("模型标识不同", "Different model IDs", "模型識別不同", "다른 모델 ID", "異なるモデル ID")}
      </h3>
      <div className={styles.controls}>
        <label>
          <input type="checkbox" checked={confirm} onChange={(e) => change(e.currentTarget.checked)} />
          {t(
            "我已核对两次的输入、顺序、采样、输出限制、预热和前缀缓存条件一致",
            "I verified matching inputs, order, sampling, output limits, warm-up and prefix cache conditions",
            "我已確認兩次的輸入、順序、取樣、輸出限制、預熱與前綴快取條件一致",
            "입력, 순서, 샘플링, 출력 제한, 예열 및 접두사 캐시 조건이 같음을 확인했습니다",
            "入力、順序、サンプリング、出力制限、予備実行とプレフィックスキャッシュ条件の一致を確認しました",
          )}
        </label>
      </div>
      {!delta ? (
        <p role="status">
          {t("暂不计算差异", "Comparison withheld", "暫不計算差異", "비교 보류", "差分計算を保留")} ·{" "}
          {reasons.map((r) => names[r]).join(" · ")}
        </p>
      ) : (
        <>
          <Tiles
            cells={[
              [pass, fmt(delta.pass)],
              [gained, delta.gains.length],
              [lost, delta.losses.length],
              [
                t("达标数 / 秒", "Within budget/s", "達標數 / 秒", "초당 기준 충족", "秒間達成数"),
                fmt(delta.goodput),
              ],
              [
                t("达标速率变化", "Rate change", "達標速率變化", "충족률 변화", "達成速度変化"),
                delta.relative === null ? "—" : fmt(100 * delta.relative) + "%",
              ],
              [t("完成数 / 秒", "Completed/s", "完成數 / 秒", "초당 완료", "秒間完了数"), fmt(delta.service)],
              [
                t("总输出 token", "Total output tokens", "總輸出 token", "총 출력 토큰", "総出力トークン"),
                fmt(delta.output),
              ],
            ]}
          />
          {!!(delta.gains.length + delta.losses.length) && (
            <Grid
              title="B − A"
              headers={["#", "A → B", "Δ ms"]}
              rows={[...delta.losses, ...delta.gains]
                .slice(0, 10)
                .map((r) => [r.request, r.changed === "lost" ? lost : gained, fmt(r.ms)])}
            />
          )}
          <p>
            {t(
              "最多显示十条变化，退步优先。差值描述这两次运行，无法分离硬件、缓存或模型的影响。",
              "Up to ten changes, regressions first. Differences describe these runs only. Hardware, caching and model effects can overlap.",
              "最多顯示十條變化，退步優先。差值無法分離硬體、快取或模型的影響。",
              "악화 우선 최대 10건입니다. 하드웨어, 캐시, 모델 영향을 분리할 수 없습니다.",
              "悪化を優先し最大10件。機器、キャッシュ、モデルの影響は切り分けられません。",
            )}
          </p>
        </>
      )}
    </div>
  );
}

function Share({
  a,
  b,
  budget,
  confirmed,
}: {
  a: ServeRun;
  b: ServeRun | null;
  budget: ServeBudget;
  confirmed: boolean;
}) {
  const { t } = useCapacityText();
  const [metrics, setMetrics] = useState(false);
  const text = useMemo(
    () => JSON.stringify(shareServe(a, b, budget, confirmed, metrics), null, 2),
    [a, b, budget, confirmed, metrics],
  );
  const title = t(
    "预览脱敏报告",
    "Preview redacted report",
    "預覽去識別報告",
    "비식별 보고서 미리보기",
    "匿名化レポートを確認",
  );
  return (
    <details>
      <summary>{title}</summary>
      <div className={base.group}>
        <p>
          {t(
            "默认包含投递类型、预算和计数。仅供他人阅读，无法作为原始测试导入。",
            "Includes traffic type, budgets and counts by default. Read-only, cannot be imported as an original run.",
            "預設包含投遞類型、預算和計數。僅供閱讀，無法作為原始測試匯入。",
            "기본 항목은 부하 유형, 기준, 건수입니다. 원본 측정으로 가져올 수 없습니다.",
            "既定では負荷種別、基準と件数のみ。元の計測として取り込めません。",
          )}
        </p>
        <div className={styles.controls}>
          <label>
            <input type="checkbox" checked={metrics} onChange={(e) => setMetrics(e.currentTarget.checked)} />
            {t(
              "附带速率、并发和汇总延迟",
              "Include rates, concurrency and latency summaries",
              "附上速率、並行和彙總延遲",
              "속도, 동시성 및 지연 요약 포함",
              "レート、同時実行数と遅延集計を含める",
            )}
          </label>
          <button
            type="button"
            className="analysis-action"
            onClick={() => {
              const a = document.createElement("a");
              a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
              a.download = "serve-observation.json";
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 1000);
            }}
          >
            {t("下载报告", "Download report", "下載報告", "보고서 다운로드", "レポートを保存")}
          </button>
        </div>
        <textarea aria-label={title} readOnly spellCheck={false} value={text} />
      </div>
    </details>
  );
}

function Replay({ a, b }: { a: ServeRun; b: ServeRun | null }) {
  const { t, end } = useCapacityText();
  const [confirmed, setConfirmed] = useState(false);
  const [deadline, setDeadline] = useState("5000");
  const [first, setFirst] = useState("500");
  const [decode, setDecode] = useState("");
  const [queue, setQueue] = useState(false);
  const budget = useMemo(() => budgetFromFields(deadline, first, decode, queue), [deadline, first, decode, queue]);
  const trials = useMemo(
    () => (budget ? { a: replay(a, budget), b: b && replay(b, budget) } : null),
    [a, b, budget],
  );
  const comparison = useMemo(
    () => (budget && b ? compareServe(a, b, budget, confirmed) : null),
    [a, b, budget, confirmed],
  );
  const names = {
    chat: t("对话", "Chat", "對話", "대화", "会話"),
    batch: t("批处理", "Batch", "批次", "일괄", "バッチ"),
    live: t("定速交互", "Scheduled interactive", "定速互動", "정속 대화", "定率対話"),
  };
  return (
    <>
      {(a.rows || b?.rows) && (
        <div>
          <div className="analysis-head">
            <h3>{t("试算时限", "Try another latency budget", "試算時限", "응답 제한 시험", "時間制限を試算")}</h3>
            <div className={styles.controls}>
              {(Object.keys(names) as Array<keyof typeof names>).map((k) => {
                const p = serveProfiles[k];
                return (
                  <button
                    key={k}
                    type="button"
                    className="analysis-action"
                    aria-pressed={
                      !!budget &&
                      budget.deadline === p.deadline &&
                      budget.first === p.first &&
                      budget.decode === p.decode &&
                      budget.includeQueue === p.includeQueue
                    }
                    onClick={() => {
                      setDeadline(String(p.deadline));
                      setFirst(String(p.first ?? ""));
                      setDecode(String(p.decode ?? ""));
                      setQueue(p.includeQueue);
                    }}
                  >
                    {names[k]}
                  </button>
                );
              })}
            </div>
          </div>
          <div className={base.box}>
            <label>
              {end} (ms)
              <input
                name="deadline"
                maxLength={7}
                inputMode="numeric"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
              />
            </label>
            <label>
              TTFT (ms)
              <input
                name="first"
                maxLength={7}
                inputMode="numeric"
                value={first}
                onChange={(e) => setFirst(e.target.value)}
              />
            </label>
            <label>
              TPOT (ms)
              <input
                name="decode"
                maxLength={7}
                inputMode="numeric"
                value={decode}
                onChange={(e) => setDecode(e.target.value)}
              />
            </label>
          </div>
          <div className={styles.controls}>
            <label>
              <input type="checkbox" checked={queue} onChange={(e) => setQueue(e.currentTarget.checked)} />
              {t(
                "整题与 TTFT 计入客户端排队",
                "Include client queue in end-to-end and TTFT",
                "整題與 TTFT 計入用戶端排隊",
                "전체와 TTFT에 클라이언트 대기 포함",
                "完了時間と TTFT にクライアント待機を含める",
              )}
            </label>
          </div>
          <p className="analysis-note">
            {t(
              "TTFT、TPOT 可留空。启用后缺测记入上界。单 token 无法核对 TPOT。每秒速率按整次时长折算。",
              "TTFT and TPOT are optional. Missing measurements count only toward the upper bound. TPOT needs multiple tokens. Rates use the full run duration.",
              "TTFT、TPOT 可留空。啟用後缺測記入上界。單 token 無法核對 TPOT。每秒速率按整次時長折算。",
              "TTFT와 TPOT는 선택입니다. 미측정은 상한에만 포함됩니다. TPOT는 토큰이 여러 개 필요하며 속도는 전체 시간 기준입니다.",
              "TTFT と TPOT は任意です。未計測は上限にのみ含みます。TPOT には複数トークンが必要です。速度は実行全体の時間が基準です。",
            )}
          </p>
          {!budget && (
            <p role="alert">
              {t(
                "请输入 1 到 3600000 的整数毫秒值。",
                "Enter whole milliseconds from 1 to 3600000.",
                "請輸入 1 到 3600000 的整數毫秒值。",
                "1~3600000 사이 정수 밀리초를 입력하세요.",
                "1～3600000 の整数ミリ秒を入力してください。",
              )}
            </p>
          )}
          {trials && queue && ((a.rows && !trials.a) || (b?.rows && !trials.b)) && (
            <p role="alert">
              {t(
                "仅定速且设置并发上限的记录能试算含排队时限。",
                "Queue replay requires a fixed arrival rate and a concurrency cap.",
                "僅定速且設定並行上限的紀錄能試算含排隊時限。",
                "고정 도착률과 동시성 상한이 필요합니다.",
                "待機込みの試算には定率投入と同時実行上限が必要です。",
              )}
            </p>
          )}
        </div>
      )}
      {trials?.a && <Limits trial={trials.a} slot="A" />}
      {trials?.b && <Limits trial={trials.b} slot="B" />}
      {comparison && <Comparison comparison={comparison} confirm={confirmed} change={setConfirmed} />}
      {budget && <Share a={a} b={b} budget={budget} confirmed={confirmed} />}
    </>
  );
}

export function VllmCapacity() {
  const t = useInterfaceText();
  const [runs, setRuns] = useState<ServeRun[]>([]);
  const [pair, setPair] = useState<ServeRun[]>([]);
  const [selected, setSelected] = useState([0, 0]);
  const [error, setError] = useState<ServeError["reason"] | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const [revision, setRevision] = useState(0);
  useEffect(
    () => () => {
      seq.current++;
    },
    [],
  );
  const failures = {
    status: t("失败状态码格式错误、重复，或与失败总数不符。","Invalid or duplicate status codes, or failure counts disagree.",
      "失敗狀態碼格式錯誤、重複或與失敗總數不符。","잘못되거나 중복된 상태 코드 또는 실패 건수 불일치.",
      "ステータスコードが不正、重複、または失敗件数と不一致です。"),
    format: t(
      "请选择 vLLM bench serve 生成任务的 JSON。",
      "Choose generation JSON from vLLM bench serve.",
      "請選擇 vLLM bench serve 生成任務的 JSON。",
      "vLLM bench serve 생성 작업 JSON을 선택하세요.",
      "vLLM bench serve の生成タスク JSON を選択してください。",
    ),
    size: t(
      "文件应非空且不超过 8 MiB。",
      "Use a nonempty file up to 8 MiB.",
      "檔案應非空且不超過 8 MiB。",
      "비어 있지 않은 8 MiB 이하 파일을 선택하세요.",
      "空でない 8 MiB 以下のファイルを選択してください。",
    ),
    counts: t(
      "请求或 token 总数不符。",
      "Check request and token counts.",
      "請求或 token 總數不符。",
      "요청 또는 토큰 수 불일치",
      "リクエスト数またはトークン数が不正です。",
    ),
    rate: t(
      "投递参数或吞吐与计时不符。",
      "Check traffic settings, duration and throughput.",
      "投遞參數或吞吐與計時不符。",
      "부하, 시간 또는 처리량 불일치",
      "負荷、時間、処理量を確認してください。",
    ),
    rows: t(
      "逐项记录与汇总不符，或超过五万条。",
      "Request details conflict with totals or exceed 50,000 rows.",
      "逐項紀錄與彙總不符，或超過五萬筆。",
      "세부 기록 불일치 또는 5만 건 초과",
      "個別記録が不整合または5万件を超えています。",
    ),
    latency: t(
      "延迟分位不一致。",
      "Inconsistent latency percentiles.",
      "延遲分位不一致。",
      "지연 백분위 불일치",
      "分位点が不整合です。",
    ),
    lines: t(
      "追加文件最多 12 次运行。",
      "Up to 12 runs per appended file.",
      "追加檔案最多 12 次執行。",
      "파일당 최대 12회 실행",
      "1ファイル最大12回です。",
    ),
  };
  const reset = () => {
    seq.current++;
    setBusy(false);
    setError(null);
  };
  async function read(file: File, side: number) {
    const current = ++seq.current;
    setBusy(true);
    setError(null);
    try {
      const data = await readServeFile(file);
      if (current !== seq.current) return;
      setRevision(current);
      if (side === 0) {
        setRuns(data);
        setPair([]);
        setSelected([0, 0]);
      } else {
        setPair(data);
        setSelected((old) => [old[0], 0]);
      }
    } catch (e) {
      if (current === seq.current) setError(e instanceof ServeError ? e.reason : "format");
    } finally {
      if (current === seq.current) setBusy(false);
    }
  }
  const picker = (side: number, data: ServeRun[]) => {
    const slot = side ? "B" : "A";
    return (
      <>
        <label className="analysis-action">
          {data.length
            ? t("更换", "Replace", "更換", "교체", "差し替え")
            : t("导入", "Import", "匯入", "가져오기", "取り込み")}{" "}
          {slot}
          <input
            className="sr-only"
            type="file"
            data-slot={slot}
            accept=".json,.jsonl,application/json"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void read(f, side);
            }}
          />
        </label>
        {data.length > 1 && (
          <label>
            {slot}
            <select
              aria-label={slot + " · JSONL"}
              value={selected[side]}
              onChange={(e) => {
                reset();
                const i = +e.target.value;
                setSelected((old) => (side ? [old[0], i] : [i, old[1]]));
              }}
            >
              {data.map((r, i) => (
                <option key={i} value={i}>
                  #{i + 1} · {r.completed}/{r.requested}
                </option>
              ))}
            </select>
          </label>
        )}
      </>
    );
  };
  const a = runs[selected[0]],
    b = pair[selected[1]] ?? null;
  return (
    <div className={styles.panel}>
      <p>
        {t(
          "只在浏览器读取。服务达标不代表答对，TTFT 也不能和 Studio 的首个可见字混算。",
          "Files stay in this browser. Meeting a latency budget says nothing about correctness. TTFT differs from Studio’s first visible text.",
          "只在瀏覽器讀取。服務達標不代表答對，TTFT 也不能與 Studio 的首個可見字混算。",
          "브라우저에서만 읽습니다. 시간 기준 충족은 정답을 보장하지 않습니다. TTFT와 첫 표시 시간은 다릅니다.",
          "ブラウザー内のみで読み込みます。時間基準の達成と正答は別です。TTFT と最初の表示時間を混同しないでください。",
        )}
      </p>
      <div className={styles.controls}>
        {picker(0, runs)}
        {a && picker(1, pair)}
        {b && (
          <button
            type="button"
            className="analysis-action"
            onClick={() => {
              reset();
              setPair([]);
              setRevision(seq.current);
            }}
          >
            {t("移除 B", "Remove B", "移除 B", "B 제거", "B を削除")}
          </button>
        )}
        {(a || busy) && (
          <button
            type="button"
            className="analysis-action"
            onClick={() => {
              reset();
              setRuns([]);
              setPair([]);
              setSelected([0, 0]);
            }}
          >
            {t("清空记录", "Clear runs", "清除紀錄", "기록 지우기", "記録を消去")}
          </button>
        )}
        <span className="analysis-note">JSON / JSONL · ≤ 8 MiB</span>
      </div>
      {busy && <p role="status">{t("正在核对…", "Checking…", "正在核對…", "확인 중…", "確認中…")}</p>}
      {error && (
        <p role="alert">
          {failures[error]}{" "}
          {a &&
            t(
              "已保留原结果。",
              "Previous results kept.",
              "已保留原結果。",
              "이전 결과를 유지했습니다.",
              "以前の結果を保持しています。",
            )}
        </p>
      )}
      {!a && (
        <p className="analysis-note">
          <code>vllm bench serve --save-result --save-detailed</code> ·{" "}
          {t(
            "在已有命令中加入保存选项。明细可能含回答和错误原文，请勿公开。",
            "Add these flags to your existing command. Detailed files may contain private responses and errors. Keep them local.",
            "在既有命令中加入儲存選項。明細可能含回答和錯誤原文，請勿公開。",
            "기존 명령에 저장 옵션을 추가하세요. 세부 파일에 응답이나 오류가 포함될 수 있으니 공개하지 마세요.",
            "既存コマンドに保存オプションを追加します。回答やエラーを含む詳細ファイルは公開しないでください。",
          )}
        </p>
      )}
      {a && (
        <div className={styles.panel} key={[revision, ...selected].join("-")}>
          <Source run={a} slot="A" />
          {b && <Source run={b} slot="B" />}
          <Replay a={a} b={b} />
        </div>
      )}
    </div>
  );
}
