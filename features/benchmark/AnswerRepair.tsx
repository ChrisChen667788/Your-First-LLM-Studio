"use client";

import type { AppLocale } from "@/lib/i18n";
import { interfaceText } from "@/components/layout/workspace-routes";
import React, { createContext, useContext, useState } from "react";
import Link from "next/link";
import { repairStep, replayAnswer, requestOrdinal, savedTask } from "./answer-repair";
import { previewMaterialDigests } from "./upgrade-planner";
import { sides, type UpgradeSide } from "./upgrade-accounting";
import type { UpgradePair, UpgradeReportInput } from "./upgrade-report";
import { UserManagedEndpointControl } from "./UserManagedEndpointControl";

const link = "text-left text-cyan-200 underline underline-offset-4 hover:text-white disabled:text-slate-400";

// Navigation only. The existing recovery controls retain responsibility for
// confirmation, environment checks and the exact run ID submitted to the server.
export const RepairContext = createContext<{
  project?: string;
  busy: boolean;
  planCalls: number;
  retryCount: number;
  showRetry?: () => void;
  showResume?: () => void;
  showCriteria: () => void;
  editDraft?: () => void;
} | null>(null);

export function showControl(element: HTMLElement | null) {
  if (!element) return;
  if (element instanceof HTMLDetailsElement) element.open = true;
  const focus = element.querySelector("summary") ?? element;
  focus.focus({ preventScroll: true });
  focus.scrollIntoView({ block: "center" });
}

type Props = { locale?: AppLocale; input: UpgradeReportInput; pair: UpgradePair; en: boolean };

export function SampleTrace({ locale, input, pair, en }: Props) {
  const t = interfaceText(locale ?? (en ? "en" : "zh-CN"));
  const project = useContext(RepairContext)?.project;
  const task = savedTask(input, pair);
  const [digest, setDigest] = useState<string>();
  const dash = t("未核实", "Unknown", "未覈實", "미확인", "未確認");
  const rule = task?.snapshot.jsonRule;
  return <details className="my-2 break-all text-xs leading-5 text-slate-300" onToggle={e => {
    if (!e.currentTarget.open || !project || !task || task.snapshot.choiceRule || digest) return;
    // Match project exposure hashing. Never include the private digest in diagnostic exports.
    void previewMaterialDigests(project, [task.snapshot]).then(hashes =>
      setDigest(hashes[0].materialDigest)).catch(() => setDigest("—"));
  }}>
    <summary className="cursor-pointer text-cyan-200">{t("题键、修订与尝试记录", "Item key, revision and attempts", "題鍵、修訂與嘗試記錄", "문제 키, 리비전 및 시도 기록", "問題キー、リビジョンと試行履歴")}</summary>
    <p>{t("题键", "Item key", "題鍵", "문제 키", "問題キー")} <bdi>{task?.snapshot.choiceRule?.itemKey ?? task?.snapshot.itemId ?? dash}</bdi>
      {" · "}{t("轮次", "Round", "輪次", "회차", "回")} {pair.round} · {t("运行", "Run", "執行", "실행", "実行")} <bdi>{input.log.runId ?? input.log.id}</bdi></p>
    <p>{task?.snapshot.choiceRule ? <>
      {t("题库修订", "Dataset revision", "題庫修訂", "문제 은행 리비전", "問題集のリビジョン")} <bdi>{task.shard?.revision ?? dash}</bdi>
    </> : <>{t("项目内题面摘要", "Project task digest", "項目內題面摘要", "프로젝트 내 문제 해시", "プロジェクト内の問題文ハッシュ")} · SHA-256 <bdi>{digest ?? (project && task ? "…" : dash)}</bdi></>}
      {" · "}{t("规则", "Rule", "規則", "규칙", "ルール")} {task?.snapshot.choiceRule?.version ?? (rule ? "JSON v" + rule.version : pair.preference ? t("人工", "Human", "人工", "수동", "手動") : dash)}</p>
    {sides.map((side, i) => {
      const sample = pair[side];
      const grader = sample?.evaluation;
      return <p key={side}>
        {i ? t("候选", "Candidate", "候選", "후보", "候補") : t("当前", "Baseline", "當前", "현재", "現行")} · {t("尝试", "Attempt", "嘗試", "시도", "試行")} {requestOrdinal(sample) ?? "—"}
        {sample?.resumedFromCheckpoint && t("（复用）", " (reused)", "（復用）", "(재사용)", "（再利用）")}
        {" · "}{t("判分器", "Grader", "判分器", "채점기", "採点器")} <bdi>{grader ? grader.evaluatorId + " v" + grader.evaluatorVersion : "—"}</bdi>
      </p>;
    })}
    <p>{t("尝试按该侧本轮的实际派发计。缺少记录时显示 —。", "Attempts count dispatches for this model and round. A dash indicates no verified attempt.", "嘗試按該側本輪的實際派發計。缺少記錄時顯示 —。", "해당 모델과 회차에 실제로 보낸 요청을 셉니다. 기록이 없으면 —로 표시합니다.", "対象モデルにその回で実際に送信した回数を数えます。記録がない場合は — と表示します。")}</p>
  </details>;
}

