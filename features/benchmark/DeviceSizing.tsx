"use client";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { sizeLoad, standardLoad, type LoadOptions } from "./device-sizing";
import styles from "./DeviceInsight.module.css";

export function DeviceSizing({
  load,
  change,
  plan,
  scheduled,
  single,
  valid,
}: {
  load: LoadOptions;
  change: (value: LoadOptions) => void;
  plan: ReturnType<typeof sizeLoad>;
  scheduled: boolean;
  single: boolean;
  valid: boolean;
}) {
  const ui = useInterfaceText();
  const field = (k: "requests" | "windows" | "queue" | "rate", title: string, options: number[]) => (
    <label>
      {title}
      <select value={load[k]} onChange={(e) => change({ ...load, [k]: Number(e.currentTarget.value) })}>
        {options.map((v) => (
          <option key={v} value={v}>
            {v}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <details className={"analysis-pane " + styles.pane} data-load="sizing">
      <summary>
        {ui(
          "配置负载与估算预算",
          "Size the test and estimate cost",
          "設定負載與估算預算",
          "부하 설정 및 예산 추정",
          "負荷設定と予算の見積もり",
        )}
      </summary>
      <div className={styles.box}>
        {field(
          "requests",
          ui("每窗请求", "Requests per window", "每窗請求", "구간당 요청", "区間ごとのリクエスト"),
          [4, 8, 12, 16, 20, 24, 32, 48, 60, 80, 100, 120],
        )}
        {field("windows", ui("每档窗口", "Windows per level", "每檔視窗", "단계별 구간", "段階ごとの区間"), [3, 4, 5])}
        {scheduled && (
          <>
            {field(
              "rate",
              ui("投递速率（次/秒）", "Arrivals per second", "投遞速率（次/秒）", "초당 도착 수", "毎秒の投入数"),
              [0.1, 0.25, 0.5, 1, 2, 4, 5, 8, 10, 12, 16, 20],
            )}
            {field("queue", ui("排队上限", "Queue slots", "排隊上限", "대기열 길이", "待機枠"), [0, 1, 2, 4, 8, 16, 32])}
          </>
        )}
      </div>
      <div className={styles.group}>
        {!single && (
          <label>
            <input type="checkbox" checked={load.ceiling} onChange={(e) => change({ ...load, ceiling: e.target.checked })} />
            {ui("限至 2 个在途请求", "Stop at two in flight", "限至 2 個在途請求", "동시 요청 2개로 제한", "同時実行を2件に制限")}
          </label>
        )}
        <label>
          <input type="checkbox" checked={load.control} onChange={(e) => change({ ...load, control: e.target.checked })} />
          {ui(
            "每笔金额测四种干扰条件，替代长短交替",
            "Use four distractor conditions per amount instead of alternating lengths",
            "每筆金額測四種干擾條件，取代長短交替",
            "길이 교대 대신 금액당 방해 조건 4개 적용",
            "長短交互の代わりに各金額で4種類の妨害条件を比較",
          )}
        </label>
        <label>
          <input type="checkbox" checked={load.timingOnly} onChange={(e) => change({ ...load, timingOnly: e.target.checked })} />
          {ui(
            "仅保存逐题计时，不保存原答",
            "Save timings without answer text",
            "僅儲存逐題計時，不儲存原答",
            "응답 내용 없이 시간만 저장",
            "回答文を含めずに計測値を保存",
          )}{" "}
          · timing.json
        </label>
      </div>
      {valid && (
        <dl className={styles.box} aria-live="polite">
          <div>
            <dt>{ui("固定档 / 定时档", "Fixed / scheduled", "固定檔 / 定時檔", "고정 / 예약", "固定 / 定時")}</dt>
            <dd>
              {plan.fixed} / {plan.timed}
            </dd>
          </div>
          <div>
            <dt>
              {ui(
                "每窗最低按时答对数",
                "Min. on time and correct",
                "每窗最低準時答對數",
                "구간별 기한 내 최소 정답",
                "各区間の期限内正解数の下限",
              )}
            </dt>
            <dd>
              {plan.required} / {load.requests}
            </dd>
          </div>
          <div>
            <dt>
              {ui(
                "全部按时答对时每窗时长上限",
                "Window limit if all pass",
                "全部準時答對時每窗時長上限",
                "전부 통과 시 구간 상한",
                "全問合格時の区間上限",
              )}
            </dt>
            <dd>{plan.maxWindowMs} ms</dd>
          </div>
          <div>
            <dt>
              {ui(
                "全部成功时可测分位",
                "Percentile if all succeed",
                "全部成功時可測分位",
                "모두 성공 시 백분위",
                "全件成功時の分位点",
              )}
            </dt>
            <dd>P{plan.percentile}</dd>
          </div>
          {scheduled && (
            <div>
              <dt>
                {ui("仅定时投递所需时长", "Schedule alone", "僅定時投遞所需時長", "예약 도착 시간만", "定時投入のみの所要時間")}
              </dt>
              <dd>{plan.schedule.toFixed(2)} s</dd>
            </div>
          )}
        </dl>
      )}
      <button type="button" className="analysis-action" onClick={() => change(standardLoad)}>
        {ui("恢复默认负载参数", "Reset load parameters", "還原預設負載參數", "부하 매개변수 초기화", "負荷パラメータを初期化")}
      </button>
    </details>
  );
}
