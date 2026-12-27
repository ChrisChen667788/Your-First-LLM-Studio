"use client";
import { judgementCases, pilotCalls } from "./private-judgement";
import { reportIndex } from "./report-labels";

import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";
import React, { useMemo } from "react";
import type { AgentBenchmarkSample, AgentTarget } from "@/lib/agent/types";
import type { UpgradePlan } from "./upgrade-planner";
import { buildUpgradePairs, conflictsWithPlan, observedAsRequested, outputAvailable } from "./upgrade-report";
import { reportInput, type UpgradeDetail, type UpgradeSettings } from "./upgrade-session";

type Props = {
  locale?: AppLocale;
  plan: UpgradePlan;
  settings: UpgradeSettings;
  targets?: AgentTarget[];
  detail?: UpgradeDetail;
  isEnglish: boolean;
};

const fields = {
  model: ["模型标识", "model ID", "模型標識", "모델 ID", "モデル ID"],
  context: ["实际上下文", "context window", "實際上下文", "실제 문맥 길이", "実際のコンテキスト長"],
  thinking: ["思考模式", "thinking mode", "思考模式", "추론 모드", "思考モード"],
  tokens: ["输入 token 数", "input token count", "輸入 token 數", "입력 토큰 수", "入力トークン数"],
  quantization: ["量化", "quantization", "量化", "양자화", "量子化"],
  revision: ["制品版本", "artifact revision", "製品版本", "산출물 리비전", "成果物の版"],
  adapter: ["LoRA 加载状态与校验值", "LoRA status and checksum", "LoRA 載入狀態與驗證值", "LoRA 로드 상태와 체크섬", "LoRA の読み込み状態とチェックサム"],
  mismatch: ["与计划不符或身份无法确认", "plan mismatch or unverified identity", "與計劃不符或身份無法確認", "계획 불일치 또는 식별 정보 미확인", "計画との不一致または識別情報が未確認"],
} as const;

function runtimeSummary(detail?: UpgradeDetail) {
  const stage = detail?.session.jobs.evaluation ? "evaluation" : "pilot";
  const job = detail?.session.jobs[stage];
  const log = detail?.[stage];
  if (!detail || !job || job.status === "running" || !log?.runId || log.runId !== job.runId) return null;
  const { session } = detail;
  const { plan, identities, settings } = session;
  let answers = 0;
  let verified = 0;
  let reused = 0;
  const gaps = [new Set<keyof typeof fields>(), new Set<keyof typeof fields>()];
  function count(side: number, sample: AgentBenchmarkSample | undefined, matches: boolean) {
    if (!sample || sample.dispatched === false || !outputAvailable(sample)) return;
    answers++;
    if (sample.resumedFromCheckpoint) reused++;
    const expected = identities[side];
    const ev = sample.runtimeEvidence;
    const missing: (keyof typeof fields)[] = [];
    if (!ev?.actualModel) missing.push("model");
    if (!ev?.effectiveContextWindow) missing.push("context");
    if (!ev?.effectiveThinkingMode) missing.push("thinking");
    if (!ev?.inputTokens) missing.push("tokens");
    if ((expected.quantization || settings.changeKind === "quantization") && !ev?.actualQuantization)
      missing.push("quantization");
    if ((expected.artifactRevision || settings.changeKind !== "model") && !ev?.actualArtifactRevision)
      missing.push("revision");
    if ((settings.changeKind === "lora" || expected.adapterId) &&
        (ev?.actualAdapterId === undefined || (expected.adapterId && !ev.actualAdapterDigest)))
      missing.push("adapter");
    if (missing.length) missing.forEach(key => gaps[side].add(key));
    else if (!matches || sample.outputBudgetTokens !== settings.maxTokens ||
      ev?.effectiveContextWindow !== settings.contextWindow || ev.effectiveThinkingMode !== settings.thinkingMode ||
      (settings.changeKind === "lora" && ev.actualAdapterId !== (expected.adapterId ?? null)))
      gaps[side].add("mismatch");
    else verified++;
  }

  if (stage === "pilot") {
    const tasks = judgementCases(plan);
    const size = tasks.length || 1;
    const snapshot = log.personalCaseSnapshot;
    if ((!tasks.length || snapshot) && (!snapshot || snapshot.length === size)) {
      [plan.baselineId, plan.candidateId].forEach((id, side) => {
        const groups = log.results.filter(g => g.targetId === id);
        if (groups.length !== 1 || groups[0].samples.length > size) return;
        const group = groups[0];
        for (let i = 0; i < size; i++) {
          const rows = group.samples.filter(s => s.run === i + 1);
          const sample = rows[0];
          if (rows.length !== 1 || (snapshot && (snapshot[i]?.itemId !== sample.itemId ||
              snapshot[i]?.caseId !== (tasks[i]?.caseId ?? "timing-probe") ||
              (tasks[i] && snapshot[i]?.prompt !== tasks[i].prompt)))) continue;
          count(side, sample, !!identities[side].variantKey &&
            !conflictsWithPlan({ identities, maxTokens: settings.maxTokens }, side, group, sample) &&
            group.modelIdentity?.variantKey === identities[side].variantKey && observedAsRequested(group, sample));
        }
      });
    }
  } else {
    for (const pair of buildUpgradePairs(reportInput(session, log))) {
      count(0, pair.baseline, pair.baselineVerified);
      count(1, pair.candidate, pair.candidateVerified);
    }
  }
  return { answers, verified, reused, gaps: gaps.map(row => [...row]) };
}

