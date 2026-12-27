import React, { useContext, useMemo, useState } from "react";
import { interfaceText } from "@/components/layout/workspace-routes";
import { type ReviewProps, CountPreview } from "./ArchiveReviewControls";
import { showControl, RepairContext } from "./AnswerRepair";
import { regressionRequest } from "./UpgradeRegressionControl";
import { sameUpgradeScope, type RegressionEntry } from "./upgrade-regression-types";
import {
  type StabilityFilter,
  stabilityTasks,
  filterStability,
  stabilityCounts,
  type StabilityTask,
} from "./stability-review";
import { retestMatches, retestCommand } from "./stability-retest";
import { StabilityTotals } from "./StabilityFeedback";
import type { UpgradeSession } from "./upgrade-session";
import { sides } from "./upgrade-accounting";
import styles from "./AnswerContract.module.css";
import local from "./ArchiveReview.module.css";

type Copy = [string, string, string, string, string];
const labels: Record<
  StabilityFilter | "same" | "reused" | "unsent" | "invalid" | "fresh" | "pass" | "wrong" | "unverified",
  Copy
> = {
  all: ["全部任务", "All tasks", "全部任務", "전체 과제", "すべての課題"],
  failed: ["有失败", "Failures", "有失敗", "실패 포함", "失敗あり"],
  flip: ["判分翻转", "Grade flip", "判分翻轉", "판정 반전", "判定逆転"],
  again: ["旧错再现", "Failed again", "舊錯重現", "재실패", "再失敗"],
  keyOrder: ["仅 JSON 键序变化", "JSON order only", "僅 JSON 鍵序變化", "JSON 키 순서만 변경", "JSON キー順のみ変更"],
  text: ["正文变化", "Text changed", "正文變化", "본문 변경", "本文変化"],
  paused: ["暂停对比", "Comparison paused", "暫停對照", "비교 보류", "比較保留"],
  insufficient: [
    "新答卷不足两次",
    "Fewer than two fresh answers",
    "新答卷不足兩次",
    "새 답변 2회 미만",
    "新規回答が2件未満",
  ],
  missing: ["记录不全", "Incomplete record", "記錄不全", "기록 누락", "記録不足"],
  same: ["正文相同", "Same text", "正文相同", "본문 동일", "本文同一"],
  reused: ["复用", "Reused", "復用", "재사용", "再利用"],
  unsent: ["未发出", "Unsent", "未送出", "미전송", "未送信"],
  invalid: ["无效答卷", "Invalid answer", "無效答卷", "무효 응답", "無効な回答"],
  fresh: ["新答卷", "Fresh", "新答卷", "새 답변", "新規"],
  pass: ["通过", "Pass", "通過", "통과", "合格"],
  wrong: ["判错", "Wrong", "判錯", "오답", "不正解"],
  unverified: ["无法核实判分", "Unverified grade", "無法核實評分", "미확인 판정", "採点未確認"],
};
const views: StabilityFilter[] = [
  "all",
  "failed",
  "again",
  "flip",
  "text",
  "keyOrder",
  "paused",
  "insufficient",
  "missing",
];

