import type { AppLocale } from "@/lib/i18n";
import { interfaceText } from "@/components/layout/workspace-routes";
import { explanation } from "./decision-copy";
import { loraControls } from "./lora-quality";
import React from "react";
import type { UpgradePair, UpgradeReportInput, UpgradeScenarioReport } from "./upgrade-report";

export function nextComparisonStep(scene: UpgradeScenarioReport, en = false, locale?: AppLocale) {
  const t = interfaceText(locale ?? (en ? "en" : "zh-CN"));
  // A verified failure is actionable even if more independent material is
  // still needed to estimate quality. A retest is not a new holdout.
  if (scene.regressionFailed) {
    const count = scene.regressionFailed;
    return t("候选仍有 " + count + " 条旧错未通过，换用前先核对原答。",
      "The candidate still fails " + count + (count === 1 ? " prior test." : " prior tests.") + " Check the original answers before switching.",
      "候選仍有 " + count + " 條舊錯未通過，換用前請先核對原答。",
      "후보가 이전 오답 " + count + "개를 통과하지 못했습니다. 교체 전에 원본 답변을 확인하세요.",
      "候補は過去の誤答 " + count + " 件で不合格です。切り替え前に元の回答を確認してください。");
  }
  if (scene.regressionPairs && scene.regressionPassed === scene.regressionPairs &&
      scene.verdict === "insufficient" && !scene.missing && !scene.rows.some(r => r.critical && r.delta === null) &&
      (!scene.sources || scene.gaps.some(g => g.startsWith("再补 ")))) {
    return t("旧错均已通过。还需补充独立的新材料，才能判断是否换用。", "All prior failures passed. Add independent tasks before deciding whether to switch.", "舊錯均已通過。還需補充獨立的新材料，才能判斷是否換用。", "이전 오답을 모두 통과했습니다. 교체를 판단하려면 독립적인 새 자료가 더 필요합니다.", "過去の誤答はすべて合格しました。切り替えの判断には独立した新しい資料が必要です。");
  }
  if (scene.verdict === "both-fail" || scene.verdict === "retain" && scene.influence === "hard")
    return t("先核对原答中未满足的关键要求。", "Check the failed requirements in the original answers.", "先核對原答中未滿足的關鍵要求。", "원본 답변에서 충족하지 못한 핵심 요구 사항을 먼저 확인하세요.", "まず元の回答で満たせなかった重要な要件を確認してください。");
  const missing = scene.rows.find((r) => r.missing);
  if (missing?.missing) {
    const which = {
      baseline: t("当前", "baseline", "目前", "현재", "現行"),
      candidate: t("候选", "candidate", "候選", "후보", "候補"),
      both: t("两侧", "both models", "兩側", "양쪽", "両モデル"),
    }[missing.missing];
    return t("先补第 " + missing.round + " 轮的" + which + "答卷，再判断这道题。",
      "Recover the missing answer for " + which + " in round " + missing.round + " first.",
      "先補第 " + missing.round + " 輪的" + which + "答卷，再判斷這道題。",
      missing.round + "회차의 " + which + " 답변을 먼저 복구하세요.",
      "まず第 " + missing.round + " 回の" + which + "の回答を復元してください。");
  }
  if (scene.gaps.length) return t(scene.gaps[0], "Check the missing evidence below before deciding.",
    "請先核對下方缺漏的資料再決定。", "아래의 누락된 자료를 확인한 뒤 결정하세요.", "下記の不足資料を確認してから判断してください。");
  if (scene.regressed) return t("展开退步或共同失败的原答，确认要求后收进本项目错例。",
    "Inspect regressions and shared failures. Save relevant examples for the next comparison.",
    "展開退步或共同失敗的原答，確認要求後收進本專案錯例。",
    "성능이 하락했거나 양쪽 모두 실패한 답변을 확인하고 다음 비교에 쓸 오답으로 저장하세요.",
    "悪化した回答や両方が失敗した回答を確認し、次回の比較用に保存してください。");
  if (scene.verdict === "replace") return t("先在这个场景试用候选，保留当前配置以便回退。",
    "Try the candidate here and retain a rollback option.", "先在這個情境試用候選，保留目前設定以便回復。",
    "이 시나리오에서 후보를 먼저 사용하고 되돌릴 수 있도록 현재 설정을 유지하세요.",
    "この場面で候補を試し、戻せるよう現行の設定を残してください。");
  return t("保留当前配置，加入一份新的独立材料再比较。", "Keep the current setup and test an independent example.",
    "保留目前設定，加入一份新的獨立材料再比較。", "현재 설정을 유지하고 독립적인 새 자료를 추가해 비교하세요.",
    "現行の設定を維持し、新しい独立した資料を加えて比較してください。");
}

