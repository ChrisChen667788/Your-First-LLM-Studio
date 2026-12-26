"use client";

import { StudioIcon } from "@/components/layout/StudioIcon";
import { useId, useMemo, useRef, useState } from "react";
import type { DeviceRow } from "./device-breakdown";
import { useDeviceReportText } from "./device-report-copy";
import type { Receipt, Stage } from "./device-receipt";
import { deadlineReplay, indexDeadlines } from "./device-window-compare";

const positiveInteger = (value: string, max: number) => /^\d+$/.test(value) && Number(value) > 0 && Number(value) <= max;

export function DeviceBudget({ stage, recipe, rows }: { stage: Stage; recipe: Receipt["recipe"]; rows: DeviceRow[] }) {
  const { t, locale } = useDeviceReportText();
  const minTarget = String(100 - (recipe.goals?.maxMissPct ?? 0));
  const [target, setTarget] = useState(minTarget);
  const [limit, setLimit] = useState(String(recipe.deadlineMs));
  const times = useMemo(() => indexDeadlines(rows), [rows]);
  const input = useRef<HTMLInputElement>(null);
  const description = useId();
  if (stage.incomplete) return <p className="analysis-note">{t("窗口中断，无法试算完整时限。")}</p>;
  const validLimit = positiveInteger(limit, 300000), validTarget = positiveInteger(target, 100);
  const result = validLimit && validTarget ? deadlineReplay(times, stage, Number(limit), Number(target)) : null;
  const integer = new Intl.NumberFormat(locale);
  function apply(value: number) {
    setLimit(String(value));
    input.current?.focus();
  }
  return <details className="analysis-pane device-budget">
    <summary><span className="analysis-title"><StudioIcon name="clock" size={16}/>{t("等待时限试算")}</span></summary>
    <p className="analysis-note">{t("按本窗全部计划请求试算，计时从计划到达开始，直至请求结束。不发送新请求，不改变原目标和结论。")}</p>
    <div className="device-budget-controls">
      <label>{t("试算时限 (ms)")}
        <input ref={input} inputMode="numeric" value={limit} maxLength={8} aria-invalid={!validLimit}
          aria-describedby={!validLimit ? description : undefined} onChange={e => setLimit(e.target.value)} />
      </label>
      <label>{t("按时答对目标 (%)")}
        <input inputMode="numeric" value={target} maxLength={4} aria-invalid={!validTarget}
          aria-describedby={!validTarget ? description : undefined} onChange={e => setTarget(e.target.value)} />
      </label>
      <button type="button" className="analysis-action" onClick={() => { setTarget(minTarget); apply(recipe.deadlineMs); }}>
        <StudioIcon name="reset" size={15}/>{t("恢复初值")}
      </button>
    </div>
    {result ? <>
      <div role="status" aria-atomic="true">
        <dl className="device-budget-result">
          <div><dt>{t("原时限 {0} ms", integer.format(recipe.deadlineMs))}</dt>
            <dd>{result.original} / {stage.planned}</dd></div>
          <div><dt>{t("试算按时答对")}</dt><dd>{result.within} / {stage.planned}</dd></div>
          <div><dt>{t("最短时限")} · {t("至少需要 {0} / {1}", result.required, stage.planned)}</dt>
            <dd>{result.minimumMs === null ? t("无法达到") : result.minimumMs > 300000
              ? t("超过试算范围") : integer.format(result.minimumMs) + " ms"}</dd></div>
        </dl>
        <p className="analysis-note">{t("仍迟到 {0} 项，答错或未完成 {1} 项。", result.tooLate, result.unavailable)}</p>
      </div>
      {result.minimumMs !== null && result.minimumMs <= 300000 &&
        <button type="button" className="analysis-action" onClick={() => apply(result.minimumMs!)}>
          {t("代入最短时限")}
        </button>}
    </> : <p role="alert" id={description}>{t("请输入整数。时限 1–300000 ms，目标 1–100%。")}</p>}
  </details>;
}
