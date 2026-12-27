import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { loadBudget, type Handoff } from "./load-handoff";
import type { LoadPlan } from "./local-load";
import css from "./LocalLoadPanel.module.css";

export function saveHandoff(file: Handoff) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "mode" in file ? "short-retry.json" : "short-counts.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function LoadBudgetView({ plan }: { plan: LoadPlan }) {
  const t = useInterfaceText();
  const { locale } = useLocale();
  const { timed, maxCalls, serialMs, cappedMs } = loadBudget(plan);
  const seconds = (ms: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(ms / 1000) + " s";
  return (
    <div className={css.sheet} data-budget-view="">
      <strong>
        {plan.workload === "json" ? "JSON" : t("算术", "Arithmetic", "算術", "산술", "算術")} ·{" "}
        {plan.widths.map((n) => "×" + n).join(", ")} · {plan.rounds} × 4
      </strong>
      <dl>
        <div className={css.clock}>
          <dt>
            {t(
              "预热 + 正式 = 最多调用",
              "Warm-up + measured = max calls",
              "預熱 + 正式 = 最多呼叫",
              "예열 + 측정 = 최대 호출",
              "予熱 + 計測 = 最大呼び出し",
            )}
          </dt>
          <dd>
            {plan.warmups} + {timed} = {maxCalls}
          </dd>
        </div>
        <div className={css.clock}>
          <dt>
            {t(
              "答题时限 / 单次超时",
              "Answer deadline / timeout",
              "答題時限 / 單次逾時",
              "응답 기한 / 시간 제한",
              "回答期限 / タイムアウト",
            )}
          </dt>
          <dd>
            {seconds(plan.deadlineMs)} / {seconds(plan.timeoutMs)}
          </dd>
        </div>
        <div className={css.clock}>
          <dt>
            {t(
              "串行等待上界 / 总预算",
              "Serial wait bound / total budget",
              "序列等候上限 / 總預算",
              "순차 대기 상한 / 전체 한도",
              "直列待ち上限 / 全体予算",
            )}
          </dt>
          <dd>
            {seconds(serialMs)} / {seconds(plan.budgetMs)}
          </dd>
        </div>
      </dl>
      <p>
        {t(
          "按两者较小值估算客户端等待，不含调度开销。服务端可能仍在生成。",
          "Estimated client wait uses the lower limit, excluding overhead. Generation may continue on the server.",
          "用較小值估算用戶端等待，不含排程開銷。伺服器可能仍在產生內容。",
          "두 값 중 작은 값으로 대기를 추정합니다. 실행 비용은 제외하며 서버 생성은 계속될 수 있습니다.",
          "小さい方を待ち時間の目安とします。処理負荷は含まず、サーバーで生成が続く場合があります。",
        )}{" "}
        · {seconds(cappedMs)}
      </p>
    </div>
  );
}

export function DiagnosticNotice() {
  const t = useInterfaceText();
  return (
    <p>
      {t(
        "单路四题，不预热。沿用原时限和总预算。仅用于诊断，不能合并到原报告或用于推算原档容量。",
        "Four serial tasks, no warm-up. Original time limits and budget apply. For diagnosis only. Keep results separate and do not infer original capacity.",
        "單路四題，不預熱。沿用原時限和總預算。僅供診斷，不可併入原報告或推算原組容量。",
        "예열 없이 네 문항을 순차 실행합니다. 기존 시간 제한과 예산을 유지합니다. 진단 전용이며 원래 보고서와 합치거나 처리 용량을 추정하지 마세요.",
        "予熱なしで 4 問を直列実行します。元の制限時間と予算を維持します。診断専用です。元の結果には統合せず、元の処理能力の推定にも使わないでください。",
      )}
    </p>
  );
}
