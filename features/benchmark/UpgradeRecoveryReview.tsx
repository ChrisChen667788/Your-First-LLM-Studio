"use client";

import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";
import { useState } from "react";
import type { RecoveryReview } from "./upgrade-checkpoints";

export function UpgradeRecoveryReview({ locale,
  review,
  minutes,
  english,
}: {
  locale?: AppLocale;
  review: RecoveryReview;
  minutes?: number;
  english: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [limit, setLimit] = useState(12);
  const t = interfaceText(locale ?? (english ? "en" : "zh-CN"));
  const labels = {
    reuse: t("保留原答", "Keep saved answer", "保留原答", "원본 답변 유지", "元の回答を保持"),
    rescore: t("仅重判", "Rescore locally", "僅重判", "재채점만", "再採点のみ"),
    failed: t("失败或已取消", "Failed or cancelled", "失敗或已取消", "실패 또는 취소", "失敗またはキャンセル"),
    waiting: t("未派发", "Not sent", "未派發", "미전송", "未送信"),
    unknown: t("待核实", "Unconfirmed", "待覈實", "확인 대기", "未確認"),
  };
  const { counts, rows, calls } = review;
  const confirmed = counts.reuse + counts.rescore;
  return (
    <section className="w-full space-y-2 rounded-xl border border-white/15 p-3 text-sm" data-recovery-review>
      <div className="flex flex-wrap justify-between gap-2">
        <h3 className="font-semibold">
          {t("已保存答卷", "Saved answers", "已儲存答卷", "저장된 답변", "保存済み回答")} {confirmed}/{rows.length}
        </h3>
        <p className="font-semibold text-cyan-100">
          {t("继续最多调用", "Up to", "繼續最多呼叫", "재개 시 최대 호출", "再開時の最大呼び出し")} {calls} {t("次", "new calls", "次", "회", "回")}
          {minutes !== undefined && calls > 0 && (
            <>
              {" "}
              · {minutes} {t("分钟上限", "min limit", "分鐘上限", "시간 상한(분)", "制限時間（分）")}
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
          {t("待核实的请求不会重发。请核对服务记录和模型配置。未核实的答卷不计为通过。", "Unconfirmed calls stay on hold. Check service logs and model settings. Unverified answers cannot pass.", "待覈實的請求不會重發。請核對服務記錄和模型設定。未覈實的答卷不計為通過。", "미확인 요청은 다시 보내지 않습니다. 서비스 기록과 모델 설정을 확인하세요. 확인되지 않은 답변은 통과로 세지 않습니다.", "未確認の要求は再送しません。サービスの記録とモデル設定を確認してください。未確認の回答は合格とみなしません。")}
        </p>
      )}
      <details onToggle={(e) => setExpanded(e.currentTarget.open)}>
        <summary className="cursor-pointer text-cyan-100">
          {t("逐题查看恢复安排", "Review each task", "逐題檢視復原安排", "문제별 복구 계획 보기", "問題別の復元計画を表示")}
        </summary>
        {expanded && (
          <>
            <p className="mt-2 break-all text-xs text-slate-400">
              {t("原运行", "Prior run", "原執行", "이전 실행", "元の実行")} <bdi>{review.runId}</bdi>
            </p>
            <ul className="my-2 divide-y divide-white/10">
              {rows.slice(0, limit).map((r, i) => (
                <li className="flex flex-wrap justify-between gap-2 py-1" key={i}>
                  <span>
                    #{r.task} · {r.side === "baseline" ? t("当前", "Baseline", "當前", "현재", "現行") : t("候选", "Candidate", "候選", "후보", "候補")} ·{" "}
                    {t("轮次", "Round", "輪次", "회차", "回")} {r.round}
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
                {t("查看更多", "Show more", "檢視更多", "더 보기", "さらに表示")}
              </button>
            )}
          </>
        )}
      </details>
    </section>
  );
}
