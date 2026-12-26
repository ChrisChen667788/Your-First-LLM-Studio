import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";
import type { UpgradePolicy, UpgradeScenarioReport } from "./upgrade-report";

type Props = {
  locale: AppLocale;
  scene: UpgradeScenarioReport;
  criteria: UpgradePolicy;
};

export function UpgradeScoringDetails({ scene: s, criteria, locale }: Props) {
  const t = interfaceText(locale);
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  const percent = (n: number) => format.format(n * 100) + "%";
  const weighted = (s.languageResults?.groups.length ?? 0) > 1;
  const baseline = t("当前", "Baseline", "目前", "현재", "現行");
  const candidate = t("候选", "Candidate", "候選", "후보", "候補");
  const rows = [
    [weighted
      ? t("按语言权重汇总改善值", "Language-weighted gain", "依語言權重彙總改善值", "언어 가중 개선 폭", "言語の重みを反映した改善値")
      : t("来源等权改善值", "Mean gain across sources", "來源等權改善值", "출처별 평균 개선 폭", "出典ごとの平均改善値"),
      s.score?.toLocaleString(locale, { minimumFractionDigits: 3, maximumFractionDigits: 3 }) ?? "—",
      s.interval
        ? (s.scope === "confirmation"
          ? t("一次固定检验的 95% 保守区间", "Conservative 95% fixed-test interval", "一次固定檢驗的 95% 保守區間", "단일 고정 검정의 95% 보수적 구간", "固定検定1回の保守的な95%区間")
          : t("描述区间，仅作参考", "Descriptive interval", "描述區間，僅供參考", "참고용 기술 구간", "参考用の記述区間")) + " [" + s.interval.map(n => n.toFixed(3)).join(", ") + "]"
        : t("仅展示已测数据", "Observed data only", "僅顯示實測資料", "실측 데이터만 표시", "実測値のみ")],
    [t("质量 / 耗时权重", "Quality / time weight", "品質 / 耗時權重", "품질 / 시간 가중치", "品質 / 時間の重み"),
      criteria.qualityWeight + " / " + criteria.latencyWeight,
      t("换用所需改善幅度", "Minimum gain", "換用所需改善幅度", "교체에 필요한 개선 폭", "切替に必要な改善幅") + " " + criteria.minGain],
    ...(s.quality ? [[t("新材料严格通过率", "Strict pass rates on new material", "新材料嚴格通過率", "새 자료 엄격 통과율", "新規資料の厳密合格率"),
      baseline + " " + percent(s.quality.baseline), candidate + " " + percent(s.quality.candidate),
      t("最低要求", "Minimum", "最低要求", "최소", "最低基準") + " " + percent(criteria.minimumQuality ?? 0),
      t("最大降幅", "Maximum loss", "最大降幅", "최대 하락 폭", "最大低下幅") + " " +
        format.format((criteria.maxQualityLoss ?? 0) * 100) + t(" 个百分点", " pp", " 個百分點", "%p", "ポイント")]] : []),
    ...(s.strictPasses?.plannedPerSide ? [[t("规则通过（含旧错）", "Verified rule passes including prior failures", "規則通過（含舊錯）", "규칙 통과(이전 오답 포함)", "ルール合格（過去の誤答を含む）"),
      baseline + " " + s.strictPasses.baseline + "/" + s.strictPasses.plannedPerSide,
      candidate + " " + s.strictPasses.candidate + "/" + s.strictPasses.plannedPerSide,
      t("缺答或未核实的回答保留在分母", "Missing and unverified answers stay in the denominator", "缺答或未核實的回答保留在分母", "누락 및 미확인 답변도 분모에 포함", "未回答と未確認も分母に含む")]] : []),
    [t("来源与配对", "Coverage", "來源與配對", "출처와 쌍", "出典とペア"),
      t("纳入来源", "Sources", "納入來源", "출처", "出典") + " " + s.sources,
      t("计分配对", "Pairs scored", "計分配對", "채점 쌍", "採点ペア") + " " + s.scoredPairs + "/" + s.pairs,
      t("本人评过", "Reviewed", "本人評過", "직접 검토", "自分で評価済み") + " " + s.reviewed],
    [t("旧错复测", "Prior failures", "舊錯複測", "이전 오답 재검사", "過去の誤答の再評価") + " · " + (s.regressionPairs ?? 0),
      t("通过", "Passed", "通過", "통과", "合格") + " " + (s.regressionPassed ?? 0),
      t("失败", "Failed", "失敗", "실패", "不合格") + " " + (s.regressionFailed ?? 0),
      t("待核", "Unverified", "待核", "미확인", "未確認") + " " + (s.regressionUnverified ?? 0)],
    [t("新留出双方作答", "New holdouts answered by both", "新保留題雙方作答", "양쪽 모두 답한 새 검증 문제", "両方が回答した新規検証問題"),
      (s.newHoldoutAnswered ?? 0) + "/" + (s.newHoldoutPairs ?? 0)],
    [t("逐对结果", "Pair outcomes", "逐對結果", "쌍별 결과", "ペアごとの結果"),
      t("改善", "Improved", "改善", "개선", "改善") + " " + s.improved,
      t("打平", "Tied", "平手", "동점", "同点") + " " + s.tied,
      t("退步", "Regressed", "退步", "악화", "悪化") + " " + s.regressed,
      t("双方失败", "Both failed", "雙方失敗", "모두 실패", "両方失敗") + " " + s.bothFailed,
      t("缺答", "Missing", "缺答", "누락", "未回答") + " " + s.missing],
    ...(s.rawBothRuleFailures ? [[t("原判中双方均未通过同版规则", "Both failed the same rule version", "原判中雙方均未通過同版規則", "동일한 규칙 버전에서 모두 미통과", "元の判定で同じ版のルールに両方不合格"), String(s.rawBothRuleFailures)]] : []),
  ];
  return (
    <details className="rounded-xl border border-white/10 px-3 text-sm text-slate-300">
      <summary className="cursor-pointer py-3 font-medium text-cyan-200">
        {t("评分依据、来源覆盖和统计区间", "Scoring, source coverage and interval", "評分依據、來源涵蓋與統計區間", "채점 근거, 출처 범위 및 통계 구간", "採点の根拠、出典の網羅性と統計区間")}
      </summary>
      <dl>
        {rows.map(([label, ...values]) => (
          <div key={label} className="grid gap-1 border-t border-white/10 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] sm:gap-4">
            <dt className="text-slate-400">{label}</dt>
            <dd className="font-medium tabular-nums text-slate-100">{values.join(" · ")}</dd>
          </div>
        ))}
      </dl>
      {!!s.coverageDependencies && <p className="my-2 text-amber-200">
        {t("移除其中任一来源将导致覆盖不足，不能由此断定结论会反转。涉及来源数", "Excluding any of these sources breaks coverage without proving a reversal. Sources", "移除其中任一來源將導致涵蓋不足，不能由此斷定結論會反轉。涉及來源數", "출처 하나만 제외해도 범위가 부족하지만 결론이 바뀐다는 뜻은 아닙니다. 해당 출처 수", "どれか1つを除くと網羅性が不足しますが、結論の逆転は証明できません。対象の出典数")} · {s.coverageDependencies}
      </p>}
      <p className="border-t border-white/10 py-3 text-xs leading-5">
        {t("正值表示候选更好。质量按规则或本人选择计分。耗时差除以预设的节省时间，结果限制在 ±1 以内。同一来源先取均值。", "Positive values favor the candidate. Quality uses rule grades or personal votes. The time difference is divided by the target saving and capped at ±1. Scores are averaged within sources first.", "正值表示候選較好。品質依規則或本人選擇計分。耗時差除以預設的節省時間，結果限制在 ±1 以內。同一來源先取平均值。", "양수는 후보가 낫다는 뜻입니다. 품질은 규칙 또는 직접 투표로 채점합니다. 시간 차이를 목표 절감 시간으로 나누고 ±1로 제한합니다. 같은 출처 안에서 먼저 평균을 냅니다.", "正の値は候補が優位です。品質はルールまたは自分の投票で評価します。所要時間の差を目標の短縮時間で割り、±1に制限します。同じ出典内で先に平均します。")}
      </p>
    </details>
  );
}
