"use client";

import React, { useMemo, useState } from "react";
import type { UpgradeQualityReceipt } from "@/features/evaluation/upgrade-quality-ci";
import { UpgradeCallDetails } from "./UpgradeCallSummary";
import { upgradeAccounting } from "./upgrade-accounting";
import type { UpgradePair, UpgradeReport } from "./upgrade-report";

function matches(receipt: UpgradeQualityReceipt, report: UpgradeReport) {
  const scenarios = receipt.scenarios;
  return scenarios.length === report.scenarios.length && scenarios.length > 0 &&
    scenarios.every((actual, i) => {
      const expected = report.scenarios[i];
      return expected.scenario === actual.scenario && expected.verdict === actual.verdict &&
        expected.scope === actual.scope && expected.sources === actual.sources &&
        expected.plannedCalls === actual.plannedCalls && expected.successfulCalls === actual.successfulCalls &&
        expected.pairs === actual.pairs && expected.scoredPairs === actual.scoredPairs &&
        expected.score === actual.score && expected.strictPasses?.baseline === actual.strictPasses.baseline &&
        expected.strictPasses?.candidate === actual.strictPasses.candidate &&
        expected.strictPasses?.plannedPerSide === actual.strictPasses.plannedPerSide &&
        JSON.stringify(expected.interval) === JSON.stringify(actual.interval) &&
        JSON.stringify(expected.decidingIds) === JSON.stringify(actual.decidingIds);
    });
}

export function VerifyUpgrade({ sessionId, report, pairs, isEnglish = false }: { isEnglish?: boolean; sessionId: string; report: UpgradeReport; pairs: UpgradePair[] }) {
  const t = (zh:string, english:string) => isEnglish ? english : zh;
  const accounting = useMemo(() => upgradeAccounting(pairs, report), [pairs, report]);
  const [showDetails, setShowDetails] = useState(false);
  const [result, setResult] = useState<UpgradeQualityReceipt>();
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState("");
  async function verify() {
    if (pending) return;
    setPending(true);
    setProblem("");
    setResult(undefined);
    try {
      const response = await fetch("/api/evaluation/quality-ci", {
        method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "verify-upgrade", upgradeId: sessionId }),
      });
      if (response.status !== 200 && response.status !== 422) {
        setProblem(response.status === 401 ? t("此环境要求操作员授权，请从受信任的本地服务复核。", "Operator authorization is required. Verify through a trusted local service.") :
          response.status === 409 ? t("无法核对冻结清单或完整答卷。请确认正式评测已完成，原答仍可读取。", "Check that evaluation finished and both the frozen plan and saved answers are available.") :
          t("未找到可复核的原始记录，请重新打开报告。", "Saved records not found. Reopen the report."));
        return;
      }
      const { receipt }: { receipt: UpgradeQualityReceipt } = await response.json();
      if (receipt.upgradeId !== sessionId || !matches(receipt, report) ||
        JSON.stringify(receipt.accounting) !== JSON.stringify(accounting)) {
        setProblem(t("本页与保存的记录不一致，请刷新核对最新投票和原答。", "The report differs from saved records. Reload to check the latest votes and answers."));
        return;
      }
      setResult(receipt);
    } catch {
      setProblem(t("未完成复核。请检查本地服务后重试。", "Could not verify. Check the local service and retry."));
    } finally { setPending(false); }
  }
  return <section aria-label={t("冻结报告复核","Verify report")} className="my-3 rounded-xl border border-cyan-300/20 bg-cyan-400/5 p-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-slate-300">{t("按冻结条件复算，重复作答仍算同一来源。只读已保存的原答，不调用模型。", "Recompute with the saved answers and frozen criteria. Repeated answers share one source. No new model calls.")}</p>
      <button type="button" disabled={pending} className="rounded-lg border border-cyan-300/50 px-3 py-2 text-cyan-100 hover:bg-cyan-400/10 disabled:opacity-50" onClick={verify}>
        {pending ? t("正在复核…", "Verifying…") : result ? t("再次复核", "Verify again") : t("复核冻结报告", "Verify frozen report")}
      </button>
    </div>
    <details className="mt-3 border-t border-cyan-300/20 pt-3" onToggle={e => setShowDetails(e.currentTarget.open)}>
      <summary className="cursor-pointer font-medium text-cyan-100">{t("逐侧核对调用与等待", "Verify requests and wait times")}</summary>
      {showDetails && report.scenarios.map((scene, index) => <section className="mt-3" key={scene.scenario}>
        <h4 className="font-semibold">{t("场景", "Scenario")} {index + 1} · <bdi>{scene.scenario}</bdi></h4>
        <UpgradeCallDetails isEnglish={isEnglish} accounting={accounting[index]} pairs={pairs.filter(p => p.scenario === scene.scenario)} />
      </section>)}
      <a className="text-cyan-200 underline" href="#upgrade-portable-export">{t("在可分享摘要中导出这些计数与耗时", "Export these counts and timings in the shareable summary")}</a>
    </details>
    {problem && <p role="alert" className="mt-3 text-amber-200">{problem}</p>}
    {result && <div role="status" className="mt-3 space-y-2 border-t border-cyan-300/20 pt-3">
      <p className="font-semibold text-cyan-200">{t("本地复算与页面一致", "Recomputed results match this report")}</p>
      {result.scenarios.map(row => <p key={row.scenario} className="tabular-nums">
        <bdi>{row.scenario}</bdi>　{row.sources} {t("个独立来源","independent sources")} · {row.scoredPairs} / {row.pairs} {t("对可判 · 最终已答（含复用）","scored pairs · answered (including reused)")} {row.successfulCalls} / {row.plannedCalls}
      </p>)}
      <p className="text-slate-300">{!result.manifestVerified ? t("这份记录未附冻结清单摘要，仅供核对，无法自动确认。", "Missing frozen manifest digest. Manual review only.") :
        result.scenarios.some(s => s.scope !== "confirmation") ? t("包含仅限本题包的判断。即使这批题建议替换，也不能自动推广到新任务。", "Some decisions cover this pack only. They cannot be generalized to new tasks.") :
        result.status === "pass" ? t("各场景均通过预设的独立来源确认。只对这些任务和配置有效。", "Independent sources confirmed each scenario for these tasks and configurations only.") :
          t("本次没有通过全部场景的换用条件。请展开场景查看决定性原答和缺失材料。", "Switch conditions were not met in all scenarios. Open each one for the deciding answers and missing evidence.")}</p>
    </div>}
  </section>;
}
