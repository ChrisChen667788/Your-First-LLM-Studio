"use client";

import { useMemo, useState } from "react";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { advice, reportIndex } from "./report-labels";
import {
  scenarioPolicy,
  type UpgradePolicy,
  type UpgradeScenarioReport,
  type prepareUpgradeReview,
  type UpgradeVote,
} from "./upgrade-report";
import {
  appendVariant,
  axes,
  exportVariants,
  originalValue,
  previewVariant,
  sampledBoundary,
  trialCriteria,
  type Axis,
  type Variant,
} from "./decision-preview";
import { explanation } from "./decision-copy";
import { StudioIcon } from "@/components/layout/StudioIcon";

type Props = {
  scene: UpgradeScenarioReport;
  policy: UpgradePolicy;
  votes: UpgradeVote[];
  prepared: ReturnType<typeof prepareUpgradeReview>;
  inspect: (pairId: string) => void;
};
const defaults: Record<Axis, string> = {
  maxLatencyMs: "2000",
  maxMemoryGiB: "8",
  minSources: "5",
  minGain: "10",
  minimumQuality: "80",
  qualityWeight: "100",
  maxQualityLoss: "5",
  latencyStepMs: "1000",
};

export function DecisionPreview(props: Props) {
  const ui = useInterfaceText();
  // Results belong to the exact in-memory evaluation and scoring policy.
  // A different snapshot must never inherit a prior what-if result.
  const [anchor, setAnchor] = useState(props.scene);
  const [revision, reset] = useState(0);
  if (anchor !== props.scene) {
    setAnchor(props.scene);
    reset(revision + 1);
  }
  return (
    <details className="analysis-pane" data-trial-panel="" key={revision}>
      <summary>
        {ui(
          "换一个条件，选择会变吗？",
          "Would one change affect the choice?",
          "改一個條件，選擇會變嗎？",
          "조건을 하나 바꾸면 선택이 달라질까요?",
          "条件を一つ変えると選択は変わる？",
        )}
      </summary>
      <Experiments {...props} />
    </details>
  );
}

