import React from "react";
import { explanation } from "./decision-copy";
import { showControl } from "./AnswerRepair";
import { nextComparisonStep } from "./UpgradePairEvidence";
import { materialKind, missingEvidence } from "./upgrade-score-breakdown";
import type { UpgradePair, UpgradeScenarioReport } from "./upgrade-report";

function showSupplement() {
  showControl(document.getElementById("upgrade-supplement"));
}

export function UpgradeDecisionEvidence({ scene, en, pairs, minSources, rounds, onInspect, canSupplement }: {
  scene: UpgradeScenarioReport;
  en: boolean;
  pairs: Map<string, UpgradePair>;
  minSources: number;
  rounds: number;
  onInspect: (id: string) => void;
  canSupplement: boolean;
}) {
  const t = (zh: string, english: string) => en ? english : zh;
  const gaps = missingEvidence(scene, pairs, minSources, rounds);
  const first = scene.rows.find(r => r.pairId === scene.decidingIds[0]) ??
    gaps.required[0] ?? scene.rows.find(r => r.outcome === "regressed" || r.outcome === "both-failed") ?? scene.rows[0];
  const publicOnly = !scene.excludedRequired?.length && scene.rows.length > 0 && scene.rows.every(row => pairs.has(row.pairId) && materialKind(pairs.get(row.pairId)!) === "public");
  return <div className="space-y-2 text-sm">
    <div className="space-y-2 rounded-lg bg-cyan-300/10 p-3 text-cyan-100">
      <p>{t("建议", "Next step")} · {publicOnly
        ? t("用自己的任务核对结果，再决定是否换用。", "Check your own tasks before switching.")
        : nextComparisonStep(scene, en)}</p>
      {first && <button type="button" className="max-w-full break-words text-left underline underline-offset-4"
        onClick={() => onInspect(first.pairId)}>
        {scene.influence === "pivotal" ? t("改变结论的来源", "Decisive source") :
          t("查看本轮原答", "View original answers")} · <bdi>{first.prompt.slice(0, 90)}</bdi>
        {" · "}{t("第 " + first.round + " 轮", "Round " + first.round)}
      </button>}
    </div>
    {!publicOnly && scene.gaps.length > 0 &&
      <div className="space-y-2 rounded-lg bg-amber-300/10 p-3 text-amber-100">
        {!!gaps.required.length && <>
          <strong>{t("待核关键题", "Required pairs to check")} · {gaps.required.length}</strong>
          <label className="block">
            {t("定位题目和轮次", "Find a task and round")}
            <select className="mt-1 block w-full min-w-0 rounded border border-white/20 bg-slate-950 p-2"
              value="" onChange={e => {
                const row = gaps.required[Number(e.target.value)];
                if (row) onInspect(row.pairId);
              }}>
              <option value="" disabled>{t("选择后查看原答和缺口", "Choose a pair to inspect")}</option>
              {gaps.required.map((row, index) => <option key={row.pairId} value={index}>
                {row.caseId} · {t("第 " + row.round + " 轮", "Round " + row.round)} · {row.prompt.slice(0, 60)}
              </option>)}
            </select>
          </label>
          <p>{gaps.missingSides > 0
            ? t("仅补缺答或失败侧需 " + gaps.missingSides + " 次调用。实际次数取决于可复用的答卷。",
              "Missing or failed requests alone need " + gaps.missingSides + " calls. Actual retries depend on reusable answers.")
            : t("先核对运行记录和判分。原答重判或盲评需 0 次调用。", "Check run details and grading. Reviewing or rescoring saved answers takes 0 calls.")}</p>
        </>}
        {!!scene.excludedRequired?.length && <p className="break-all">
          {t("未入选的关键题", "Required tasks outside this selection")} · <bdi>{scene.excludedRequired.join(", ")}</bdi>
          {" · "}{t("按原轮数双侧重测需 " + gaps.excludedCalls + " 次调用",
            "Calls for both models at the original round count · " + gaps.excludedCalls)}
        </p>}
        {gaps.shortfall > 0 && <p>
          {t("还缺 " + gaps.shortfall + " 个可计分来源。若全部补新材料，每个来源一题，两侧各 " + rounds +
            " 轮，共 " + gaps.newSourceCalls + " 次调用。", "Scorable sources needed · " + gaps.shortfall +
            ". Using only new material at one task each and " + rounds + " round(s) per model would take " +
            gaps.newSourceCalls + " calls.")}
        </p>}
        <details>
          <summary className="cursor-pointer">{t("查看全部缺口", "All evidence gaps")} · {scene.gaps.length}</summary>
          <ul className="list-disc pl-5">
            {scene.gaps.map(g => <li key={g}><bdi>{explanation(g, en)}</bdi></li>)}
          </ul>
        </details>
        {canSupplement && (gaps.shortfall || scene.gaps.some(g => g.includes("补测独立"))) ?
          <button type="button" className="text-cyan-200 underline" onClick={showSupplement}>
            {t("查看可补测的材料和实际调用数", "Check available tasks and planned calls")}
          </button> : null}
      </div>}
  </div>;
}
