"use client";

import type { AppLocale } from "@/lib/i18n";
import { interfaceText } from "@/components/layout/workspace-routes";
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

export function VerifyUpgrade({ locale, sessionId, report, pairs, isEnglish = false }: { locale?: AppLocale; isEnglish?: boolean; sessionId: string; report: UpgradeReport; pairs: UpgradePair[] }) {
  const t = interfaceText(locale ?? (isEnglish ? "en" : "zh-CN"));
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
        setProblem(response.status === 401 ? t("此环境要求操作员授权，请从受信任的本地服务复核。", "Operator authorization is required. Verify through a trusted local service.", "此環境要求操作員授權，請從受信任的本地服務復核。", "운영자 승인이 필요합니다. 신뢰하는 로컬 서비스에서 확인하세요.", "操作者の承認が必要です。信頼できるローカルサービスから確認してください。") :
          response.status === 409 ? t("无法核对冻结清单或完整答卷。请确认正式评测已完成，原答仍可读取。", "Check that evaluation finished and both the frozen plan and saved answers are available.", "無法核對凍結清單或完整答卷。請確認正式評測已完成，原答仍可讀取。", "확정 목록 또는 전체 답변을 확인할 수 없습니다. 평가 완료 여부와 원본 답변을 확인하세요.", "確定済みリストまたは完全な回答を確認できません。評価の完了と元の回答を確認してください。") :
          t("未找到可复核的原始记录，请重新打开报告。", "Saved records not found. Reopen the report.", "未找到可復核的原始記錄，請重新打開報告。", "검증할 원본 기록이 없습니다. 보고서를 다시 여세요.", "確認できる元の記録がありません。レポートを開き直してください。"));
        return;
      }
      const { receipt }: { receipt: UpgradeQualityReceipt } = await response.json();
      if (receipt.upgradeId !== sessionId || !matches(receipt, report) ||
        JSON.stringify(receipt.accounting) !== JSON.stringify(accounting)) {
        setProblem(t("本页与保存的记录不一致，请刷新核对最新投票和原答。", "The report differs from saved records. Reload to check the latest votes and answers.", "本頁與儲存的記錄不一致，請重新整理核對最新投票和原答。", "저장된 기록과 다릅니다. 새로고침하여 최신 투표와 답변을 확인하세요.", "保存済み記録と異なります。再読み込みして最新の投票と回答を確認してください。"));
        return;
      }
      setResult(receipt);
    } catch {
      setProblem(t("未完成复核。请检查本地服务后重试。", "Could not verify. Check the local service and retry.", "未完成復核。請檢查本地服務後重試。", "검증을 완료하지 못했습니다. 로컬 서비스를 확인하고 다시 시도하세요.", "確認を完了できません。ローカルサービスを確認し、再試行してください。"));
    } finally { setPending(false); }
  }
  return <section aria-label={t("冻结报告复核", "Verify report", "凍結報告復核", "확정 보고서 검증", "確定済みレポートの検証")} className="my-3 rounded-xl border border-cyan-300/20 bg-cyan-400/5 p-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-slate-300">{t("按冻结条件复算，重复作答仍算同一来源。只读已保存的原答，不调用模型。", "Recompute with the saved answers and frozen criteria. Repeated answers share one source. No new model calls.", "按凍結條件復算，重復作答仍算同一來源。只讀已儲存的原答，不呼叫模型。", "확정 조건으로 다시 계산합니다. 반복 답변은 같은 출처로 셉니다. 저장된 답변만 읽고 모델을 호출하지 않습니다.", "確定した条件で再計算します。繰り返しは同じ出典と数え、保存済みの回答だけを読みます。モデルは呼び出しません。")}</p>
      <button type="button" disabled={pending} className="rounded-lg border border-cyan-300/50 px-3 py-2 text-cyan-100 hover:bg-cyan-400/10 disabled:opacity-50" onClick={verify}>
        {pending ? t("正在复核…", "Verifying…", "正在復核…", "검증 중…", "検証中…") : result ? t("再次复核", "Verify again", "再次復核", "다시 검증", "再検証") : t("复核冻结报告", "Verify frozen report", "復核凍結報告", "확정 보고서 검증", "確定済みレポートを検証")}
      </button>
    </div>
    <details className="mt-3 border-t border-cyan-300/20 pt-3" onToggle={e => setShowDetails(e.currentTarget.open)}>
      <summary className="cursor-pointer font-medium text-cyan-100">{t("逐侧核对调用与等待", "Verify requests and wait times", "逐側核對呼叫與等待", "각 모델의 호출 및 대기 확인", "モデル別に呼び出しと待ち時間を確認")}</summary>
      {showDetails && report.scenarios.map((scene, index) => <section className="mt-3" key={scene.scenario}>
        <h4 className="font-semibold">{t("场景", "Scenario", "場景", "시나리오", "場面")} {index + 1} · <bdi>{scene.scenario}</bdi></h4>
        <UpgradeCallDetails locale={locale} isEnglish={isEnglish} accounting={accounting[index]} pairs={pairs.filter(p => p.scenario === scene.scenario)} />
      </section>)}
      <a className="text-cyan-200 underline" href="#upgrade-portable-export">{t("在可分享摘要中导出这些计数与耗时", "Export these counts and timings in the shareable summary", "在可分享摘要中匯出這些計數與耗時", "공유 요약에 이 횟수와 시간 포함", "共有用概要にこの件数と時間を含める")}</a>
    </details>
    {problem && <p role="alert" className="mt-3 text-amber-200">{problem}</p>}
    {result && <div role="status" className="mt-3 space-y-2 border-t border-cyan-300/20 pt-3">
      <p className="font-semibold text-cyan-200">{t("本地复算与页面一致", "Recomputed results match this report", "本地復算與頁面一致", "로컬 재계산과 화면이 일치합니다", "端末上の再計算と表示が一致")}</p>
      {result.scenarios.map(row => <p key={row.scenario} className="tabular-nums">
        <bdi>{row.scenario}</bdi>　{row.sources} {t("个独立来源", "independent sources", "個獨立來源", "독립 출처", "独立した出典")} · {row.scoredPairs} / {row.pairs} {t("对可判 · 最终已答（含复用）", "scored pairs · answered (including reused)", "對可判 · 最終已答（含復用）", "쌍 채점 가능 · 최종 답변(재사용 포함)", "ペアを採点可能 · 最終回答（再利用込み）")} {row.successfulCalls} / {row.plannedCalls}
      </p>)}
      <p className="text-slate-300">{!result.manifestVerified ? t("这份记录未附冻结清单摘要，仅供核对，无法自动确认。", "Missing frozen manifest digest. Manual review only.", "這份記錄未附凍結清單摘要，僅供核對，無法自動確認。", "확정 목록 해시가 없어 자동 검증할 수 없습니다. 확인용으로만 사용하세요.", "確定済みリストのハッシュがなく、自動確認できません。参考用です。") :
        result.scenarios.some(s => s.scope !== "confirmation") ? t("包含仅限本题包的判断。即使这批题建议替换，也不能自动推广到新任务。", "Some decisions cover this pack only. They cannot be generalized to new tasks.", "包含僅限本題包的判斷。即使這批題建議替換，也不能自動推廣到新任務。", "이 문제 묶음에만 해당하는 판정이 있습니다. 교체를 권장해도 새 작업에 일반화할 수 없습니다.", "この問題セットだけの判定があります。切替を推奨しても、新しい作業には一般化できません。") :
        result.status === "pass" ? t("各场景均通过预设的独立来源确认。只对这些任务和配置有效。", "Independent sources confirmed each scenario for these tasks and configurations only.", "各場景均通過預設的獨立來源確認。只對這些任務和設定有效。", "모든 시나리오가 사전 지정한 독립 출처 기준을 통과했습니다. 해당 작업과 설정에만 유효합니다.", "全場面で指定した独立出典の確認に合格しました。この作業と設定に限り有効です。") :
          t("本次没有通过全部场景的换用条件。请展开场景查看决定性原答和缺失材料。", "Switch conditions were not met in all scenarios. Open each one for the deciding answers and missing evidence.", "本次沒有通過全部場景的換用條件。請展開場景檢視決定性原答和缺失材料。", "모든 시나리오의 교체 기준을 충족하지 못했습니다. 시나리오를 펼쳐 결정적인 답변과 누락 자료를 확인하세요.", "全場面の切替条件を満たしていません。各場面を開いて判断に影響した回答と不足資料を確認してください。")}</p>
    </div>}
  </section>;
}
