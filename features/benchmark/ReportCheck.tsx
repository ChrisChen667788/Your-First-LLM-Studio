"use client";
import {useRef, useState, useEffect} from "react";
import {useInterfaceText} from "@/components/layout/LocaleProvider";
import { inspectReturnReport, type ReturnMarker } from "./return-evidence";
import type {UpgradeDetail} from "./upgrade-session";

type Result = Awaited<ReturnType<typeof inspectReturnReport>>;
function advice(t: ReturnType<typeof useInterfaceText>, state: Result) {
  switch (state) {
    case "open": return t("先打开要核对的报告。", "Open a report to check.", "先開啟要核對的報告。", "확인할 보고서를 여세요.", "確認するレポートを開いてください。");
    case "finish": return t("请完成正式比较。试跑结果不能关联。", "Finish the comparison. A pilot cannot be linked.", "請完成正式比較，試跑無法關聯。", "정식 비교를 완료하세요. 시범 결과는 연결할 수 없습니다.", "本比較を完了してください。試行は関連付けできません。");
    case "unscoped": return t("报告缺少题单系列或冻结信息，请从完整的报告开始。", "Start with a report that has a task series and a frozen plan.", "報告缺少題組系列或凍結資訊，請改用完整報告。", "문제 시리즈와 확정된 계획이 있는 보고서를 선택하세요.", "課題系列と確定済みの計画を含むレポートを選んでください。");
    case "unverified": return t("未核实两侧实测。请检查运行身份、截断、缺答或复用的缓存。", "Both runs could not be verified. Check model identity, cutoffs, missing replies and cached answers.", "未核實兩側實測。請檢查執行身分、截斷、缺答或快取。", "양쪽 실행을 확인할 수 없습니다. 모델 정보, 잘림, 누락, 캐시를 확인하세요.", "両側の実測を確認できません。モデル情報、切れた回答、欠落、キャッシュを調べてください。");
    case "eligible": return t("报告符合首次关联条件。核对记录后再决定是否保留。", "This report qualifies. Review your notes before choosing to save.", "報告符合首次關聯條件，核對記錄後再決定是否保留。", "연결 가능한 보고서입니다. 기록 확인 후 보관 여부를 결정하세요.", "関連付け可能です。記録を確認し、保存するか決めてください。");
    case "personal": return t("请保留至少一道来源和判据相同的个人任务。公开题不能替代。", "Keep at least one personal task with the same source and rules. Public tasks do not qualify.", "請保留至少一道來源和判據相同的個人任務。公開題無法替代。", "출처와 기준이 같은 개인 문제를 하나 이상 유지하세요. 공개 문제는 제외됩니다.", "出典と基準が同じ個人課題を1件以上残してください。公開問題は対象外です。");
    case "reuse": return t("这是首次报告。沿用题单，选择不同于原来两侧的新候选。", "This is the original report. Reuse its tasks and try a candidate different from both models.", "這是首次報告。沿用題組，選擇與原來兩側都不同的新候選。", "첫 보고서입니다. 문제를 재사용하고 이전 두 모델과 다른 후보를 고르세요.", "初回のレポートです。課題を引き継ぎ、前回の両モデルとは異なる候補を選んでください。");
    case "unlinked": return t("本轮从未关联。请从首次报告沿用题单，或手动记录复访。", "No linked plan. Reuse tasks from the original report or record a follow-up manually.", "尚未關聯。請從首次報告沿用題組，或手動記錄回訪。", "연결된 계획이 없습니다. 첫 보고서의 문제를 재사용하거나 수동으로 기록하세요.", "計画が未連携です。初回から課題を引き継ぐか、手動で記録してください。");
    case "reopen":
    case "different": return t("请切回从首次报告沿用题单的那次比较。", "Open the comparison started from the original report.", "請切回從首次報告沿用題組的那次比較。", "첫 보고서에서 이어서 시작한 비교를 여세요.", "初回レポートから引き継いだ比較を開いてください。");
    case "modified": return t("本次计划或实测记录已变化。请核对原始报告。", "The plan or run changed. Check the original report.", "本次計畫或實測記錄已變動，請核對原始報告。", "계획 또는 실행 기록이 바뀌었습니다. 원본을 확인하세요.", "計画または実測記録が変わりました。元のレポートを確認してください。");
    case "unchanged": return t("候选与首次任一侧制品相同。仅改名不算换模。", "Candidate matches a previous artifact. Renaming a model does not count.", "候選與首次一側製品相同。只改名不算換模。", "이전과 같은 모델 파일입니다. 이름 변경은 교체가 아닙니다.", "候補は前回と同じファイルです。名称変更だけでは切替に含めません。");
    case "disjoint": return t("两次没有可核对的共同题。核对题干、来源及判据。", "No shared task was verified. Check prompt, source and rules.", "兩次無法核對共同題，請檢查題幹、來源與判據。", "공통 문제가 없습니다. 문항, 출처와 기준을 확인하세요.", "共通課題を確認できません。設問、出典、基準を確認してください。");
    case "recheck": return t("两次记录可匹配。请重开此报告以完成本地关联。", "Runs match. Reopen the report to finish linking.", "兩次記錄相符。請重開此報告完成本機關聯。", "기록이 일치합니다. 보고서를 다시 열어 연결하세요.", "記録が一致します。レポートを開き直して関連付けてください。");
    case "legacy": return t("旧版凭据只证明两次运行。无法核实旧错和最终决定。", "Legacy receipt verifies two runs only. Coverage and final choice are unknown.", "舊版憑據只證明兩次執行，無法核實舊錯與最後決定。", "이전 증빙은 두 실행만 확인합니다. 오답과 최종 결정은 알 수 없습니다.", "旧形式で確認できるのは実行2回のみです。過去の誤答と最終判断は不明です。");
    case "missing": return t("仍有必测旧错缺少可判原答。请检查各轮缺答和截断。", "Some required failures lack scorable replies. Check each round for missing or cut-off answers.", "仍有必測舊錯缺少可評原答，請檢查各輪缺答與截斷。", "필수 오답에 채점 가능한 답변이 부족합니다. 누락과 잘림을 확인하세요.", "必須の誤答に採点可能な回答が足りません。各回の欠落と打ち切りを確認してください。");
    case "linked": return t("已匹配实测与旧错范围。可在复访中授权关联最终决定。", "Runs and required retests match. Linking your decision in the follow-up is optional.", "已核對實測與舊錯範圍，可自願關聯最終決定。", "실행과 필수 재검사를 확인했습니다. 최종 결정 연결은 선택 사항입니다.", "実測と必須の再検証を確認しました。最終判断の関連付けは任意です。");
  }
}
export function ReportCheck({detail, marker}: {detail?:UpgradeDetail | null; marker?:ReturnMarker}) {
  const ui = useInterfaceText();
  const token = useRef(0);
  const [check, set] = useState<{detail:typeof detail; marker:typeof marker; state:"pending" | Result}>();
  useEffect(() => () => { token.current++; }, [detail, marker]);
  const state = check?.detail === detail && check?.marker === marker ? check?.state : undefined;
  const inspect = async () => {
    const request = ++token.current;
    set({ detail, marker, state: "pending" });
    const result = await inspectReturnReport(detail, marker).catch(() => "unverified" as const);
    if (request === token.current) set({ detail, marker, state: result });
  };
  return <div data-report-check="" className="min-w-0 space-y-1">
    <button type="button" className="analysis-action" onClick={inspect} disabled={state === "pending"}>
      {ui("检查本报告能否关联", "Check report eligibility", "檢查本報告能否關聯", "보고서 연결 조건 확인", "レポートの関連条件を確認")}
    </button>
    <p className="text-xs leading-5" aria-live="polite" aria-busy={state==="pending"}>
      {state && state !== "pending" ? advice(ui, state) : ui("只在本机核对，不写入记录。","Local check only. Nothing is saved.","僅在本機核對，不寫入記錄。","로컬에서 확인하며 저장하지 않습니다.","この端末で確認し、記録は保存しません。")}
    </p>
  </div>;
}
