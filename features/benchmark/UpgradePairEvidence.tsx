import { explanation } from "./decision-copy";
import { loraControls } from "./lora-quality";
import React from "react";
import type { UpgradePair, UpgradeReportInput, UpgradeScenarioReport } from "./upgrade-report";

export function nextComparisonStep(scene: UpgradeScenarioReport, en = false) {
  // A verified failure is actionable even if more independent material is
  // still needed to estimate quality. A retest is not a new holdout.
  if (scene.regressionFailed) {
    return en
      ? "The candidate still fails " + scene.regressionFailed + (scene.regressionFailed === 1 ? " prior test." : " prior tests.") + " Check the original answers before switching."
      : "候选仍有 " + scene.regressionFailed + " 条旧错未通过，换用前先核对原答。";
  }
  if (scene.regressionPairs && scene.regressionPassed === scene.regressionPairs &&
      scene.verdict === "insufficient" && !scene.missing && !scene.rows.some(r => r.critical && r.delta === null) &&
      (!scene.sources || scene.gaps.some(g => g.startsWith("再补 ")))) {
    return en
      ? "All prior failures passed. Add independent tasks before deciding whether to switch."
      : "旧错均已通过。还需补充独立的新材料，才能判断是否换用。";
  }
  if (scene.verdict === "both-fail" || scene.verdict === "retain" && scene.influence === "hard")
    return en ? "Check the failed requirements in the original answers." : "先核对原答中未满足的关键要求。";
  const missing = scene.rows.find((r) => r.missing);
  if (en && missing?.missing) {
    const which = { baseline: "baseline", candidate: "candidate", both: "both models" }[missing.missing];
    return "Recover the missing answer for " + which + " in round " + missing.round + " first.";
  }
  if (en && scene.gaps.length) return "Check the missing evidence below before deciding.";
  if (en && scene.regressed)
    return "Inspect regressions and shared failures. Save relevant examples for the next comparison.";
  if (en) return scene.verdict === "replace" ? "Try the candidate here and retain a rollback option." :
    "Keep the current setup and test an independent example.";
  if (missing)
    return (
      "先补第 " +
      missing.round +
      " 轮的" +
      { baseline: "当前", candidate: "候选", both: "两侧" }[missing.missing!] +
      "答卷，再判断这道题。"
    );
  if (scene.gaps.length) return scene.gaps[0];
  if (scene.regressed)
    return "展开退步或共同失败的原答，确认要求后收进本项目错例。";
  if (scene.verdict === "replace") return "先在这个场景试用候选，保留当前配置以便回退。";
  return "保留当前配置，加入一份新的独立材料再比较。";
}

export function UpgradePairEvidence({ input, pair, isEnglish, targetRef }: {
  input: UpgradeReportInput;
  pair: UpgradePair;
  isEnglish?: boolean;
  targetRef?: React.Ref<HTMLDetailsElement>;
}) {
  const t = (zh: string, english: string) => isEnglish ? english : zh;
  const sides = (["baseline", "candidate"] as const).map((side) => {
    const sample = pair[side];
    const id = side === "baseline" ? input.baselineId : input.candidateId;
    const matches = input.log.results.filter((g) => g.targetId === id);
    const m = matches.length === 1 ? matches[0].modelIdentity : undefined;
    const ev = sample?.runtimeEvidence;
    return {
      ev,
      m,
      rows: [
        [t("模型","Model"), m?.requestedModel, ev?.actualModel],
        [t("制品引用摘要","Artifact revision"), m?.artifactRevision, ev?.actualArtifactRevision],
        [t("量化","Quantization"), m?.quantization, ev?.actualQuantization],
        [t("上下文","Context"), m?.requestedContextWindow, ev?.effectiveContextWindow],
        [t("思考模式","Thinking mode"), m?.requestedThinkingMode, ev?.effectiveThinkingMode],
        [t("输出上限","Output limit"), sample?.outputBudgetTokens, ev?.actualOutputBudget],
        [t("模板 SHA-256","Template SHA-256"), null, ev?.templateSha256],
        [t("输入长度","Input length"), ev?.submittedInputTokens, ev?.inputTokens],
        [t("权重文件摘要","Weight digest"), null, ev?.weightsSha256],
        [t("分词器摘要","Tokenizer digest"), null, ev?.tokenizerSha256],
        [t("输入序列摘要","Token sequence digest"), null, ev?.inputIdsSha256],
        [t("请求时模型状态","Model at request"), null, ev?.residency === "resident" ? t("已驻留","Resident") : ev?.residency === "cold" ? t("需加载","Cold") : null],
        [t("适配器","Adapter"), m?.adapterId, ev?.actualAdapterId === null ? t("未挂载","None") : ev?.actualAdapterId],
        [t("流来源","Stream"), null, ev?.streamSource],
      ] as const,
    };
  });
  const [a, b] = sides;
  const variable = input.changeKind === "quantization" || input.changeKind === "lora";
  const controlled =
    variable &&
    pair.sameCase &&
    !pair.problems.length &&
    pair.baselineVerified &&
    pair.candidateVerified &&
    (input.changeKind === "lora" ? !loraControls(input,[pair]).problems.length :
      a.m?.repository && a.m.repository === b.m?.repository && /@(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(a.m.repository)) &&
    a.ev?.templateSha256 && /^[a-f0-9]{64}$/i.test(a.ev.templateSha256) &&
    a.ev.templateSha256 === b.ev?.templateSha256 &&
    a.ev.actualOutputBudget &&
    a.ev.actualOutputBudget === b.ev.actualOutputBudget &&
    a.ev.runtimeFingerprint &&
    a.ev.runtimeFingerprint === b.ev.runtimeFingerprint;
  return (
    <details ref={targetRef} className="my-3 rounded-xl border border-slate-700 p-3 text-sm">
      <summary className="cursor-pointer text-cyan-200">
        {t("逐题核对配置","Check configuration")} · {pair.problems.length ? t("待核实","Unverified") : controlled ? t("单变量条件一致","Matched conditions") : t("整套配置对比","Configuration comparison")}
      </summary>
      <p className="mt-2 text-slate-300">
        {controlled
          ? t("本次回执支持按所选变量比较。","Runtime evidence supports a controlled comparison.")
          : t("仅比较这两套配置的表现。模板、推理条件或其他变量未完全锁定时，无法单独归因。","Treat results as a comparison of these configurations. Other factors may have changed.")}{" "}
        {t("思考预算未单独回传。制品引用摘要不等于完整权重校验。","Thinking budget was not reported separately. Reference hashes do not verify all weights.")}
      </p>
      {pair.problems.map((reason) => (
        <p className="text-amber-200" key={reason}>
          {explanation(reason, !!isEnglish)}
        </p>
      ))}
      <table className="mt-3 w-full table-fixed text-left text-xs">
        <thead>
          <tr>
            <th className="w-1/5">{t("核对项","Field")}</th>
            <th>{t("当前 · 请求 → 实返","Baseline · requested → observed")}</th>
            <th>{t("候选 · 请求 → 实返","Candidate · requested → observed")}</th>
          </tr>
        </thead>
        <tbody>
          {a.rows.map(([label], i) => (
            <tr key={label} className="border-t border-white/10 align-top">
              <th className="py-2">{label}</th>
              {sides.map((side, j) => {
                const [, requested, actual] = side.rows[i];
                return (
                  <td key={j} className="break-all py-2 pr-3 font-mono">
                    {requested != null && <span className="block text-slate-400">{requested} →</span>}
                    {actual ?? t("未核实","Unknown")}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
