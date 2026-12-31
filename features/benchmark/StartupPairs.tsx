"use client";
import { useRef, useState } from "react";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import type { Receipt } from "./device-receipt";
import {
  pairBudget,
  pairSummary,
  readStartupPairs,
  shareStartupPairs,
  startupPair,
  type PairIssue,
  type StartupPair,
} from "./startup-pairs";
import { startupPairLabels } from "./startup-pair-labels";
import { StartupCost } from "./StartupCost";
import css from "./DeviceInsight.module.css";
import styles from "./StartupPairs.module.css";

function usePairText() {
  const t = useInterfaceText();
  const { locale } = useLocale();
  const fmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  const ms = (n: number | null) => (n === null ? "—" : fmt.format(n) + " ms");
  return { t, ms, ...startupPairLabels(t) };
}

function PairReadings({ pair }: { pair: StartupPair }) {
  const { t, ms, cold, warm, delta, faster, slower, tied, missing, metric } = usePairText();
  const change = pair.metrics.first.delta;
  const rate = (r: Receipt) => r.stages[0].correctTimely + " / " + r.stages[0].planned;
  const keys = Object.keys(metric) as (keyof typeof metric)[];
  return (
    <div data-probe-readings="">
      <div className={css.flex}>
        <strong>{change === null ? missing : change === 0 ? tied : change < 0 ? faster : slower}</strong>
        <span>
          {t("两次间隔", "Gap between runs", "兩次間隔", "실행 간격", "測定間隔")} · {ms(pair.gapMs)}
        </span>
      </div>
      <dl>
        {keys.map((key) => {
          const data = pair.metrics[key];
          return (
            <div key={key} className={styles.grid} data-probe-metric={key}>
              <dt>{metric[key]}</dt>
              <dd>
                <span>{cold}</span>
                {ms(data.cold)}
              </dd>
              <dd>
                <span>{warm}</span>
                {ms(data.warm)}
              </dd>
              <dd>
                <span>{delta}</span>
                <strong>
                  {data.delta !== null && data.delta > 0 ? "+" : ""}
                  {ms(data.delta)}
                </strong>
              </dd>
            </div>
          );
        })}
        <div className={styles.grid} data-probe-metric="quality">
          <dt>
            {t(
              "首窗按时且正确",
              "Window 1 · on time and correct",
              "首窗按時且正確",
              "첫 구간 · 기한 내 정답",
              "最初の区間 · 期限内の正答",
            )}
          </dt>
          <dd>
            <span>{cold}</span>
            {rate(pair.cold)}
          </dd>
          <dd>
            <span>{warm}</span>
            {rate(pair.warm)}
          </dd>
        </div>
      </dl>
    </div>
  );
}