function Experiments({ scene, policy, votes, prepared, inspect }: Props) {
  const ui = useInterfaceText();
  const { locale } = useLocale();
  const col = reportIndex(locale);
  const labels = {
    maxLatencyMs: ui("整题时限 (ms)", "Time limit (ms)", "整題時限 (ms)", "시간 제한 (ms)", "制限時間 (ms)"),
    maxMemoryGiB: ui("MLX 峰值 (GiB)", "MLX peak (GiB)", "MLX 峰值 (GiB)", "MLX 최대 (GiB)", "MLX ピーク (GiB)"),
    minSources: ui("最少独立来源", "Minimum sources", "最少獨立來源", "최소 독립 출처", "最小独立出典数"),
    minGain: ui("最小收益 (%)", "Minimum gain (%)", "最小收益 (%)", "최소 개선 (%)", "最低改善率 (%)"),
    minimumQuality: ui(
      "最低通过率 (%)",
      "Minimum pass rate (%)",
      "最低通過率 (%)",
      "최저 통과율 (%)",
      "最低合格率 (%)",
    ),
    maxQualityLoss: ui(
      "允许下降 (百分点)",
      "Allowed drop (pp)",
      "容許下降 (百分點)",
      "허용 하락 (pp)",
      "許容低下幅 (ポイント)",
    ),
    qualityWeight: ui("质量权重 (%)", "Quality weight (%)", "品質權重 (%)", "품질 가중치 (%)", "品質の重み (%)"),
    latencyStepMs: ui("目标节省 (ms)", "Target saving (ms)", "目標節省 (ms)", "목표 단축 (ms)", "短縮目標 (ms)"),
  };
  const [axis, change] = useState<Axis>("maxLatencyMs");
  const [text, edit] = useState(defaults.maxLatencyMs);
  const [rows, setRows] = useState<Variant[]>([]);
  const [flips, filter] = useState(false);
  const [failed, fail] = useState(false);
  const [downloadError, setDownloadError] = useState(false);
  const criteria = scenarioPolicy(policy, scene.scenario);
  const oldValue = (key: Axis) =>
    originalValue(criteria, key) ?? ui("无限制", "No limit", "無限制", "제한 없음", "上限なし");
  const next = trialCriteria(criteria, axis, text);
  const byPair = useMemo(() => new Map(scene.rows.map((row, i) => [row.pairId, i])), [scene.rows]);
  const shown = rows.filter((row) => !flips || row.verdict !== scene.verdict);
  const nearest = sampledBoundary(rows, axis, criteria, scene.verdict);
  function run() {
    if (!next) return;
    try {
      const result = prepared.preview(scene.scenario, next.settings, votes);
      setRows(appendVariant(rows, previewVariant(scene, result, axis, next.value)));
      filter(false);
      fail(false);
    } catch {
      fail(true);
    }
  }
  function download() {
    setDownloadError(false);
    try {
      const data = exportVariants(rows, policy, scene);
      const link = document.createElement("a");
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      try {
        link.href = url;
        link.download = "decision-preview.json";
        link.click();
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      }
    } catch {
      setDownloadError(true);
    }
  }
  return (
    <div className="mt-3 space-y-3">
      <p className="analysis-note">
        {ui(
          "每次从上方判定出发，沿用原答和盲评。仅在此页保留最近六次试算，不调用模型，不改原报告。",
          "Each trial starts from the verdict above. Only the last six trials stay on this page. No new calls or changes to the report.",
          "每次從上方判定出發，沿用原答與盲評。本頁僅保留六次試算，不呼叫模型，不更動原報告。",
          "위 판정에서 매번 시작합니다. 최근 6건만 이 페이지에 남고, 호출이나 원본 변경은 없습니다.",
          "上の判定から毎回試算します。直近 6 件のみこのページで保持し、モデル呼び出しや元の変更はありません。",
        )}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid min-w-0 gap-1">
          {ui("仅调整", "Vary only", "只調整", "변경할 조건", "変更する条件")}
          <select
            className="analysis-action"
            value={axis}
            onChange={(e) => {
              const key = e.target.value as Axis;
              change(key);
              edit(defaults[key]);
              fail(false);
            }}
          >
            {axes
              .filter((a) => criteria.decisionScope !== "confirmation" || a !== "qualityWeight")
              .map((a) => (
                <option key={a} value={a}>
                  {labels[a]}
                </option>
              ))}
          </select>
        </label>
        <label className="grid min-w-0 gap-1">
          {ui("试算值", "Trial value", "試算值", "시험 값", "試算値")}
          <input
            type="text"
            maxLength={13}
            inputMode="decimal"
            className="analysis-action w-32"
            value={text}
            aria-invalid={!next}
            onChange={(e) => {
              edit(e.target.value);
              fail(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                run();
              }
            }}
          />
        </label>
        <button type="button" className="analysis-action" disabled={!next} onClick={run}>
          <StudioIcon name="tune" size={15} />
          {ui("试算", "Simulate", "試算", "시뮬레이션", "試算")}
        </button>
      </div>
      <p>
        {ui("当前值", "Current", "目前值", "현재 값", "現在値")}　{oldValue(axis)}
        {next && axis === "qualityWeight" && (
          <>
            {" "}
            · {ui("试算速度权重", "Trial speed weight", "試算速度權重", "속도 가중치", "試算の速度比率")}{" "}
            {Number((100 - next.value).toFixed(4))}%
          </>
        )}
      </p>
      {(!next || failed) && (
        <p role="alert">
          {ui(
            "请核对数值和单位。",
            "Check the value and unit.",
            "請核對數值和單位。",
            "값과 단위를 확인하세요.",
            "数値と単位を確認してください。",
          )}{" "}
          {axis === "maxMemoryGiB"
            ? "0.001–1048576"
            : axis === "minSources"
              ? "1–10000"
              : axis === "maxLatencyMs"
                ? "1–86400000"
                : axis === "latencyStepMs"
                  ? "1–3600000"
                  : "0–100"}
        </p>
      )}
      <p role="status">
        {!!rows.length && (
          <>
            {ui("最近一次", "Last trial", "上次試算", "최근 결과", "直近の試算")} · {labels[rows[0].axis]}{" "}
            {rows[0].value} · {advice[rows[0].verdict][col]}
          </>
        )}
      </p>
      {rows.length > 0 && (
        <>
          {nearest && (
            <p>
              {ui(
                "已试值中，改变选择且最接近当前值的是",
                "Nearest tested value that changed the decision",
                "試過且改變選擇的最近值",
                "선택이 달라진 가장 가까운 시험값",
                "選択が変わった最も近い試算値",
              )}
              　{labels[axis]} {nearest.value}
            </p>
          )}
          <div className="analysis-head">
            <label>
              <input type="checkbox" checked={flips} onChange={(e) => filter(e.target.checked)} />{" "}
              {ui("只看结论变化", "Verdict changes only", "只看結論變化", "판정 변경만", "判定変更のみ")}
            </label>
            <button
              className="analysis-action"
              type="button"
              onClick={() => {
                setRows([]);
                filter(false);
                fail(false);
                setDownloadError(false);
              }}
            >
              {ui("清空试算", "Clear trials", "清空試算", "시험 지우기", "試算を消去")}
            </button>
          </div>
          {!shown.length && (
            <p>
              {ui(
                "已试条件下结论未变。",
                "None of these trials changed the verdict.",
                "已試條件下結論未變。",
                "판정 변경 없음.",
                "試算した範囲で変更はありません。",
              )}
            </p>
          )}
          {shown.map((r) => (
            <details key={r.axis + ":" + r.value} className="border-t border-[var(--line)] pt-2">
              <summary>
                {labels[r.axis]}　{oldValue(r.axis)} → {r.value} · {advice[r.verdict][col]}
              </summary>
              <p>{explanation(r.reason, locale === "en", locale)}</p>
              <p className="analysis-note">
                {ui(
                  "候选触及硬限制",
                  "Candidate hard failures",
                  "候選觸及硬限制",
                  "후보 제한 위반",
                  "候補の制限違反",
                )}{" "}
                {r.hard} · {ui("待核项", "Evidence gaps", "待核項", "증거 부족", "要確認")} +{r.addedGaps} / −
                {r.resolvedGaps}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {ui(
                  "判分或限制变化",
                  "Scoring or constraint changes",
                  "判分或限制變化",
                  "채점 또는 제한 변경",
                  "採点や制約の変化",
                )}{" "}
                {r.changed.length}/{r.pairCount}
                {!!(r.changed.length || r.deciding.length) && (
                  <select
                    aria-label={ui("定位原答", "Inspect original", "查看原答", "원본 확인", "元の回答を確認")}
                    className="analysis-action"
                    value=""
                    onChange={(e) => {
                      if (e.target.value) inspect(e.target.value);
                    }}
                  >
                    <option value="">
                      {ui("定位原答", "Inspect original", "查看原答", "원본 확인", "元の回答を確認")}
                    </option>
                    {Array.from(new Set([...r.deciding, ...r.changed])).map((id) => {
                      const at = byPair.get(id) ?? -1;
                      return at < 0 ? null : (
                        <option value={id} key={id}>
                          #{at + 1} · {scene.rows[at].caseId} · {scene.rows[at].round}
                        </option>
                      );
                    })}
                  </select>
                )}
              </div>
            </details>
          ))}
          <button type="button" className="analysis-action" onClick={download}>
            {ui(
              "导出全部试算（不含题目）",
              "Export all trials without tasks",
              "匯出所有試算（不含題目）",
              "문제 제외 전체 내보내기",
              "問題を含めず全試算を出力",
            )}
          </button>
          {downloadError && (
            <p role="alert">
              {ui(
                "无法下载，请检查权限。",
                "Check download permissions.",
                "無法下載，請檢查權限。",
                "다운로드 권한을 확인하세요.",
                "ダウンロード権限をご確認ください。",
              )}
            </p>
          )}
        </>
      )}
    </div>
  );
}