export function UpgradePairEvidence({ locale, input, pair, isEnglish, targetRef }: {
  locale?: AppLocale;
  input: UpgradeReportInput;
  pair: UpgradePair;
  isEnglish?: boolean;
  targetRef?: React.Ref<HTMLDetailsElement>;
}) {
  const t = interfaceText(locale ?? (isEnglish ? "en" : "zh-CN"));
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
        [t("模型", "Model", "模型", "모델", "モデル"), m?.requestedModel, ev?.actualModel],
        [t("制品引用摘要", "Artifact revision", "製品引用摘要", "산출물 참조 해시", "成果物参照のハッシュ"), m?.artifactRevision, ev?.actualArtifactRevision],
        [t("量化", "Quantization", "量化", "양자화", "量子化"), m?.quantization, ev?.actualQuantization],
        [t("上下文", "Context", "上下文", "문맥", "コンテキスト"), m?.requestedContextWindow, ev?.effectiveContextWindow],
        [t("思考模式", "Thinking mode", "思考模式", "추론 모드", "思考モード"), m?.requestedThinkingMode, ev?.effectiveThinkingMode],
        [t("输出上限", "Output limit", "輸出上限", "출력 상한", "出力上限"), sample?.outputBudgetTokens, ev?.actualOutputBudget],
        [t("模板 SHA-256", "Template SHA-256", "模板 SHA-256", "템플릿 SHA-256", "テンプレート SHA-256"), null, ev?.templateSha256],
        [t("输入长度", "Input length", "輸入長度", "입력 길이", "入力長"), ev?.submittedInputTokens, ev?.inputTokens],
        [t("权重文件摘要", "Weight digest", "權重檔案摘要", "가중치 파일 해시", "重みファイルのハッシュ"), null, ev?.weightsSha256],
        [t("分词器摘要", "Tokenizer digest", "分詞器摘要", "토크나이저 해시", "トークナイザーのハッシュ"), null, ev?.tokenizerSha256],
        [t("输入序列摘要", "Token sequence digest", "輸入序列摘要", "입력 시퀀스 해시", "入力列のハッシュ"), null, ev?.inputIdsSha256],
        [t("请求时模型状态", "Model at request", "請求時模型狀態", "요청 시 모델 상태", "リクエスト時のモデル状態"), null, ev?.residency === "resident" ? t("已驻留", "Resident", "已駐留", "이미 로드됨", "読み込み済み") : ev?.residency === "cold" ? t("需加载", "Cold", "需載入", "로드 필요", "読み込みが必要") : null],
        [t("适配器", "Adapter", "適配器", "어댑터", "アダプター"), m?.adapterId, ev?.actualAdapterId === null ? t("未挂载", "None", "未掛載", "미적용", "未適用") : ev?.actualAdapterId],
        [t("流来源", "Stream", "流來源", "스트림 출처", "ストリームの出典"), null, ev?.streamSource],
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
        {t("逐题核对配置", "Check configuration", "逐題核對設定", "문제별 설정 확인", "問題ごとに設定を確認")} · {pair.problems.length ? t("待核实", "Unverified", "待覈實", "확인 필요", "要確認") : controlled ? t("单变量条件一致", "Matched conditions", "單變量條件一致", "단일 변수 조건 일치", "単一変数の条件が一致") : t("整套配置对比", "Configuration comparison", "整套設定對比", "전체 설정 비교", "設定全体の比較")}
      </summary>
      <p className="mt-2 text-slate-300">
        {controlled
          ? t("本次回执支持按所选变量比较。", "Runtime evidence supports a controlled comparison.", "本次回執支持按所選變量比較。", "실행 기록으로 선택한 변수의 비교가 가능합니다.", "今回の実行記録では選択した変数で比較できます。")
          : t("仅比较这两套配置的表现。模板、推理条件或其他变量未完全锁定时，无法单独归因。", "Treat results as a comparison of these configurations. Other factors may have changed.", "僅比較這兩套設定的表現。模板、推理條件或其他變量未完全鎖定時，無法單獨歸因。", "두 설정의 성능만 비교합니다. 템플릿, 추론 조건 또는 다른 변수가 고정되지 않으면 원인을 구분할 수 없습니다.", "2つの設定の性能のみ比較します。テンプレート、推論条件、他の変数が固定されていないと個別の影響は特定できません。")}{" "}
        {t("思考预算未单独回传。制品引用摘要不等于完整权重校验。", "Thinking budget was not reported separately. Reference hashes do not verify all weights.", "思考預算未單獨回傳。製品引用摘要不等於完整權重驗證。", "추론 예산이 별도로 보고되지 않았습니다. 참조 해시만으로 전체 가중치를 검증할 수 없습니다.", "思考量の上限は個別に報告されていません。参照のハッシュだけでは重み全体を検証できません。")}
      </p>
      {pair.problems.map((reason) => (
        <p className="text-amber-200" key={reason}>
          {explanation(reason, !!isEnglish, locale)}
        </p>
      ))}
      <table className="mt-3 w-full table-fixed text-left text-xs">
        <thead>
          <tr>
            <th className="w-1/5">{t("核对项", "Field", "核對項", "확인 항목", "確認項目")}</th>
            <th>{t("当前 · 请求 → 实返", "Baseline · requested → observed", "當前 · 請求 → 實返", "현재 · 요청 → 응답", "現行 · 要求 → 実際")}</th>
            <th>{t("候选 · 请求 → 实返", "Candidate · requested → observed", "候選 · 請求 → 實返", "후보 · 요청 → 응답", "候補 · 要求 → 実際")}</th>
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
                    {actual ?? t("未核实", "Unknown", "未覈實", "미확인", "未確認")}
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
