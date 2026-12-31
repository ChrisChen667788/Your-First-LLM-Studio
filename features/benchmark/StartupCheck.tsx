"use client";
import { useState } from "react";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import type { Receipt } from "./device-receipt";
import { compareStartup, shareStartup, startupBudget, startupCheck } from "./startup-check";
import { startupLabels } from "./startup-labels";
import { DeviceCountExport } from "./DeviceCountExport";
import { StartupPairs } from "./StartupPairs";
import css from "./DeviceInsight.module.css";

function useStartup() {
  const t = useInterfaceText();
  const { locale } = useLocale();
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  return { t, ...startupLabels(t), ms: (v: number | null) => (v == null ? "—" : number.format(v) + " ms") };
}
function Facts({ items }: { items: [string, string][] }) {
  return (
    <dl className={css.box}>
      {items.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
function Reading({ r, id }: { r: Receipt; id: string }) {
  const { t, scope, state, advice, ms, resident } = useStartup();
  const v = startupCheck(r);
  return (
    <div data-startup-run={id} data-startup-state={v.state} data-action={v.action}>
      <div className={css.flex}>
        <strong>{id}</strong>
        <span className="analysis-badge" data-tone={v.state === "success" ? "good" : "warn"}>
          {state[v.state]}
        </span>
        <span>
          {scope.wait} · {ms(r.recipe.timeoutMs)}
        </span>
        <span>
          {scope.budget} · {r.recipe.maxSeconds} s
        </span>
      </div>
      <p>{advice[v.action]}</p>
      <Facts
        items={[
          [t("预热总时", "Warmup elapsed", "預熱總時間", "예열 총시간", "予熱所要時間"), ms(v.elapsed)],
          [
            t(
              "服务报告加载",
              "Server load time",
              "服務回報載入時間",
              "서버 보고 로딩 시간",
              "サーバー報告の読込時間",
            ),
            ms(v.load),
          ],
          [t("首个增量", "First delta", "首個增量", "첫 증분", "最初の差分"), ms(v.firstDelta)],
          [
            t("首个可见文字", "First visible text", "首個可見文字", "첫 표시 텍스트", "最初の表示文字"),
            ms(v.firstVisible),
          ],
          [scope.resident, resident[v.before]],
          [
            t("结束时剩余预算", "Unused at end", "結束時剩餘預算", "종료 시 남은 시간", "終了時の残り時間"),
            ms(v.unusedMs),
          ],
          [
            t(
              "正式派发 / 完整窗口",
              "Formal requests / full windows",
              "正式發送 / 完整視窗",
              "측정 요청 / 완료 구간",
              "計測要求 / 完了区間",
            ),
            v.formal + " / " + v.windows,
          ],
        ]}
      />
      {v.conflict && (
        <p data-load-conflict="">
          {t(
            "服务报告的加载时间超过预热总时。请核对计时来源，暂停比较。",
            "Reported loading exceeds warmup elapsed. Check the clocks before comparing.",
            "載入時間超過預熱總時。請核對計時來源，暫停比較。",
            "로딩 시간이 예열 시간보다 깁니다. 비교 전에 측정 기준을 확인하세요.",
            "読込時間が予熱時間を超えています。比較前に計測元を確認してください。",
          )}
        </p>
      )}
      {(v.invalidFirst || v.totalConflict) && (
        <p>
          {t(
            "记录的时间顺序冲突。请核对原始记录。",
            "Inconsistent timing. Check the original record.",
            "紀錄時間順序衝突，請核對原始檔。",
            "시간 순서가 맞지 않습니다. 원본을 확인하세요.",
            "時刻に矛盾があります。原本を確認してください。",
          )}
        </p>
      )}
      {v.streamUnknown && (
        <p>
          {t(
            "首字计时来源或顺序未确认，相关值留空。",
            "Unverified timing source or order. First-text values are withheld.",
            "首字計時來源或順序未確認，相關值留空。",
            "출처나 순서가 불명확해 첫 출력 시간을 표시하지 않습니다.",
            "計測元か順序が不明なため初回出力の値は空欄です。",
          )}
        </p>
      )}
      {v.pending && (
        <p data-startup-pending="">
          {t(
            "客户端已停止等待。服务端可能仍在运行，请勿连续重试。",
            "The client stopped waiting. The server may still be running. Avoid repeated retries.",
            "用戶端已停止等候。伺服器可能仍在執行，請勿連續重試。",
            "클라이언트 대기가 끝나도 서버는 실행 중일 수 있습니다. 반복 재시도를 피하세요.",
            "待機終了後もサーバーが処理中の可能性があります。連続して再試行しないでください。",
          )}
        </p>
      )}
      <div className={css.flex}>
        {!v.verified && (
          <span className="analysis-badge" data-tone="warn">
            {t("制品未核实", "Artifact unverified", "製品未核實", "모델 미검증", "モデル未確認")}
          </span>
        )}
        {v.pressureMissing && (
          <span className="analysis-badge" data-tone="warn">
            {t("压力数据缺失", "Pressure data missing", "壓力資料缺失", "메모리 부하 누락", "負荷データ不足")}
          </span>
        )}
        {v.pressureHigh && (
          <span className="analysis-badge" data-tone="warn">
            {t("出现过内存警告", "Memory warning observed", "曾出現記憶體警告", "메모리 경고 발생", "メモリ警告あり")}
          </span>
        )}
      </div>
    </div>
  );
}

function Compare({ first, second }: { first: Receipt; second: Receipt }) {
  const { t, scope, match, ms } = useStartup();
  const c = compareStartup(first, second);
  const keys = Object.keys(c.scope) as (keyof typeof c.scope)[];
  return (
    <div className={css.row} data-startup-comparable={String(c.comparable)}>
      <strong>
        {t("同驻留状态对照", "Same-state comparison", "同駐留狀態對照", "같은 상주 상태 비교", "同じ常駐状態の比較")}
      </strong>
      <Facts
        items={keys.map((key) => [
          scope[key],
          key === "separate"
            ? c.scope.separate === "same"
              ? t("是", "Yes", "是", "예", "はい")
              : t("否", "No", "否", "아니요", "いいえ")
            : match[c.scope[key]],
        ])}
      />
      {c.comparable ? (
        <div data-startup-delta="">
          <Facts
            items={[
              [t("预热总时", "Warmup time", "預熱總時間", "예열 시간", "予熱時間") + " · B − A", ms(c.elapsedDelta)],
              [t("加载耗时", "Loading time", "載入時間", "로딩 시간", "読込時間") + " · B − A", ms(c.loadDelta)],
            ]}
          />
          <p>
            {t(
              "差额仅描述这两次计时。环境记录相同也无法证明设备相同或缓存一致。",
              "These differences describe two observations. Matching metadata cannot prove the same device or cache state.",
              "差額僅描述兩次測量。環境資訊相同也無法證明裝置或快取相同。",
              "두 측정값의 차이입니다. 기록이 일치해도 동일 기기와 캐시를 보장하지 않습니다.",
              "2 回の計測値の差です。環境情報が一致しても同じ端末やキャッシュとは限りません。",
            )}
          </p>
        </div>
      ) : (
        <p>
          {t(
            "暂不计算差额。需两次独立完整运行、相同且已知的条件、正常压力和有效计时。",
            "Difference withheld. Use two distinct completed runs with verified matching conditions, normal pressure and consistent timing.",
            "暫不計算差額。需要兩次獨立完整執行、相同且已知的條件、正常壓力及有效計時。",
            "별도 완료된 두 실행의 조건이 일치하고 메모리 부하와 시간이 정상이어야 차이를 표시합니다.",
            "別々に完了した 2 回の実行で条件が一致し、負荷と計時が正常な場合に差を表示します。",
          )}
        </p>
      )}
    </div>
  );
}

export function StartupCheck({ report, second }: { report: Receipt; second?: Receipt }) {
  const { t, ms, room, scope } = useStartup();
  const initialWait = String(report.recipe.timeoutMs),
    initialTotal = String(report.recipe.maxSeconds);
  const [wait, setWait] = useState(initialWait),
    [total, setTotal] = useState(initialTotal);
  const [accepted, setAccepted] = useState(false);
  const draft = startupBudget(report, wait, total);
  return (
    <div className={css.group} data-startup-check="">
      <p>
        {t(
          "预热只用于检查启动，不计入正式请求。加载和首字时间可能重叠，不能相加。",
          "Warmup is excluded from measured requests. Loading and first-text times can overlap. Do not add them.",
          "預熱不列入正式請求。載入與首字時間可能重疊，不能相加。",
          "예열은 측정 요청에서 제외합니다. 로딩과 첫 출력 시간은 겹칠 수 있어 합산하지 마세요.",
          "予熱は計測要求から除外します。読込と初回出力の時間は重なるため合算できません。",
        )}
      </p>
      <Reading r={report} id="A" />
      {second ? (
        <>
          <Reading r={second} id="B" />
          <StartupPairs first={report} second={second} />
          <Compare first={report} second={second} />
        </>
      ) : (
        <p>
          {t(
            "用页首的「导入第二份对照」核对另一次启动。",
            "Choose Import second summary at the top to compare another startup.",
            "在頁首選「匯入第二份對照」核對另一次啟動。",
            "상단의 비교할 요약 가져오기로 다른 시작 기록과 비교하세요.",
            "上部で比較用の概要を読み込み、別の起動と照合できます。",
          )}
        </p>
      )}
      <div className={css.row}>
        <strong>
          {t(
            "试算下一次等待 · A",
            "Estimate next wait · A",
            "試算下次等候 · A",
            "다음 대기 시간 계산 · A",
            "次回の待機時間を試算 · A",
          )}
        </strong>
        <p>
          {t(
            "在本页试算，不修改配方或启动服务。",
            "Local estimate only. No settings change or service starts.",
            "僅在本頁試算，不變更設定或啟動服務。",
            "이 화면에서만 계산하며 설정 변경이나 실행은 없습니다.",
            "この画面で試算するだけです。設定変更や起動は行いません。",
          )}
        </p>
        <div className={css.box}>
          <label>
            {scope.wait} (1–300000 ms)
            <input
              inputMode="numeric"
              maxLength={8}
              autoComplete="off"
              value={wait}
              data-wait-limit=""
              aria-invalid={!startupBudget(report, wait, initialTotal)}
              onChange={(e) => {
                setWait(e.currentTarget.value);
                setAccepted(false);
              }}
            />
          </label>
          <label>
            {scope.budget} (1–1800 s)
            <input
              inputMode="numeric"
              maxLength={8}
              autoComplete="off"
              value={total}
              data-total-limit=""
              aria-invalid={!startupBudget(report, initialWait, total)}
              onChange={(e) => {
                setTotal(e.currentTarget.value);
                setAccepted(false);
              }}
            />
          </label>
        </div>
        <p>
          {t(
            "等待上限从派发起算。按时判定从计划到达起算，包含排队。原判定时限",
            "Timeout starts at dispatch. The deadline includes queueing from planned arrival. Original deadline",
            "等候上限自發送起算。準時判定自計畫到達起算，含排隊。原時限",
            "요청 제한은 전송부터, 판정 기한은 대기를 포함해 예정된 도착부터 계산합니다. 원래 기한",
            "タイムアウトは送信から、判定期限は待ち時間を含めた到着予定から計算します。元の期限",
          )}{" "}
          · {ms(report.recipe.deadlineMs)}
        </p>
        {draft ? (
          <div role="status" data-budget-room={draft.room}>
            <Facts
              items={[
                [
                  t(
                    "预热 + 正式请求",
                    "Warmup + measured requests",
                    "預熱 + 正式請求",
                    "예열 + 측정 요청",
                    "予熱 + 計測要求",
                  ),
                  "1 + " + draft.requests,
                ],
                [
                  t(
                    "预热后可用时间",
                    "After full warmup wait",
                    "預熱等候後剩餘",
                    "예열 대기 후 잔여",
                    "予熱待機後の残り",
                  ),
                  ms(draft.remaining),
                ],
                [
                  t(
                    "含预热的首窗额度",
                    "First window with warmup",
                    "含預熱的首窗額度",
                    "예열 포함 첫 구간",
                    "予熱込みの最初の区間",
                  ),
                  ms(draft.first),
                ],
                [
                  t("全程串行额度", "All requests in series", "全程循序額度", "전체 순차 대기", "全件の順次待機"),
                  ms(draft.serial),
                ],
              ]}
            />
            <strong>{room[draft.room]}</strong>
            {draft.shortDeadline && (
              <p data-early-timeout="">
                {t(
                  "等待上限短于判定时限，可能提前取消。",
                  "Timeout is shorter than the deadline. Requests could end early.",
                  "等候上限短於判定時限，可能提早取消。",
                  "대기 제한이 판정 기한보다 짧아 일찍 종료될 수 있습니다.",
                  "待機上限が判定期限より短く、早期終了の可能性があります。",
                )}
              </p>
            )}
            <p>
              {t(
                "假定每次串行等待到上限，不含额外排队、固定到达间隔或服务检查。实际并发和提前停止会改变耗时。",
                "Assumes serial waits at the limit. Excludes queueing, arrival spacing and checks. Concurrency and early stops change elapsed time.",
                "假設每次循序等候到上限，不含排隊、到達間隔與服務檢查。並行與提早停止會改變耗時。",
                "각 요청이 제한까지 순차 대기한다고 가정합니다. 대기열, 유입 간격, 점검은 제외하며 동시 실행과 조기 중단 시 달라집니다.",
                "各要求を上限まで順に待つ想定です。待ち行列、到着間隔、確認処理は除き、並行処理や中断で所要時間は変わります。",
              )}
            </p>
          </div>
        ) : (
          <p role="alert">
            {t(
              "请填写范围内的正整数。",
              "Enter whole numbers within the ranges shown.",
              "請輸入範圍內的正整數。",
              "범위 내 양의 정수를 입력하세요.",
              "範囲内の正の整数を入力してください。",
            )}
          </p>
        )}
        <div className={css.flex}>
          <button
            className="analysis-action"
            type="button"
            data-accept-budget=""
            disabled={!draft || accepted || draft.room === "warmup"}
            onClick={() => setAccepted(true)}
          >
            {t(
              "将试算纳入摘要",
              "Include estimate in summary",
              "將試算納入摘要",
              "계산 결과를 요약에 포함",
              "試算を概要に含める",
            )}
          </button>
          <button
            className="analysis-action"
            type="button"
            data-reset-budget=""
            onClick={() => {
              setWait(initialWait);
              setTotal(initialTotal);
              setAccepted(false);
            }}
          >
            {t("恢复原值", "Reset values", "還原原值", "원래 값", "元の値に戻す")}
          </button>
          {accepted && (
            <span role="status">
              {t(
                "已包含试算状态与请求数",
                "Estimate status and counts included",
                "已含試算狀態與請求數",
                "계산 상태와 건수 포함됨",
                "試算の状態と件数を含めます",
              )}
            </span>
          )}
        </div>
      </div>
      <DeviceCountExport
        file="startup-status.json"
        preview={JSON.stringify(shareStartup(report, second, accepted ? draft : null), null, 2)}
      />
    </div>
  );
}
