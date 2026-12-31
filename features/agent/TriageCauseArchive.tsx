"use client";

import React, { useState } from "react";
import { findEvaluation, type promptfooPage, type reviewArchive } from "./triage-cause-archive";
import { causeCopy } from "./triage-cause-text";

export function TriageCauseArchive({ locale, archive, page, demo }: {
  locale: string;
  archive?: ReturnType<typeof reviewArchive>;
  page?: ReturnType<typeof promptfooPage>;
  demo: boolean;
}) {
  const { t, unknown } = causeCopy(locale);
  const { results, traces, pair, index } = archive ?? {};
  const [source, setSource] = useState(demo ? "lab" : "");
  const [evaluation, setEvaluation] = useState(demo ? "run-101" : "");
  const hit = index && source && evaluation ? findEvaluation(index, source, evaluation) : undefined;
  const match = (same?: boolean) => same === undefined ? unknown :
    same ? t("相同", "Same", "相同", "같음", "同じ") : t("不同", "Different", "不同", "다름", "異なる");
  const states = {
    outside: t("不在所选范围", "Outside selected scope", "不在所選範圍", "범위 밖", "選択範囲外"),
    unfinished: t("尚未检索完", "Search incomplete", "尚未檢索完", "검색 미완료", "検索未完了"),
    purged: t("有清理记录", "Marked as purged", "有清除紀錄", "삭제 기록 있음", "削除記録あり"),
    ambiguous: t("多个匹配项", "Multiple matches", "多個相符項目", "여러 항목 일치", "複数の一致"),
    found: t("索引位置", "Index position", "索引位置", "색인 위치", "索引位置"),
  };
  const failed = t("失败", "Failures", "失敗", "실패", "失敗");
  return <details data-cause-archive>
    <summary>{t("判分输入与失败清单", "Grader inputs and failures", "評分輸入與失敗清單", "채점 입력과 실패 목록", "採点入力と失敗一覧")}</summary>
    <div className="cc-stack">
      {traces?.map((row, i) => <div key={i}>
        <strong>{t("轨迹", "Trace", "軌跡", "경로", "軌跡")} {i + 1}</strong>
        <p>{t("已见步骤", "Visible steps", "已見步驟", "확인된 단계", "表示された手順")} · {row.visible || "—"} ·
          {" "}{t("确认省略", "Omitted", "確認省略", "누락 확인", "省略を確認")} · {row.complete ? row.omitted || "—" : unknown}</p>
        <p>{t("被遮住的失败步骤数", "Hidden failing steps", "被遮住的失敗步驟數", "숨겨진 실패 단계 수", "隠れた失敗ステップ数")} · {row.hidden}
          {row.hiddenSteps && " (#" + row.hiddenSteps + ")"} · {t("无法判断", "Unresolved", "無法判斷", "판단 불가", "判定不能")} · {row.unknown}</p>
        {row.scoreOnly && <small>{t("分值无法证明判分覆盖范围。", "A score cannot prove grader coverage.",
          "分數無法證明評分覆蓋範圍。", "점수로 채점 범위를 알 수 없습니다.", "点数だけでは採点範囲は分かりません。")}</small>}
      </div>)}
      {pair && <div>
        <p>{t("末答", "Answer", "末答", "답변", "最終回答")} · {match(pair.sameAnswer)} ·
          {" "}{t("差异步骤", "Changed steps", "差異步驟", "변경 단계", "異なる手順")} · {pair.changes || "—"}</p>
        <p>{t("判分提示", "Grader prompt", "評分提示", "채점 프롬프트", "採点指示")} · {match(pair.samePrompt)} ·
          {" "}{t("判分步骤", "Grader steps", "評分步驟", "채점 단계", "採点手順")} · {match(pair.sameSteps)}</p>
        {pair.indistinguishable && <p className="cc-notice" data-tone="warning">{t(
          "所有差异都在省略段。判分输入无法区分两例，保留原分。",
          "All differences were omitted. The grader inputs cannot distinguish the cases. Scores are unchanged.",
          "所有差異都在省略段。評分輸入無法區分兩例，保留原分。",
          "차이가 모두 빠졌습니다. 채점 입력으로 두 사례를 구분할 수 없어 기존 점수를 유지합니다.",
          "差分はすべて省略されました。採点入力では両例を区別できず、点数はそのままです。")}</p>}
      </div>}
      {results && <div data-cause-pages>
        <strong>{t("已覆盖", "Covered", "已涵蓋", "확인 범위", "確認範囲")} · {results.covered || "—"} / {results.total}</strong>
        <p>{failed} · {results.failed || "—"}</p>
        {results.next && <p>{t("请继续查缺页，从这条开始", "Check missing pages starting at row", "請繼續查缺頁，從這筆開始",
          "누락 페이지를 이 행부터 확인", "未確認ページをこの行から確認")} {results.next}</p>}
      </div>}
      {page && <div>
        <strong>{t("选定导出的文件行", "Selected export lines", "所選匯出的檔案行", "선택한 파일 행", "選択ファイルの行")} · {page.covered}</strong>
        <p>{failed} · {page.failed || "—"} {page.uncertain && " · " + unknown}</p>
        <small>{t("未确认总页数，请检查后续页。", "Total pages unknown. Check later pages.", "未確認總頁數，請檢查後續頁。",
          "전체 페이지 수를 알 수 없습니다. 다음 페이지를 확인하세요.", "総ページ数は不明です。後続ページを確認してください。")}</small>
      </div>}
      {index && <div className="cc-stack">
        <strong>{t("仅查所选索引", "Search selected index only", "僅查所選索引", "선택한 색인만 검색", "選択した索引のみ検索")} · {index.entries.length}</strong>
        <label className="cc-stack">{t("来源", "Source", "來源", "출처", "参照元")}
          <input data-cause-source autoComplete="off" maxLength={160} value={source} onChange={e => setSource(e.target.value)} />
        </label>
        <label className="cc-stack">{t("评测标识", "Evaluation ID", "評測識別碼", "평가 ID", "評価 ID")}
          <input data-cause-evaluation autoComplete="off" maxLength={160} value={evaluation} onChange={e => setEvaluation(e.target.value)} />
        </label>
        <p role="status" data-cause-index>{hit && states[hit.state]} {hit && "position" in hit && hit.position}</p>
      </div>}
    </div>
  </details>;
}