function More({ base }: { base: StartupPair }) {
  const { t, ms, faster, slower, tied, missing, issues } = usePairText();
  const pick = useRef<HTMLInputElement>(null),
    open = useRef<HTMLButtonElement>(null),
    rev = useRef(0);
  const [extra, setExtra] = useState<StartupPair[]>([]);
  const [issue, setIssue] = useState<PairIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const [count, setCount] = useState("1");
  const [saveError, setSaveError] = useState(false);
  const pairs = [base, ...extra];
  const summary = pairSummary(pairs);
  const stats = summary.firstVisibleWarmMinusColdMs;
  const plan = pairBudget(base.cold.recipe, count);
  const preview = JSON.stringify(shareStartupPairs(pairs, plan), null, 2);
  async function load(files: File[]) {
    const ticket = ++rev.current;
    setBusy(true);
    setIssue(null);
    setSaveError(false);
    const result = await readStartupPairs(base, files);
    if (rev.current !== ticket) return;
    setBusy(false);
    if ("issue" in result) setIssue(result.issue);
    else setExtra(result.pairs);
  }
  function clear() {
    rev.current++;
    setExtra([]);
    setBusy(false);
    setIssue(null);
    setSaveError(false);
    open.current?.focus();
  }
  function save() {
    try {
      const link = document.createElement("a");
      const url = URL.createObjectURL(new Blob([preview], { type: "application/json" }));
      try {
        link.href = url;
        link.download = "startup-pairs.json";
        link.click();
        setSaveError(false);
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 1500);
      }
    } catch {
      setSaveError(true);
    }
  }
  return (
    <div className={css.group}>
      <p>
        {t(
          "首窗不含探测。计时来源不同或记录不全时，差额留空。请核实为同一设备。结果不能证明缓存命中。",
          "Window 1 excludes the probe. Missing or incompatible timing leaves a blank difference. Confirm the same device. Cache hits cannot be inferred.",
          "首窗不含探測。計時來源不同或紀錄不全時，差額留空。請確認是同一裝置。結果無法證明快取命中。",
          "첫 구간은 탐색을 제외합니다. 측정 방식이 다르거나 누락되면 차이는 비워 둡니다. 같은 기기인지 확인하세요. 캐시 적중 여부는 알 수 없습니다.",
          "最初の区間に確認要求は含めません。計測元の違いや欠測がある場合は差を表示しません。同じ端末か確認してください。キャッシュヒットは判定できません。",
        )}
      </p>
      <div className={css.flex}>
        <input
          hidden
          type="file"
          multiple
          accept=".json,application/json"
          data-probe-file=""
          ref={pick}
          onChange={(e) => {
            const files = Array.from(e.currentTarget.files ?? []);
            e.currentTarget.value = "";
            if (files.length) void load(files);
          }}
        />
        <button
          type="button"
          ref={open}
          data-probe-open=""
          className="analysis-action"
          onClick={() => pick.current?.click()}
        >
          {extra.length
            ? t("替换追加组", "Replace extra pairs", "替換追加組", "추가 쌍 교체", "追加分を置換")
            : t(
                "添加 1–5 对摘要",
                "Add 1–5 pairs",
                "加入 1–5 對摘要",
                "요약 1~5쌍 추가",
                "概要を 1〜5 組追加",
              )}
        </button>
        {(extra.length > 0 || busy || issue) && (
          <button type="button" data-probe-clear="" className="analysis-action" onClick={clear}>
            {t("仅保留原组", "Keep original pair only", "只保留原組", "원래 쌍만 유지", "元の組だけ残す")}
          </button>
        )}
      </div>
      {issue && (
        <p role="alert" data-probe-error={issue}>
          {issues[issue]}{" "}
          {t(
            "原结果已保留。",
            "Previous results kept.",
            "原結果已保留。",
            "이전 결과를 유지했습니다.",
            "前の結果は保持しています。",
          )}
        </p>
      )}
      <div role="status" data-probe-pairs={pairs.length}>
        {busy ? (
          <p>
            {t("正在本机核对…", "Checking locally…", "正在本機核對…", "로컬 확인 중…", "ローカルで照合中…")}
          </p>
        ) : (
          <>
            <strong>
              {t(
                "可比首字 / 配对总数",
                "Comparable first text / all pairs",
                "可比首字 / 配對總數",
                "첫 출력 비교 가능 / 전체 쌍",
                "初回表示の比較可能数 / 全組数",
              )}{" "}
              · {summary.usable} / {summary.pairs}
            </strong>
            <dl className={css.box}>
              {(
                [
                  [faster, summary.faster],
                  [slower, summary.slower],
                  [tied, summary.tied],
                  [missing, summary.missing],
                ] as const
              ).map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            {stats ? (
              <p data-probe-stats="">
                {t(
                  "首字差值中位数及范围",
                  "Median and range of first-text differences",
                  "首字差值中位數與範圍",
                  "첫 출력 차이의 중앙값 및 범위",
                  "初回表示の差の中央値と範囲",
                )}{" "}
                · {ms(stats.median)} ({ms(stats.min)} – {ms(stats.max)})
              </p>
            ) : (
              <p>
                {t(
                  "至少两对可比首字才显示中位数。",
                  "Median requires two comparable pairs.",
                  "至少兩對可比首字才顯示中位數。",
                  "비교 가능한 두 쌍부터 중앙값을 표시합니다.",
                  "比較可能な 2 組から中央値を表示します。",
                )}
              </p>
            )}
          </>
        )}
      </div>
      {extra.map((pair, i) => (
        <details key={pair.cold.runId} className={css.row} data-probe-extra="">
          <summary>
            #{i + 2} · {ms(pair.metrics.first.delta)}
          </summary>
          <PairReadings pair={pair} />
        </details>
      ))}
      <div className={css.box}>
        <label>
          {t("再测几对", "Additional pairs to run", "再測幾對", "추가 측정 쌍", "再測定する組数")}
          <select data-probe-budget="" value={count} onChange={(e) => setCount(e.currentTarget.value)}>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      </div>
      {plan && (
        <p role="status" data-probe-plan="">
          {t("运行", "Runs", "執行", "실행", "実行")} × {plan.runs} ·{" "}
          {t(
            "含探测的计划请求",
            "Requests including probes",
            "含探測的計畫請求",
            "탐색 포함 요청",
            "確認要求を含む予定数",
          )}{" "}
          × {plan.requests} · {t("总预算", "Total budget", "總預算", "총 예산", "合計予算")} {plan.seconds}{" "}
          s
        </p>
      )}
      <details className={css.row} data-probe-export="">
        <summary>
          {t(
            "预览统计和复测预算",
            "Preview statistics and retest budget",
            "預覽統計與複測預算",
            "통계 및 재측정 예산 미리 보기",
            "統計と再測定予算を確認",
          )}
        </summary>
        <pre dir="ltr">{preview}</pre>
        <button type="button" className="analysis-action" disabled={busy} onClick={save}>
          {t("保存 JSON", "Save JSON", "儲存 JSON", "JSON 저장", "JSON を保存")}
        </button>
        {saveError && (
          <p role="alert">
            {t(
              "未能保存，请复制上方内容。",
              "Save failed. Copy the preview above.",
              "無法儲存，請複製上方內容。",
              "저장 실패. 위 내용을 복사하세요.",
              "保存できません。上の内容をコピーしてください。",
            )}
          </p>
        )}
      </details>
    </div>
  );
}

