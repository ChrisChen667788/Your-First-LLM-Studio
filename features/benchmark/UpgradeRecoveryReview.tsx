"use client";

import { useState } from "react";
import type { RecoveryReview } from "./upgrade-checkpoints";

export function UpgradeRecoveryReview({
  review,
  minutes,
  english,
}: {
  review: RecoveryReview;
  minutes?: number;
  english: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [limit, setLimit] = useState(12);
  const t = (zh: string, en: string) => (english ? en : zh);
  const labels = {
    reuse: t("保留原答", "Keep saved answer"),
    rescore: t("仅重判", "Rescore locally"),
    failed: t("失败或已取消", "Failed or cancelled"),
    waiting: t("未派发", "Not sent"),
    unknown: t("待核实", "Unconfirmed"),
  };
  const { counts, rows, calls } = review;
  const confirmed = counts.reuse + counts.rescore;
  return (
    <section className="w-full space-y-2 rounded-xl border border-white/15 p-3 text-sm" data-recovery-review>
      <div className="flex flex-wrap justify-between gap-2">
        <h3 className="font-semibold">
          {t("已保存答卷", "Saved answers")} {confirmed}/{rows.length}
        </h3>
        <p className="font-semibold text-cyan-100">
          {t("继续最多调用", "Up to")} {calls} {t("次", "new calls")}
          {minutes !== undefined && calls > 0 && (
            <>
              {" "}
              · {minutes} {t("分钟上限", "min limit")}
            </>
          )}
        </p>
      </div>
      <dl className="flex flex-wrap gap-x-4 gap-y-1">
        {(Object.keys(labels) as Array<keyof typeof counts>).map((key) => (
          <div key={key} className="flex gap-1">
            <dt className="text-slate-300">{labels[key]}</dt>
            <dd>{counts[key]}</dd>
          </div>
        ))}
      </dl>
      {!!counts.unknown && (
        <p className="text-amber-100">
          {t(
            "待核实的请求不会重发。请核对服务记录和模型配置。未核实的答卷不计为通过。",
            "Unconfirmed calls stay on hold. Check service logs and model settings. Unverified answers cannot pass.",
          )}
        </p>
      )}
      <details onToggle={(e) => setExpanded(e.currentTarget.open)}>
        <summary className="cursor-pointer text-cyan-100">
          {t("逐题查看恢复安排", "Review each task")}
        </summary>
        {expanded && (
          <>
            <p className="mt-2 break-all text-xs text-slate-400">
              {t("原运行", "Prior run")} <bdi>{review.runId}</bdi>
            </p>
            <ul className="my-2 divide-y divide-white/10">
              {rows.slice(0, limit).map((r, i) => (
                <li className="flex flex-wrap justify-between gap-2 py-1" key={i}>
                  <span>
                    #{r.task} · {r.side === "baseline" ? t("当前", "Baseline") : t("候选", "Candidate")} ·{" "}
                    {t("轮次", "Round")} {r.round}
                  </span>
                  <span>{labels[r.kind]}</span>
                </li>
              ))}
            </ul>
            {limit < rows.length && (
              <button
                type="button"
                className="text-cyan-100 underline"
                onClick={() => setLimit((n) => n + 24)}
              >
                {t("查看更多", "Show more")}
              </button>
            )}
          </>
        )}
      </details>
    </section>
  );
}