export default function StabilityReview({
  items,
  locale,
  inspect,
  session,
}: { session?: UpgradeSession } & ReviewProps) {
  const t = interfaceText(locale);
  const repair = useContext(RepairContext);
  const tasks = useMemo(() => stabilityTasks(items), [items]);
  const counts = useMemo(() => stabilityCounts(tasks), [tasks]);
  const [view, setView] = useState<StabilityFilter>("all");
  const [page, setPage] = useState(1);
  const matches = useMemo(() => filterStability(tasks, view), [tasks, view]);
  const maxPage = Math.max(1, Math.ceil(matches.length / 4));
  const current = Math.min(page, maxPage);
  const [records, setRecords] = useState<RegressionEntry[]>();
  const [state, setState] = useState<"busy" | "error" | "done" | "idle">("idle");
  const scene = items[0]?.pair.scenario;
  const scope = session?.plan.input.pack.scope;
  const catalog = useMemo(
    () => (session && records ? retestMatches(session, scene, records) : undefined),
    [records, scene, session],
  );
  const editable = !!(scope && session?.plan.manifestDigest && session.jobs.evaluation?.status === "completed");
  const busy = state === "busy" || !!repair?.busy;
  async function update(task?: StabilityTask) {
    if (!editable || !session || busy) return;
    setState("busy");
    try {
      const command = task && records ? retestCommand(session, task, records, t(...labels.flip)) : undefined;
      if (task && !command) throw new Error();
      const saved = command && (await regressionRequest(command));
      if (
        command?.action === "benchmark" &&
        (!saved?.id || saved.inferredCalls !== 0 || !sameUpgradeScope(scope, saved.scope))
      )
        throw new Error();
      const data = command?.action === "active" ? saved : await regressionRequest();
      if (!Array.isArray(data?.regressions)) throw new Error();
      const next: RegressionEntry[] = data.regressions.filter(
        (row: RegressionEntry) => sameUpgradeScope(scope, row.scope) && row.item.scenario === scene,
      );
      const checked = retestMatches(session, scene, next);
      if (task && checked.map.get(task.caseId)?.active !== (command?.action === "active" ? command.active : true))
        throw new Error();
      setRecords(next);
      setState(task ? "done" : "idle");
    } catch {
      setRecords(undefined);
      setState("error");
    }
  }
  return (
    <div className={styles.body} data-stability-review>
      <p>
        {t(
          "同一侧至少两次新答卷才比较正文。只用已核实判分判断翻转，复用和此前重试不计。结果变化无法单独证明原因。",
          "Text comparison needs two fresh answers per side. Only verified grades can flip. Reused answers and prior attempts are excluded. Differences alone cannot establish a cause.",
          "同側至少兩次新答卷才比較正文。僅用已核實評分判斷翻轉，復用與先前重試不計。結果變化無法單獨證明原因。",
          "한쪽에 새 답변이 2개 이상일 때 본문을 비교합니다. 검증된 판정만 반전에 포함하고 재사용과 이전 시도는 제외합니다. 원인은 확정할 수 없습니다.",
          "各側の新規回答が2件以上で本文を比較します。判定逆転は確認済み採点のみ。再利用と過去の試行は除きます。差だけで原因は特定できません。",
        )}
      </p>
      <StabilityTotals locale={locale} counts={counts} />
      <div className={styles.flex}>
        <a
          href="#sampling-review"
          className="analysis-action"
          data-stability-settings
          onClick={(event) => {
            const target = document.getElementById("sampling-review");
            if (!target) {
              event.preventDefault();
              window.location.assign("/benchmarks/upgrade#sampling-review");
              return;
            }
            if (location.hash === "#sampling-review") {
              event.preventDefault();
              showControl(target);
            }
          }}
        >
          {t("核对生成参数", "Check generation settings", "核對生成參數", "생성 설정 확인", "生成設定を確認")}
        </a>
        {editable && (
          <button
            type="button"
            className="analysis-action"
            data-load-retests
            disabled={busy}
            onClick={() => void update()}
          >
            {t("读取复测清单", "Check retest list", "讀取複測清單", "재평가 목록 확인", "再評価一覧を確認")}
          </button>
        )}
        {repair?.editDraft && (
          <button
            type="button"
            className="analysis-action"
            data-stability-draft
            disabled={busy}
            onClick={repair.editDraft}
          >
            {t(
              "用原题单新建比较",
              "New comparison with this task pack",
              "用原題單建立比較",
              "기존 문제로 새 비교",
              "元の課題で新しく比較",
            )}
          </button>
        )}
      </div>
      {catalog && (
        <p>
          {t(
            "复测选择用于同项目、同系列和场景。停用会保留历史。更换制品请新建比较。",
            "Retests apply to this project, series and scenario. Disabling keeps history. Start a new comparison for a different artifact.",
            "複測選擇用於同專案、同系列與情境。停用會保留歷史。更換製品請建立新比較。",
            "같은 프로젝트, 시리즈, 시나리오에 적용됩니다. 해제해도 기록은 남습니다. 모델 파일을 바꾸면 새 비교를 시작하세요.",
            "同じプロジェクト、系列、場面で再評価します。解除しても履歴は残ります。モデルを変更する場合は新しく比較してください。",
          )}
        </p>
      )}
      {!!catalog?.missing && (
        <p role="status" data-missing-retests>
          {t(
            "本次缺少以下数量的已启用任务。请恢复原题单并核对预算。",
            "Active tasks missing. Restore the original pack and check the budget.",
            "本次缺少已啟用任務。請還原原題單並核對預算。",
            "활성 과제가 누락되었습니다. 원래 문제와 예산을 확인하세요.",
            "有効な課題が不足しています。元の課題と予算を確認してください。",
          )}{" "}
          · {catalog.missing}
        </p>
      )}
      {state === "busy" && <p role="status">{t("核对中…", "Checking…", "核對中…", "확인 중…", "確認中…")}</p>}
      {state === "error" && (
        <p role="alert">
          {t(
            "无法确认复测状态。请重新读取清单。",
            "Retest state unconfirmed. Reload the list.",
            "無法確認複測狀態。請重新讀取清單。",
            "재평가 상태를 확인할 수 없습니다. 목록을 다시 읽으세요.",
            "再評価の状態を確認できません。一覧を再読込してください。",
          )}
        </p>
      )}
      {state === "done" && (
        <p role="status">
          {t(
            "已更新复测选择。未发送推理请求。",
            "Retest list updated. No inference requests sent.",
            "已更新複測選擇。未送出推論請求。",
            "재평가 목록을 업데이트했습니다. 추론 요청은 보내지 않았습니다.",
            "再評価の選択を更新しました。推論は実行していません。",
          )}
        </p>
      )}
      <div className={styles.filters}>
        <label>
          {t("查看任务", "Task filter", "檢視任務", "과제 필터", "課題を絞り込む")}
          <select
            data-stability-view
            value={view}
            onChange={(e) => {
              setView(e.target.value as StabilityFilter);
              setPage(1);
            }}
          >
            {views.map((key) => (
              <option key={key} value={key}>
                {t(...labels[key])}
              </option>
            ))}
          </select>
        </label>
        <div className={styles.flex}>
          <span role="status">
            {t("任务", "Tasks", "任務", "과제", "課題")} · {matches.length}
          </span>
          {maxPage > 1 && (
            <>
              <button
                className="analysis-action"
                type="button"
                disabled={current === 1}
                onClick={() => setPage(current - 1)}
              >
                {t("上一页", "Previous", "上一頁", "이전", "前へ")}
              </button>
              <span>
                {current} / {maxPage}
              </span>
              <button
                className="analysis-action"
                type="button"
                disabled={current === maxPage}
                onClick={() => setPage(current + 1)}
              >
                {t("下一页", "Next", "下一頁", "다음", "次へ")}
              </button>
            </>
          )}
        </div>
      </div>
      {matches.slice((current - 1) * 4, current * 4).map((task) => {
        const existing = catalog?.map.get(task.caseId);
        return (
          <div key={task.points[0].number} className={styles.row} data-stability-task>
            <div className={styles.flex}>
              <strong>
                {t("首条记录", "First record", "首筆記錄", "첫 기록", "最初の記録")} #{task.points[0].number}
              </strong>
              {task.again && (
                <span className="analysis-badge" data-tone="bad">
                  {t(...labels.again)}
                </span>
              )}
              {task.flip && <span className="analysis-badge">{t(...labels.flip)}</span>}
              {editable && catalog && (task.flip || existing) && !catalog.ambiguous.has(task.caseId) && (
                <button
                  type="button"
                  className="analysis-action"
                  disabled={busy}
                  data-retest-toggle
                  onClick={() => void update(task)}
                >
                  {existing?.active
                    ? t(
                        "停用此题复测，保留历史",
                        "Disable retest, keep history",
                        "停用此題複測，保留歷史",
                        "재평가 해제, 기록 유지",
                        "再評価を解除し履歴を保持",
                      )
                    : t(
                        "加入下次复测",
                        "Include in next retest",
                        "加入下次複測",
                        "다음 재평가에 포함",
                        "次回の再評価に追加",
                      )}
                </button>
              )}
            </div>
            <div className={local.rows}>
              {sides.map((side, i) => {
                const x = task[side];
                return (
                  <div key={side}>
                    <strong>
                      {i ? "B" : "A"} · {t(...labels[x.change])}
                    </strong>
                    {x.ruleChanged && (
                      <p>
                        {t(
                          "规则或轮次标识不一致",
                          "Rule or round conflict",
                          "規則或輪次識別不一致",
                          "규칙 또는 회차 불일치",
                          "ルールまたは回番号の不一致",
                        )}
                      </p>
                    )}
                    {x.conditionsChanged && (
                      <p>
                        {t(
                          "运行条件记录不同",
                          "Run settings differ",
                          "執行條件記錄不同",
                          "실행 조건 차이",
                          "実行条件に差異",
                        )}
                      </p>
                    )}
                    {x.flip && <p>{t(...labels.flip)}</p>}
                    <p>
                      {t("新答卷 / 已判分", "Fresh / scored", "新答卷 / 已評分", "새 답변 / 채점", "新規 / 採点済み")}{" "}
                      · {x.fresh} / {x.scored}
                    </p>
                  </div>
                );
              })}
            </div>
            {task.points.map((p) => (
              <div className={styles.flex} key={p.number}>
                <button type="button" className="analysis-action" data-review-jump onClick={() => inspect(p.id)}>
                  {t("查看原答", "Open answers", "查看原答", "원본 답변 보기", "元の回答")} #{p.number} ·{" "}
                  {t("轮", "Round", "輪", "회차", "回")} {p.round}
                </button>
                {sides.map((side, i) => (
                  <span key={side}>
                    <b>{i ? "B" : "A"}</b> ·{" "}
                    {t(...labels[p[side].status === "fresh" ? p[side].grade : p[side].status])}
                  </span>
                ))}
              </div>
            ))}
          </div>
        );
      })}
      <CountPreview locale={locale} counts={counts} kind="stability" />
    </div>
  );
}