export function StartupPairs({ first, second }: { first: Receipt; second: Receipt }) {
  const { t, cold, warm, issues } = usePairText();
  const result = startupPair(first, second);
  return (
    <details className={styles.pair} data-probe-comparison="">
      <summary>
        {t(
          "冷启动与驻留复测",
          "Cold vs. resident runs",
          "冷啟動與駐留複測",
          "콜드 및 상주 재측정",
          "未ロードと常駐の再測定",
        )}
      </summary>
      <p>
        {t(
          "等模型自然释放后，用 Ollama 核对制品并保存配方。在模型仍驻留时用该配方复测。本页仅分析摘要。",
          "Wait for natural unload. Verify the artifact with Ollama and save the recipe. Repeat with that recipe while resident. This view only reads summaries.",
          "待模型自然釋放後，用 Ollama 核對摘要並儲存配方。模型仍駐留時用該配方複測。本頁只分析摘要。",
          "모델이 자동 해제된 후 Ollama에서 모델을 검증하고 구성을 저장하세요. 메모리에 남아 있을 때 같은 구성으로 재측정하세요. 여기서는 요약만 분석합니다.",
          "自然に解放されてから Ollama でモデルを照合し、レシピを保存します。常駐中に同じレシピで再測定してください。ここでは概要だけを分析します。",
        )}
      </p>
      {"issue" in result ? (
        <p data-probe-block={result.issue}>{issues[result.issue]}</p>
      ) : (
        <>
          <p data-probe-order="">
            {cold} · {result.pair.cold === first ? "A" : "B"} → {warm} ·{" "}
            {result.pair.warm === first ? "A" : "B"}
          </p>
          <PairReadings pair={result.pair} />
          <StartupCost base={result.pair} />
          <More base={result.pair} />
        </>
      )}
    </details>
  );
}
