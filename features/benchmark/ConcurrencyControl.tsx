"use client";
import { useMemo, useState } from "react";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { comparisonLanes, concurrencyControl, shareConcurrency } from "./concurrency-control";
import type { Receipt } from "./device-receipt";
import type { DeviceRow } from "./device-breakdown";
import { DeviceCountExport } from "./DeviceCountExport";
import css from "./DeviceInsight.module.css";

type Props = { report: Receipt; logs?: DeviceRow[][] };
export function ConcurrencyControl(props: Props) {
  const [open, setOpen] = useState(false);
  const t = useInterfaceText();
  return (
    <details
      className={`analysis-pane ${css.pane}`}
      data-concurrency-control=""
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        {t(
          "并发影响 · 同题同长度对照",
          "Concurrency by task and input length",
          "並行影響 · 同題同長度對照",
          "같은 문제와 입력 길이로 동시성 비교",
          "同じ問題と入力長で同時実行を比較",
        )}
      </summary>
      {open && <Review {...props} />}
    </details>
  );
}
function Review({ report, logs }: Props) {
  const t = useInterfaceText();
  const { locale } = useLocale();
  const fmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  const lanes = comparisonLanes(report);
  const [index, setIndex] = useState(lanes[0]?.index ?? -1);
  const [strict, setStrict] = useState(false);
  const c = useMemo(() => concurrencyControl(report, logs, index, strict), [report, logs, index, strict]);
  const reason = {
    serial: t(
      "需要单并发和更高并发的同序窗口。请同时测试 1 和 2 档。",
      "Include single and higher concurrency at the same window number. Try levels 1 and 2.",
      "需要單一和較高並行的同序視窗。請同時測試 1 和 2 檔。",
      "같은 순서의 구간이 필요합니다. 동시 요청 1개와 2개를 함께 테스트하세요.",
      "同じ番号の単独・並行区間が必要です。並行数 1 と 2 を一緒に試してください。",
    ),
    scheduled: t(
      "固定到达率会改变排队方式。请选择普通并发窗口。",
      "Fixed arrivals change queueing. Choose a closed-loop window.",
      "固定到達率會改變佇列方式。請選一般並行視窗。",
      "고정 유입률은 대기 방식이 다릅니다. 일반 동시성 구간을 선택하세요.",
      "固定到着率では待機条件が変わります。通常の並行区間を選んでください。",
    ),
    missing: t(
      "请在上方导入本次逐题明细。汇总值不能替代逐题对照。",
      "Import this run’s per-task details above to compare individual requests.",
      "請在上方匯入本次逐題明細。彙總值無法取代逐題對照。",
      "위에서 이번 실행의 문제별 내역을 가져오세요. 요약만으로 비교할 수 없습니다.",
      "この実行の設問別の記録を上で読み込んでください。集計値だけでは比較できません。",
    ),
    incomplete: t(
      "需要两侧均完整交付。请补跑中断的测试。",
      "Both windows must complete every request. Repeat the interrupted test.",
      "兩側均須完整交付。請重跑中斷的測試。",
      "두 구간 모두 모든 요청을 완료해야 합니다. 중단된 테스트를 다시 실행하세요.",
      "両区間ですべての要求を完了する必要があります。中断したテストを再実行してください。",
    ),
    clock: t(
      "明细时间重叠与窗口峰值不符，或时间精度不足。请核对原始记录。",
      "Request intervals disagree with the window peak or lack precision. Check the originals.",
      "明細時間重疊與視窗峰值不符，或精度不足。請核對原始紀錄。",
      "시간 구간과 최댓값이 다르거나 정밀도가 낮습니다. 원본을 확인하세요.",
      "重複区間とピークが一致しないか、時刻の精度が不足しています。原本を確認してください。",
    ),
    underfilled: t(
      "本窗实际没有并行请求。请增加请求数再试。",
      "No requests overlapped. Try more requests.",
      "此視窗沒有並行請求。請增加請求數再試。",
      "동시에 진행된 요청이 없습니다. 요청 수를 늘려 보세요.",
      "同時に処理した要求がありません。要求数を増やしてください。",
    ),
    identity: t(
      "模型制品有变化，请固定版本后重测。",
      "The artifact changed. Pin the model version and repeat.",
      "模型製品有變化，請固定版本後重測。",
      "모델이 변경되었습니다. 버전을 고정해 다시 테스트하세요.",
      "モデルに変更があります。バージョンを固定して再測定してください。",
    ),
    unmatched: t(
      "没有符合条件的配对。请检查长度和缓存计数。",
      "No eligible pairs. Check input lengths and cache counts.",
      "沒有符合條件的配對。請檢查長度與快取計數。",
      "일치하는 쌍이 없습니다. 입력 길이와 캐시 수를 확인하세요.",
      "条件を満たす組がありません。入力長とキャッシュ数を確認してください。",
    ),
  };
  const planned = t("计划并发", "Planned concurrency", "計畫並行數", "계획 동시 요청", "予定並行数");
  const peak = t("在途峰值", "Peak in flight", "在途峰值", "동시 진행 최댓값", "処理中のピーク");
  const tokens = t(
    "重叠输入量峰值",
    "Peak active input",
    "重疊輸入量峰值",
    "진행 중 입력량 최댓값",
    "同時入力の最大量",
  );
  const pass = t("按时答对", "Correct on time", "準時答對", "시간 내 정답", "時間内の正答");
  const title = t("单并发 → 所选窗口", "Serial → selected", "單一 → 所選視窗", "단일 → 선택 구간", "単独 → 選択区間");
  const windowText = t("窗口", "Window", "視窗", "구간", "区間");
  const counts = c.excluded;
  const info = [
    [planned, (c.baseline?.level ?? "—") + " → " + (c.target?.level ?? "—")],
    [peak, (c.baseline?.maxInFlight ?? "—") + " → " + (c.target?.maxInFlight ?? "—")],
    [tokens + " (tokens)", (c.serial?.peakTokens ?? "—") + " → " + (c.load?.peakTokens ?? "—")],
  ];
  return (
    <div className={css.group}>
      {lanes.length > 0 && (
        <div className={css.box}>
          <label>
            {title}
            <select data-control-stage="" value={index} onChange={(e) => setIndex(Number(e.currentTarget.value))}>
              {lanes.map(({ stage, index }) => (
                <option key={index} value={index}>
                  {stage.rate ? stage.rate + " req/s" : planned + " " + stage.level} · {windowText} {stage.window}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {c.target && (
        <dl className={css.box}>
          {info.map(([key, v]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      <p>
        {t(
          "按客户端派发到结束的重叠时段统计。输入量为同时在途的输入令牌总数，无法据此估算显存或服务端并发。预热不计。",
          "Client overlap runs from dispatch to completion. Active input sums reported prompt tokens in flight. It cannot measure GPU memory or server concurrency. Warmup excluded.",
          "依用戶端派發至完成的重疊時段統計。輸入量為同時在途的輸入權杖總數，無法據此估算顯示記憶體或伺服器並行數。預熱不計。",
          "클라이언트 전송부터 완료까지 겹친 요청의 입력 토큰 합계입니다. GPU 메모리나 서버 동시성을 나타내지 않습니다. 예열은 제외합니다.",
          "クライアントの送信から完了まで重なる要求の入力トークン合計です。GPU メモリやサーバーの並行数は分かりません。予熱は除きます。",
        )}
      </p>
      {(!c.reason || c.reason === "unmatched") && (
        <>
          <label>
            <input
              type="checkbox"
              data-verify-cache=""
              checked={strict}
              onChange={(e) => setStrict(e.currentTarget.checked)}
            />
            {t(
              "只看两侧缓存令牌数已知且相同的请求",
              "Require equal, reported cache counts",
              "只看雙方快取權杖數已知且相同的請求",
              "양쪽에 보고된 캐시 토큰 수가 같은 요청만",
              "双方のキャッシュ数が既知かつ同じ場合のみ",
            )}
          </label>
          <p>
            {t("排除项依次统计", "Excluded in order", "排除項依序統計", "순서대로 제외", "順に除外")} ·{" "}
            {t("无重叠", "No overlap", "無重疊", "겹침 없음", "重複なし")} {counts.noOverlap} ·{" "}
            {t("输入量未知", "Length unknown", "輸入量未知", "길이 미상", "入力長不明")} {counts.unknownLength} ·{" "}
            {t("长度不同", "Length differs", "長度不同", "길이 다름", "長さ不一致")} {counts.unequalLength}
            {strict && (
              <>
                {" "}
                · {t("缓存未知", "Cache unknown", "快取未知", "캐시 미상", "キャッシュ不明")} {counts.unknownCache} ·{" "}
                {t("缓存不同", "Cache differs", "快取不同", "캐시 다름", "キャッシュ差")} {counts.differentCache}
              </>
            )}
          </p>
        </>
      )}
      <div role="status" data-control-state={c.reason ?? "paired"} data-control-count={c.rows.length}>
        {c.reason ? (
          reason[c.reason]
        ) : (
          <>
            <strong>
              {t("同题同长度", "Same task and length", "同題同長度", "같은 문제와 길이", "同じ設問・入力長")} ·{" "}
              {c.rows.length} / {c.target.planned}
            </strong>
            <dl className={css.box}>
              <div>
                <dt>{pass}</dt>
                <dd>
                  {c.serialPass} → {c.loadedPass}
                </dd>
              </div>
              <div>
                <dt>
                  {t("新达标 / 新失分", "Gained / lost", "新達標 / 新失分", "새 성공 / 새 실패", "新たな成功 / 失敗")}
                </dt>
                <dd>
                  {c.gained} / {c.lost}
                </dd>
              </div>
              <div>
                <dt>
                  {t(
                    "逐对总耗时差中位数",
                    "Median paired time change",
                    "逐對耗時差中位數",
                    "쌍별 총시간 차 중앙값",
                    "各組の所要時間差の中央値",
                  )}
                </dt>
                <dd data-control-delta="">{fmt.format(c.median!)} ms</dd>
              </div>
            </dl>
            <p>
              {t(
                "缓存未知 / 不同",
                "Cache unknown / different",
                "快取未知 / 不同",
                "캐시 미상 / 다름",
                "キャッシュ不明 / 相違",
              )}{" "}
              · {c.unknown} / {c.different}
            </p>
          </>
        )}
      </div>
      {c.afterResident ? (
        <p>
          {t(
            "仅预热后确认制品驻留，不能确认各窗口内一直驻留。",
            "Digest matched after warmup only. Residency during each window is unknown.",
            "僅預熱後確認製品駐留，無法確認各視窗全程駐留。",
            "예열 직후만 확인했습니다. 구간 내 상주 여부는 알 수 없습니다.",
            "予熱直後のみ常駐を確認。各区間での継続は不明です。",
          )}
        </p>
      ) : (
        <p>
          {t(
            "未能按制品确认预热后驻留。",
            "Post-warmup residency was not verified by digest.",
            "未能依製品確認預熱後駐留。",
            "예열 후 다이제스트로 상주를 확인하지 못했습니다.",
            "予熱後の常駐をダイジェストで確認できません。",
          )}
        </p>
      )}
      {!c.reason && (
        <p>
          {t(
            "差值为所选窗减去单并发。缓存数相同也不能证明命中了相同内容。顺序和后台负载仍可能影响结果。",
            "Differences subtract the serial run. Equal counts do not imply identical cache contents. Run order and background load may still matter.",
            "差值為所選視窗減去單一並行。快取數相同也無法證明內容一致。順序與背景負載仍可能影響結果。",
            "선택 구간에서 단일 구간 값을 뺀 차이입니다. 캐시 수가 같아도 내용은 다를 수 있고 순서와 부하도 영향을 줍니다.",
            "差は選択区間から単独区間を引いた値です。同じキャッシュ数でも内容は不明です。順序や他の負荷も影響します。",
          )}
        </p>
      )}
      {logs && (
        <DeviceCountExport
          key={index + "-" + strict}
          file="concurrency-counts.json"
          preview={JSON.stringify(shareConcurrency(c), null, 2)}
        />
      )}
    </div>
  );
}
