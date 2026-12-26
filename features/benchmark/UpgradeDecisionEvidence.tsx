import type { AppLocale } from "@/lib/i18n";
import { interfaceText } from "@/components/layout/workspace-routes";
import React from "react";
import { explanation } from "./decision-copy";
import { showControl } from "./AnswerRepair";
import { nextComparisonStep } from "./UpgradePairEvidence";
import { materialKind, missingEvidence } from "./upgrade-score-breakdown";
import type { UpgradePair, UpgradeScenarioReport } from "./upgrade-report";

function showSupplement() {
  showControl(document.getElementById("upgrade-supplement"));
}

export function UpgradeDecisionEvidence({ locale, scene, en, pairs, minSources, rounds, onInspect, canSupplement }: {
  locale?: AppLocale;
  scene: UpgradeScenarioReport;
  en: boolean;
  pairs: Map<string, UpgradePair>;
  minSources: number;
  rounds: number;
  onInspect: (id: string) => void;
  canSupplement: boolean;
}) {
  const t = interfaceText(locale ?? (en ? "en" : "zh-CN"));
  const gaps = missingEvidence(scene, pairs, minSources, rounds);
  const first = scene.rows.find(r => r.pairId === scene.decidingIds[0]) ??
    gaps.required[0] ?? scene.rows.find(r => r.outcome === "regressed" || r.outcome === "both-failed") ?? scene.rows[0];
  const publicOnly = !scene.excludedRequired?.length && scene.rows.length > 0 && scene.rows.every(row => pairs.has(row.pairId) && materialKind(pairs.get(row.pairId)!) === "public");
  return <div className="space-y-2 text-sm">
    <div className="space-y-2 rounded-lg bg-cyan-300/10 p-3 text-cyan-100">
      <p>{t("建议", "Next step", "建議", "제안", "提案")} · {publicOnly
        ? t("用自己的任务核对结果，再决定是否换用。", "Check your own tasks before switching.", "用自己的任務核對結果，再決定是否換用。", "직접 사용하는 작업으로 결과를 확인한 뒤 교체를 결정하세요.", "普段の作業で結果を確認してから切り替えを決めてください。")
        : nextComparisonStep(scene, en, locale)}</p>
      {first && <button type="button" className="max-w-full break-words text-left underline underline-offset-4"
        onClick={() => onInspect(first.pairId)}>
        {scene.influence === "pivotal" ? t("改变结论的来源", "Decisive source", "改變結論的來源", "판정을 바꾼 출처", "結論が変わる出典") :
          t("查看本轮原答", "View original answers", "檢視本輪原答", "이번 회차의 원본 답변 보기", "今回の元の回答を表示")} · <bdi>{first.prompt.slice(0, 90)}</bdi>
        {" · "}{t("第 " + first.round + " 轮", "Round " + first.round, "第 " + first.round + " 輪", first.round + "회차", "第 " + first.round + " 回")}
      </button>}
    </div>
    {!publicOnly && scene.gaps.length > 0 &&
      <div className="space-y-2 rounded-lg bg-amber-300/10 p-3 text-amber-100">
        {!!gaps.required.length && <>
          <strong>{t("待核关键题", "Required pairs to check", "待核關鍵題", "확인할 핵심 문제", "要確認の重要な問題")} · {gaps.required.length}</strong>
          <label className="block">
            {t("定位题目和轮次", "Find a task and round", "定位題目和輪次", "문제와 회차 찾기", "問題と回を選択")}
            <select className="mt-1 block w-full min-w-0 rounded border border-white/20 bg-slate-950 p-2"
              value="" onChange={e => {
                const row = gaps.required[Number(e.target.value)];
                if (row) onInspect(row.pairId);
              }}>
              <option value="" disabled>{t("选择后查看原答和缺口", "Choose a pair to inspect", "選擇後檢視原答和缺口", "선택하여 원본 답변과 누락 항목 확인", "選択して元の回答と不足項目を確認")}</option>
              {gaps.required.map((row, index) => <option key={row.pairId} value={index}>
                {row.caseId} · {t("第 " + row.round + " 轮", "Round " + row.round, "第 " + row.round + " 輪", row.round + "회차", "第 " + row.round + " 回")} · {row.prompt.slice(0, 60)}
              </option>)}
            </select>
          </label>
          <p>{gaps.missingSides > 0
            ? t("仅补缺答或失败侧需 " + gaps.missingSides + " 次调用。实际次数取决于可复用的答卷。",
              "Missing or failed requests alone need " + gaps.missingSides + " calls. Actual retries depend on reusable answers.",
              "僅補缺答或失敗側需 " + gaps.missingSides + " 次呼叫。實際次數取決於可重用的答卷。",
              "누락 또는 실패한 요청에 " + gaps.missingSides + "회 호출이 필요합니다. 실제 횟수는 재사용 가능한 답변에 따라 다릅니다.",
              "未回答や失敗分のみで " + gaps.missingSides + " 回の呼び出しが必要です。実際の回数は再利用できる回答によります。")
            : t("先核对运行记录和判分。原答重判或盲评需 0 次调用。", "Check run details and grading. Reviewing or rescoring saved answers takes 0 calls.", "先核對執行記錄和判分。原答重判或盲評需 0 次呼叫。", "먼저 실행 기록과 채점을 확인하세요. 재채점 또는 익명 평가에 모델을 호출하지 않습니다.", "まず実行記録と採点を確認します。元の回答の再採点と匿名評価ではモデルを呼び出しません。")}</p>
        </>}
        {!!scene.excludedRequired?.length && <p className="break-all">
          {t("未入选的关键题", "Required tasks outside this selection", "未入選的關鍵題", "선택되지 않은 핵심 문제", "未選択の重要な問題")} · <bdi>{scene.excludedRequired.join(", ")}</bdi>
          {" · "}{t("按原轮数双侧重测需 " + gaps.excludedCalls + " 次调用",
            "Calls for both models at the original round count · " + gaps.excludedCalls,
            "按原輪數雙側重測需 " + gaps.excludedCalls + " 次呼叫",
            "원래 회차로 양쪽 재평가 시 호출 수 · " + gaps.excludedCalls,
            "元の回数で両モデルを再テストする呼び出し数 · " + gaps.excludedCalls)}
        </p>}
        {gaps.shortfall > 0 && <p>
          {t("还缺 " + gaps.shortfall + " 个可计分来源。若全部补新材料，每个来源一题，两侧各 " + rounds +
            " 轮，共 " + gaps.newSourceCalls + " 次调用。", "Scorable sources needed · " + gaps.shortfall +
            ". Using only new material at one task each and " + rounds + " round(s) per model would take " +
            gaps.newSourceCalls + " calls.",
            "還缺 " + gaps.shortfall + " 個可計分來源。若全部補新材料，每個來源一題，兩側各 " + rounds + " 輪，共 " + gaps.newSourceCalls + " 次呼叫。",
            "추가 출처 " + gaps.shortfall + "개가 필요합니다. 출처당 새 문제 하나를 모델별로 " + rounds + "회 평가하면 총 " + gaps.newSourceCalls + "회 호출합니다.",
            "採点可能な出典が " + gaps.shortfall + " 件不足しています。各出典の新規問題を1問ずつ各モデルで " + rounds + " 回評価する場合、呼び出しは計 " + gaps.newSourceCalls + " 回です。")}
        </p>}
        <details>
          <summary className="cursor-pointer">{t("查看全部缺口", "All evidence gaps", "檢視全部缺口", "누락 항목 모두 보기", "不足項目をすべて表示")} · {scene.gaps.length}</summary>
          <ul className="list-disc pl-5">
            {scene.gaps.map(g => <li key={g}><bdi>{explanation(g, en, locale)}</bdi></li>)}
          </ul>
        </details>
        {canSupplement && (gaps.shortfall || scene.gaps.some(g => g.includes("补测独立"))) ?
          <button type="button" className="text-cyan-200 underline" onClick={showSupplement}>
            {t("查看可补测的材料和实际调用数", "Check available tasks and planned calls", "檢視可補測的材料和實際呼叫數", "추가 평가 자료와 실제 호출 수 보기", "追加評価できる資料と実際の呼び出し回数を表示")}
          </button> : null}
      </div>}
  </div>;
}