export function RuntimePreflight({ locale, plan, settings, targets, detail, isEnglish }: Props) {
  const t = interfaceText(locale ?? (isEnglish ? "en" : "zh-CN"));
  const summary = useMemo(() => runtimeSummary(detail), [detail]);
  const stage = detail?.session.jobs.evaluation ? "evaluation" : "pilot";
  const job = detail?.session.jobs[stage];
  const expected = stage === "pilot" ? pilotCalls(plan) : plan.totalCalls;
  const catalog = [plan.baselineId, plan.candidateId].map((id, side) => {
    const target = targets?.find(target => target.id === id);
    const frozen = detail?.session.identities[side];
    return {
      id,
      label: frozen?.requestedModel || target?.label || t("未找到", "Unavailable", "未找到", "찾을 수 없음", "見つかりません"),
      quantization: frozen?.quantization || target?.quantizationLabel,
      revision: frozen?.artifactRevision || target?.artifactRevision,
      managed: target ? target.runtimeOwnership === "user-managed" : id.startsWith("user-endpoint-"),
    };
  });
  const managed = catalog.some(row => row.managed);
  const incomplete = summary && summary.answers < expected;
  const hasGaps = summary?.gaps.some(row => row.length > 0);
  return (
    <section aria-label={t("配置核实", "Runtime checks", "設定覈實", "실행 설정 확인", "実行設定の確認")} className="min-w-0 space-y-2 rounded-xl border border-white/10 px-4 py-3 text-sm text-slate-300">
      <p className="font-medium text-slate-100" role="status">
        {job ? <>
          {stage === "pilot" ? t("试跑", "Pilot", "試跑", "시험 실행", "試行") : t("正式评测", "Evaluation", "正式評測", "본 평가", "本評価")} · {" "}
          {summary ? t(`完整回答 ${summary.answers} 份 · 已核实 ${summary.verified} 份运行配置`,
            `${summary.answers} complete answer${summary.answers === 1 ? "" : "s"} · ${summary.verified} verified against runtime details`,
            "完整回答 " + summary.answers + " 份 · 已核實 " + summary.verified + " 份執行設定",
            "완전한 답변 " + summary.answers + "건 · 설정 확인 " + summary.verified + "건",
            "完全な回答 " + summary.answers + " 件 · 設定確認済み " + summary.verified + " 件")
            : job.status === "running" ? t("等待本次回答", "Waiting for answers", "等待本次回答", "답변 대기 중", "回答待ち")
            : t("没有匹配本次运行的记录", "No matching run record", "沒有匹配本次執行的記錄", "일치하는 실행 기록 없음", "一致する実行記録なし")}
        </> : t("目录可见 · 尚未实测", "Catalog listed · No inference yet", "目錄可見 · 尚未實測", "목록에 등록됨 · 아직 실행하지 않음", "一覧に登録済み · 未実行")}
      </p>
      {!job && plan.input?.judgement && <p>{t(
        `先试评 ${expected} 次，再正式调用 ${plan.totalCalls} 次。两次运行分别确认。`,
        `Confirm the pilot (${expected} calls) and evaluation (${plan.totalCalls} calls) separately.`,
        `先試評 ${expected} 次，再正式呼叫 ${plan.totalCalls} 次。兩次執行分別確認。`,
        `예비 평가 ${expected}회와 본 평가 ${plan.totalCalls}회를 각각 확인하세요.`,
        `試行 ${expected} 回、本評価 ${plan.totalCalls} 回の実行を個別に確認します。`,
      )}</p>}
      {!job && !plan.input?.judgement && <p>{t("可先试跑内置题，额外调用 2 次。正式评测计划调用 " + plan.totalCalls + " 次，确认后才发送。",
        `An optional pilot uses a built-in task (2 extra calls). The evaluation plans ${plan.totalCalls} calls. Each run starts only on confirmation.`,
        "可先試跑內建題，額外呼叫 2 次。正式評測計畫呼叫 " + plan.totalCalls + " 次，確認後才傳送。",
        "시험 실행 시 기본 문제로 2회 추가 호출합니다. 본 평가는 " + plan.totalCalls + "회이며 확인 후에만 전송합니다.",
        "試行には組み込み問題で追加の呼び出しが2回あります。本評価は " + plan.totalCalls + " 回で、確認後にのみ送信します。")}</p>}
      {!!summary?.reused && <p>{t(`其中 ${summary.reused} 份来自已核实的断点，不增加推理次数。`,
        `Includes ${summary.reused} reused from a checkpoint, with no additional requests.`,
        "包含 " + summary.reused + " 份已驗證的斷點答卷，無需額外推論。",
        "확인된 체크포인트 답변 " + summary.reused + "건 포함, 추가 호출 없음",
        "確認済みのチェックポイントから " + summary.reused + " 件再利用し、追加呼び出しはありません。")}</p>}
      {incomplete && <p className="text-amber-200">{t(`计划 ${expected} 份。检查遗漏、失败或截断的回答。`,
        `Expected ${expected} answers. Check for missing, failed or truncated calls.`,
        "預計 " + expected + " 份。檢查缺答、失敗或截斷的回答。",
        "예상 답변 " + expected + "건입니다. 누락, 실패 또는 잘린 답변을 확인하세요.",
        "予定は " + expected + " 件です。未回答、失敗、途中で切れた回答を確認してください。")}</p>}
      {summary?.gaps.map((row, i) => row.length > 0 && (
        <p key={i} className="text-amber-200">
          {i ? t("候选", "Candidate", "候選", "후보", "候補") : t("当前", "Baseline", "當前", "현재", "現行")} · {t("仍需核实", "Check", "仍需覈實", "확인 필요", "要確認")} · {row.map(key => fields[key][reportIndex(locale, isEnglish)]).join(t("、", ", ", "、", ", ", "、"))}
        </p>
      ))}
      {!job && <p>{t("待实测 · 实际模型、输入 token 数、上下文和思考模式。", "Check at run time · Model ID, input token count, context window and thinking mode.", "待實測 · 實際模型、輸入 token 數、上下文和思考模式。", "실행 시 모델 ID, 입력 토큰 수, 문맥 길이와 추론 모드를 확인합니다.", "実行時にモデル ID、入力トークン数、コンテキスト長、思考モードを確認します。")}</p>}
      {(!job || hasGaps) && <p>{t("关键字段缺失或不符时仍可查看回答，无法做严格对照。", "Missing or conflicting fields limit strict comparisons. Answers remain available.", "關鍵字段缺失或不符時仍可檢視回答，無法做嚴格對照。", "핵심 필드가 누락되거나 다르면 답변은 볼 수 있으나 엄격한 비교는 어렵습니다.", "重要な項目の不足や不一致があると厳密な比較ができません。回答は確認できます。")}</p>}
      {managed && <p>{t("兼容接口不提供模板摘要、LoRA 校验值和峰值内存。请在服务端核对上下文与思考模式。", "This connector cannot report the template hash, LoRA checksum or peak memory. Check context and thinking mode on the server.", "兼容接口不提供模板摘要、LoRA 驗證值和峰值記憶體。請在伺服器端核對上下文與思考模式。", "호환 API는 템플릿 해시, LoRA 체크섬 및 최대 메모리를 제공하지 않습니다. 서버에서 문맥 길이와 추론 모드를 확인하세요.", "互換 API はテンプレートのハッシュ、LoRA チェックサム、ピークメモリを返しません。サーバーでコンテキスト長と思考モードを確認してください。")}</p>}
      {settings.changeKind !== "model" && <p>{settings.changeKind === "quantization"
        ? t("判断量化影响还需核实相同基座、不同量化和制品版本。", "To isolate quantization, verify a shared base and distinct quantizations and revisions.", "判斷量化影響還需覈實相同基座、不同量化和製品版本。", "양자화 효과를 구분하려면 기반 모델이 같고 양자화와 산출물 버전이 다른지 확인하세요.", "量子化の影響を判断するには、同じベースモデルで異なる量子化と成果物の版を確認してください。")
        : t("判断 LoRA 影响还需核实同一基座、实际适配器和模板。", "To isolate LoRA, verify the same base, the loaded adapters and the template.", "判斷 LoRA 影響還需覈實同一基座、實際適配器和模板。", "LoRA 효과를 구분하려면 동일 기반 모델, 실제 어댑터와 템플릿을 확인하세요.", "LoRA の影響を判断するには、同じベースモデルと実際のアダプター、テンプレートを確認してください。")}</p>}
      <details>
        <summary className="cursor-pointer text-cyan-200">{t("已知配置与请求参数", "Catalog and requested settings", "已知設定與請求參數", "등록한 설정 및 요청 매개변수", "登録設定と要求パラメーター")}</summary>
        {catalog.map((row, i) => <p className="mt-2 break-all" key={row.id}>
          {i ? t("候选", "Candidate", "候選", "후보", "候補") : t("当前", "Baseline", "當前", "현재", "現行")} · <bdi>{row.label}</bdi>
          {row.quantization && <> · {row.quantization}</>}
          {row.revision && <> · {row.revision.slice(0, 12)}</>}
        </p>)}
        <p className="mt-2">{t("计划上下文", "Planned context", "計劃上下文", "계획한 문맥 길이", "予定コンテキスト長")} {settings.contextWindow} · {t("输出上限", "Output limit", "輸出上限", "출력 상한", "出力上限")} {settings.maxTokens} · {" "}
          {settings.thinkingMode === "thinking" ? t("思考", "Thinking", "思考", "추론", "思考") : t("标准", "Standard", "標準", "표준", "標準")}</p>
        <p className="mt-2 text-xs text-slate-400">{t("目录与计划无法证明实际加载情况。配置核实按每份回答统计，换模建议见正式报告。", "Catalog settings do not prove what ran. Checks apply to individual answers. See the evaluation report for the decision.", "目錄與計劃無法證明實際載入情況。設定覈實按每份回答統計，換模建議見正式報告。", "등록한 설정만으로 실제 로드 상태를 알 수 없습니다. 답변별로 설정을 확인합니다. 교체 제안은 평가 보고서를 확인하세요.", "登録設定では実際の読み込み状態を証明できません。回答ごとに設定を照合します。切替の提案は評価レポートをご確認ください。")}</p>
      </details>
    </section>
  );
}
