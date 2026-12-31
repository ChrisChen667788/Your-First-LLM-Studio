"use client";

import React from "react";
import type { CauseInspection } from "./triage-cause";
import { causeCopy } from "./triage-cause-text";

export function TriageCauseRun({ locale, report }: { locale: string; report: CauseInspection }) {
  const { checks, unknown, t } = causeCopy(locale);
  const { request, engine, preview, render, edit, reply, budget } = report;
  const parallel = {
    off: t("显式关闭", "Explicitly off", "明確關閉", "명시적으로 끔", "明示的にオフ"),
    on: t("明确开启", "Explicitly on", "明確開啟", "명시적으로 켬", "明示的にオン"),
    omitted: t("未传", "Omitted", "未傳", "전달 안 됨", "未指定"), unknown,
  };
  const revision = {
    present: t("含修订原句", "Revision present verbatim", "含修訂原句", "수정 원문 포함", "修正原文あり"),
    absent: t("未见修订原句", "Exact revision absent", "未見修訂原句", "수정 원문 없음", "修正原文なし"), unknown,
  };
  const previewLabel = t("渲染预览，未执行", "Render preview only", "渲染預覽，未執行", "렌더링 미리보기만", "描画プレビューのみ");
  const versions = t("前端 / 模板", "Frontend / template", "前端 / 範本", "프런트엔드 / 템플릿", "フロントエンド / テンプレート");
  const edited = {
    before: t("编辑前", "Original", "編輯前", "편집 전", "編集前"),
    after: t("编辑后", "Edited", "編輯後", "편집 후", "編集後"),
    conflict: t("版本与原文冲突", "Version and text conflict", "版本與原文衝突", "버전과 원문 충돌", "版と原文が不一致"), unknown,
  };
  const first = {
    window: t("窗口", "Window", "視窗", "창", "ウィンドウ"),
    limit: t("生成上限", "Output cap", "生成上限", "생성 한도", "生成上限"),
    both: t("同时触及", "Both together", "同時觸及", "동시 도달", "同時に到達"),
    invalid: t("计数冲突", "Counts conflict", "計數衝突", "수치 충돌", "計数に矛盾"), unknown,
  };
  return <div className="cc-stack" data-cause-run>
    <div>
      <strong>{t("并行调用", "Parallel calls", "並行呼叫", "병렬 호출", "並列呼び出し")}</strong>
      {([request, engine] as const).map((r, i) =>
        <p key={i}>{i === 0 ? checks.request : checks.engine} · {parallel[r.parallel]} · {revision[r.revision]}</p>)}
      <small>{t("多项提议不能证明中间服务改了设置。", "Multiple proposals cannot show that a proxy changed the setting.",
        "多項提議不能證明中間服務改了設定。", "여러 제안만으로 프록시 설정 변경을 입증할 수 없습니다.", "複数の提案だけでは中継時の設定変更を証明できません。")}</small>
    </div>
    <div>
      <strong>{versions}</strong>
      {[preview, render].map((r, i) => <p key={i}>
        {i === 0 ? previewLabel : checks.render} · {r.frontend ?? "—"} / {r.template ?? "—"} · {revision[r.revision]}
      </p>)}
    </div>
    <div>
      <strong>{t("下一轮采用的版本", "Version in next request", "下一輪採用的版本", "다음 요청에서 쓴 버전", "次の入力での版")} · {edited[edit?.used ?? "unknown"]}</strong>
      {edit && <>
        <p>{edited.before} · {edit.before} · {edit.oldText || "—"}</p>
        <p>{edited.after} · {edit.after} · {edit.newText || "—"}</p>
      </>}
      <small>{t("只认明确的版本引用与原文。缓存命中和时间不能证明采用。", "Requires a version reference and matching text. Cache hits and timing are inconclusive.",
        "只認明確的版本引用與原文。快取命中和時間不能證明採用。", "버전 참조와 원문이 맞아야 합니다. 캐시 적중과 시각만으로는 알 수 없습니다.", "版の参照と原文の一致が必要です。キャッシュや時刻では判定できません。")}</small>
    </div>
    <div data-cause-budget>
      <strong>{checks.budget} · {t("可能先触及", "First possible limit", "可能先觸及", "먼저 도달할 한도", "先に達する上限")} · {first[budget?.first ?? "unknown"]}</strong>
      {budget && <>
        <p>{first.window} {budget.window ?? "—"} · {t("输入", "Input", "輸入", "입력", "入力")} {budget.input ?? "—"} · {first.limit} {budget.limit ?? "—"}</p>
        <p>{t("已生成（含思考）", "Generated (includes reasoning)", "已生成（含思考）", "생성량 (추론 포함)", "生成済み（思考を含む）")} {budget.output ?? "—"} ·
          {" "}{t("思考", "Reasoning", "思考", "추론", "思考")} {budget.reasoning ?? "—"}</p>
        <p>{t("剩余（窗口 / 生成）", "Remaining (window / output)", "剩餘（視窗 / 生成）", "잔여 (창 / 생성)", "残り（枠 / 生成）")}
          {" "}{budget.upperBound && "≤ "}{budget.contextLeft ?? "—"} / {budget.upperBound && "≤ "}{budget.limitLeft ?? "—"}</p>
      </>}
    </div>
    <div data-cause-response>
      <strong>{checks.response} · {reply ? (reply.completed ? "status = completed" :
        t("未完成", "Unfinished", "未完成", "미완료", "未完了")) : unknown}</strong>
      {!!reply?.errors.length && <p>{t("内部错误", "Inner errors", "內部錯誤", "내부 오류", "内部エラー")} · {reply.errors.join(", ")}</p>}
      {!!reply?.fragments.length && <details><summary>{t("查看答复片段", "Show reply excerpts", "查看答覆片段", "응답 일부 보기", "応答の一部を表示")}</summary>
        {reply.fragments.map((text, index) => <p key={index}>{text}</p>)}</details>}
    </div>
  </div>;
}