export function AnswerRepair({ locale, input, pair, side, hardFailure, en, showEvidence }: Props & {
  side: UpgradeSide; hardFailure: boolean; showEvidence: () => void;
}) {
  const controls = useContext(RepairContext);
  const [replay, setReplay] = useState<ReturnType<typeof replayAnswer> | null>(null);
  const t = interfaceText(locale ?? (en ? "en" : "zh-CN"));
  const step = repairStep(pair, side, hardFailure);
  if (!step || step === "review") return null;
  const target = side === "baseline" ? input.baselineId : input.candidateId;
  const sample = pair[side];
  const check = <button className={link} type="button" onClick={showEvidence}>
    {t("核对本题的运行配置", "Check runtime evidence for this task", "核對本題的執行設定", "이 문제의 실행 설정 확인", "この問題の実行設定を確認")}
  </button>;
  const settings = controls?.editDraft ? <button className={link} type="button" disabled={controls.busy} onClick={controls.editDraft}>
    {t("沿用题单调整设置", "Adjust settings in a new draft", "沿用題單調整設定", "문제 목록을 유지하고 설정 변경", "問題リストを引き継いで設定を変更")}
  </button> : check;
  const resume = controls?.showResume ? <button className={link} type="button" disabled={controls.busy} onClick={controls.showResume}>
    {t("检查恢复范围，最多 " + controls.planCalls + " 次调用", "Review recovery · up to " + controls.planCalls + " calls", "檢查復原範圍，最多 " + controls.planCalls + " 次呼叫", "복구 범위 확인 · 최대 호출 " + controls.planCalls + "회", "復元範囲を確認 · 最大 " + controls.planCalls + "回")}
  </button> : settings;
  const retry = controls?.showRetry ? <button className={link} type="button" disabled={controls.busy} onClick={controls.showRetry}>
    {t("核对全卷 " + controls.retryCount + " 次失败请求", "Review failed requests for this run · " + controls.retryCount, "核對全卷失敗請求 · " + controls.retryCount, "전체 실패 요청 확인 · " + controls.retryCount, "全体の失敗したリクエストを確認 · " + controls.retryCount)}
  </button> : resume;

  function action() {
    switch (step) {
      case "replay":
        return <>
          <button className={link} type="button" onClick={() => setReplay(replayAnswer(input, pair, side))}>
            {t("重判这份原答 · 0 次推理", "Rescore this answer · 0 calls", "重判這份原答 · 0 次推理", "원본 답변 재채점 · 추론 0회", "元の回答を再採点 · 推論0回")}
          </button>
          {replay !== null && <div role="status">
            {!replay ? t("缺少对应的题目、规则或完整原答，无法重判。", "Cannot match a saved task, rule and complete answer.", "缺少對應的題目、規則或完整原答，無法重判。", "문제, 규칙 또는 전체 답변이 없어 재채점할 수 없습니다.", "問題、ルール、完全な回答のいずれかがなく再採点できません。") :
              <>
                <p>{replay.passed == null ? t("待人工核实", "Manual check required", "待人工覈實", "직접 확인 필요", "手動確認が必要") : replay.passed ? t("重判通过", "Passed on replay", "重判通過", "재채점 통과", "再採点で合格") : t("重判未通过", "Failed on replay", "重判未通過", "재채점 미통과", "再採点で不合格")}
                  {" · "}{replay.grader} v{replay.version}
                  {replay.sameGrade === false && t(" · 与原判不同", " · Grade changed", " · 與原判不同", " · 기존 판정과 다름", " · 元の判定と異なる")}
                  {!replay.sameVersion && t(" · 判分版本或配置不同", " · Grader version or configuration changed", " · 判分版本或設定不同", " · 채점 버전 또는 설정 다름", " · 採点の版または設定が異なる")}
                </p>
                {(!replay.sameGrade || !replay.sameVersion) && replay.checks?.map((c, i) => <p key={i} className="break-words"><bdi>{c.differencePath || c.key || c.kind}</bdi>
                  {" · "}{t("预期", "Expected", "預期", "예상", "期待値")} <bdi>{c.expected}</bdi> · {t("实际", "Actual", "實際", "실제", "実際")} <bdi>{c.actual ?? t("缺失", "Missing", "缺失", "누락", "不足")}</bdi></p>)}
                <p>{t("按保存的规则在本机复算，原判与建议保持不变。", "Local replay uses the saved rule and leaves the report unchanged.", "按儲存的規則在本機復算，原判與建議保持不變。", "저장한 규칙으로 이 기기에서 다시 계산합니다. 원래 판정과 제안은 유지됩니다.", "保存したルールで端末上で再計算します。元の判定と提案は保持します。")}</p>
              </>}
          </div>}
        </>;
      case "retry":
        return <><p>{t("先确认服务端已停止处理上次请求。核对后再决定是否补测。", "Confirm the previous request has ended on the server before retrying.", "先確認伺服器端已停止處理上次請求。核對後再決定是否補測。", "서버에서 이전 요청 처리가 끝났는지 확인한 뒤 추가 평가를 결정하세요.", "前のリクエストの処理がサーバーで終了したことを確認し、追加評価を検討してください。")}</p>{retry}</>;
      case "reconnect":
        return <>
          <p>{t("先检查服务和已加载的模型。恢复连接后再补测。", "Check the service and loaded model before retrying.", "先檢查服務和已載入的模型。復原連線後再補測。", "서비스와 불러온 모델을 확인하세요. 연결이 복구되면 추가 평가하세요.", "サービスと読み込んだモデルを確認し、接続復旧後に追加評価してください。")}</p>
          {target.startsWith("user-endpoint-") ? <UserManagedEndpointControl isEnglish={en} /> :
            <Link className={link} href="/models" target="_blank" rel="noreferrer">{t("打开模型管理", "Open models", "打開模型管理", "모델 관리 열기", "モデル管理を開く")}</Link>}
          <div>{retry}</div>
        </>;
      case "resume":
        return <><p>{t("这次没有发送，单独重试失败请求不会补上此题。", "This task was never sent. Retrying failed requests will skip it.", "這次沒有發送，單獨重試失敗請求不會補上此題。", "전송되지 않았습니다. 실패한 요청만 재시도하면 이 문제는 포함되지 않습니다.", "未送信です。失敗したリクエストだけの再試行には含まれません。")}</p>{resume}</>;
      case "memory":
        return <><p>{t("释放内存后可补测。换用更小的模型或缩短上下文需要另建方案。", "Free memory before retrying. Changing model or context requires a new plan.", "釋放記憶體後可補測。換用更小的模型或縮短上下文需要另建方案。", "메모리를 확보한 뒤 추가 평가하세요. 더 작은 모델이나 짧은 문맥을 쓰려면 새 계획이 필요합니다.", "メモリを解放してから追加評価します。小さなモデルや短いコンテキストには新しい計画が必要です。")}</p>{retry}</>;
      case "incomplete":
        return <>
          <p>{sample?.runtimeEvidence?.inputTruncated
            ? t("输入被截断。扩大上下文，或在新题单中缩短材料。", "Input clipped. Increase the context window or shorten the task in a new draft.", "輸入被截斷。擴大上下文，或在新題單中縮短材料。", "입력이 잘렸습니다. 문맥 길이를 늘리거나 새 문제 목록에서 자료를 줄이세요.", "入力が切れました。コンテキストを広げるか、新しい問題リストで資料を短くしてください。")
            : sample?.outputTruncated ? t("只保存了部分原答。请先核对原始记录。", "The saved copy is incomplete. Check the original record.", "只儲存了部分原答。請先核對原始記錄。", "원본 답변 일부만 저장되었습니다. 원래 기록을 먼저 확인하세요.", "回答の一部のみ保存されています。元の記録を確認してください。")
              : t("输出不完整。核对输出上限与剩余上下文后重新评测。", "Output incomplete. Check the output limit and remaining context before rerunning.", "輸出不完整。核對輸出上限與剩餘上下文後重新評測。", "출력이 불완전합니다. 출력 상한과 남은 문맥을 확인하고 다시 평가하세요.", "出力が不完全です。出力上限と残りのコンテキストを確認し再評価してください。")}</p>
          {settings}
        </>;
      case "inspect":
        return <><p>{t("先核对服务端是否收到请求。缺记录时不能假定发送失败。", "Check whether the server received this request. Delivery is unknown.", "先核對伺服器端是否收到請求。缺記錄時不能假定發送失敗。", "서버의 요청 수신 여부를 확인하세요. 기록이 없어도 전송 실패로 단정할 수 없습니다.", "サーバーの受信状況を確認してください。記録がなくても送信失敗とは限りません。")}</p>{check}
          {controls?.showResume && <div>{resume}</div>}</>;
      case "manual":
        return <><p>{t("请人工核对原值。超长整数应改用字符串规则，再另建方案。", "Check the original value manually. Use a string rule for long IDs in a new plan.", "請人工核對原值。超長整數應改用字元串規則，再另建方案。", "원래 값을 직접 확인하세요. 매우 긴 정수는 문자열 규칙으로 바꿔 새 계획을 만드세요.", "元の値を直接確認してください。桁数の多い整数は文字列ルールに変えて新しい計画を作成します。")}</p>{settings}</>;
      case "criteria":
        return <><p>{t("这份回答触发了场景限制，请核对原来的判定条件。", "This answer breached a scenario limit. Review the criteria.", "這份回答觸發了場景限制，請核對原來的判定條件。", "시나리오 제한에 걸렸습니다. 원래 판정 조건을 확인하세요.", "場面の制限に該当しました。元の判定条件を確認してください。")}</p>
          {controls && <button type="button" className={link} onClick={controls.showCriteria}>{t("查看判定条件", "Review criteria", "檢視判定條件", "판정 조건 보기", "判定条件を表示")}</button>}</>;
      default:
        return <><p>{t("请核对原题、模型和运行回执。缺项不能通过重判补齐。", "Check the task and runtime record. Rescoring cannot verify missing evidence.", "請核對原題、模型和執行回執。缺項不能通過重判補齊。", "원래 문제, 모델과 실행 기록을 확인하세요. 누락 항목은 재채점으로 복구할 수 없습니다.", "元の問題、モデル、実行記録を確認してください。不足項目は再採点では補えません。")}</p>{check}</>;
    }
  }
  return <div className="space-y-1 break-words border-t border-white/10 pt-2 text-sm text-slate-300">{action()}</div>;
}
