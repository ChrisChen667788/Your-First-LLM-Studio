"use client";

import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { UNASSIGNED_LEGACY_SOURCE_GROUP } from "@/lib/agent/benchmark-personal-cases";
import { useMemo, useState } from "react";
import { filterDraft, selectDraft, summarizeDraft, type DraftFilter } from "./task-review";
import type { UpgradePack } from "./upgrade-planner";
import { PrivatePreflight } from "./PrivatePreflight";
import { TaskInputError } from "./task-input";

function exportPack(pack: UpgradePack) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(pack)], { type: "application/json" }));
  const a = document.createElement("a");
  a.download = "my-local-tasks.json";
  a.href = url;
  try { a.click(); } finally { setTimeout(() => URL.revokeObjectURL(url), 10_000); }
}

export function TaskCheckPanel({ pack:initial, busy, onChoose, back }: {
  pack: UpgradePack; busy: boolean; onChoose: (pack: UpgradePack) => void; back: (edited?:UpgradePack) => void;
}) {
  const t = useInterfaceText();
  const { locale } = useLocale();
  const [filter,setFilter] = useState<DraftFilter>("all");
  const [search,setSearch] = useState("");
  const [hidden,setHidden] = useState<Set<string>>(() => new Set());
  const [page,setPage] = useState(0);
  const [show,setShow] = useState(false);
  const [failed,setFailed] = useState(false);
  const [draft,setDraft] = useState<{pack:UpgradePack;previous?:UpgradePack}>({pack:initial});
  const [pending,setPending] = useState(false);
  const {pack}=draft;
  function replace(next:UpgradePack,undo=false) {
    setDraft({pack:next,previous:undo ? undefined : pack});
    setPage(0); setShow(false); setFailed(false); setPending(false);
    setFilter("all"); setSearch("");
  }
  const pageSize = 6;
  const rows = useMemo(() => filterDraft(pack.cases, filter, search), [filter, search, pack]);
  const checked = useMemo(() => {
    try { return { pack: selectDraft(pack, hidden, locale) }; }
    catch (error) { return { error: error instanceof TaskInputError ? error.message : t("请检查选择。","Review your selection.","請檢查選擇。","선택을 확인하세요.","選択を確認してください。") }; }
  }, [hidden, locale, pack, t]);
  const summary = summarizeDraft(checked.pack?.cases ?? []);
  const ungrouped = t("未分组", "Ungrouped", "未分組", "그룹 없음", "未分類");
  const must = t("必过", "Required", "必過", "필수", "必須");
  const automatic = t("规则判分", "Automatic", "規則判分", "자동 채점", "自動採点");
  const human = t("人工评阅", "Manual", "人工評閱", "수동 검토", "手動評価");
  function omit(ids: string[], exclude: boolean) {
    const next = new Set(hidden);
    for (const id of ids) { if (exclude) next.add(id); else next.delete(id); }
    setHidden(next);
  }
  return <section className="analysis-pane mt-3 space-y-3" data-import-review="" aria-label={t("导入预览", "Import preview", "匯入預覽", "가져오기 미리보기", "読み込みプレビュー")}>
    <div className="analysis-head">
      <strong className="analysis-title">{t("已选", "Selected", "已選", "선택", "選択")} {pack.cases.length - hidden.size} / {pack.cases.length}</strong>
      <button type="button" className="analysis-action" onClick={()=>back(pack===initial ? undefined : pack)} disabled={busy || pending}>{t("返回编辑", "Edit draft", "返回編輯", "다시 편집", "編集に戻る")}</button>
    </div>
    {checked.pack ? <div className="analysis-note" role="status">
      {t("场景", "Scenarios", "場景", "시나리오", "場面")} {summary.scenarios} · {t("来源组", "Source groups", "來源組", "출처 그룹", "出典グループ")} {summary.groups.size} · {ungrouped} {summary.unassigned} · {must} {summary.critical} · {automatic} {summary.auto} · {human} {summary.count - summary.auto} · {t("已标记旧题", "Marked as seen", "已標記舊題", "기존 문제 표시", "既出指定")} {summary.seen}
      <p>{t(`全测一轮需 ${summary.count*2} 次调用。实际题目以抽样与预算为准。`,
      `One full round takes ${summary.count*2} calls. Sampling and budget determine what will run.`,
      `全測一輪需 ${summary.count*2} 次呼叫。實際題目以抽樣與預算為準。`,
      `전체 1회 평가에 ${summary.count*2}회 호출합니다. 실제 문제는 표본과 예산에 따라 달라집니다.`,
      `全問1周に${summary.count*2}回の呼び出しが必要です。実際の対象は抽出と予算で決まります。`)}</p>
    </div> : <p role="alert">{checked.error}</p>}
    <PrivatePreflight pack={pack} previous={draft.previous} busy={busy} pending={pending}
      onPending={setPending} onUpdate={replace} omitted={hidden} onOmit={omit} />
    <div className="flex flex-wrap gap-2">
      <input className="min-w-0 max-w-full grow basis-44 rounded-lg border border-[var(--control)] p-2" type="search" autoComplete="off"
        aria-label={t("搜索题号、题干、场景或来源", "Search ID, prompt, scenario or source", "搜尋題號、題幹、場景或來源", "번호, 문제, 시나리오 또는 출처 검색", "ID・課題・場面・出典を検索")}
        value={search} placeholder={t("搜索任务", "Search tasks", "搜尋任務", "문제 검색", "課題を検索")} onChange={e => { setPage(0); setSearch(e.target.value); }}/>
      <select className="max-w-full grow basis-36 rounded-lg border border-[var(--control)] p-2" value={filter} onChange={e => { setPage(0); setFilter(e.target.value as DraftFilter); }}
        aria-label={t("筛选任务", "Filter tasks", "篩選任務", "문제 필터", "課題の絞り込み")}>
        <option value="all">{t("全部", "All", "全部", "전체", "すべて")}</option>
        <option value="critical">{must}</option>
        <option value="unassigned">{ungrouped}</option>
        <option value="shared">{t("共享来源", "Shared source", "共享來源", "출처 공유", "同一出典")}</option>
        <option value="automatic">{automatic}</option>
        <option value="manual">{human}</option>
        <option value="seen">{t("已标记旧题", "Marked as seen", "已標記舊題", "기존 문제 표시", "既出指定")}</option>
      </select>
    </div>
    <div className="analysis-head">
      <label><input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)}/> {t("显示题干和来源", "Show prompts and sources", "顯示題幹和來源", "문제 및 출처 보기", "課題と出典を表示")}</label>
      <span role="status">{t("匹配", "Matches", "符合", "일치", "一致")} {rows.length}</span>
    </div>
    {rows.slice(page * pageSize, (page + 1) * pageSize).map(row => <label key={row.caseId} className="block border-t border-[var(--line)] pt-2">
      <input type="checkbox" disabled={busy} checked={!hidden.has(row.caseId)} onChange={e => omit([row.caseId], !e.target.checked)}/> <bdi>{row.caseId}</bdi>
      {" · "}{row.jsonRule || row.choiceRule ? automatic : human}{row.critical && " · " + must}
      {row.sourceGroupId === UNASSIGNED_LEGACY_SOURCE_GROUP && " · " + ungrouped}
      {show && <span className="mt-1 block whitespace-pre-wrap" dir="auto"><bdi>{row.scenario}</bdi> · <bdi>{row.sourceGroupId === UNASSIGNED_LEGACY_SOURCE_GROUP ? ungrouped : row.sourceGroupId}</bdi>{"\n"}{row.prompt}</span>}
    </label>)}
    {rows.length > pageSize && <div className="analysis-head">
      <button type="button" className="analysis-action" disabled={page===0} onClick={() => setPage(page-1)}>{t("上一页", "Previous", "上一頁", "이전", "前へ")}</button>
      <span aria-live="polite">{page+1} / {Math.ceil(rows.length/pageSize)}</span>
      <button type="button" className="analysis-action" disabled={(page+1)*pageSize>=rows.length} onClick={() => setPage(page+1)}>{t("下一页", "Next", "下一頁", "다음", "次へ")}</button>
    </div>}
    <div className="flex flex-wrap gap-2">
      <button type="button" className="analysis-action" disabled={busy || !rows.length} onClick={() => omit(rows.map(r=>r.caseId), true)}>{t("排除全部匹配", "Exclude all matches", "排除全部符合項目", "일치 항목 모두 제외", "一致する全件を除外")} · {rows.length}</button>
      <button type="button" className="analysis-action" disabled={busy || !hidden.size} onClick={() => setHidden(new Set())}>{t("恢复全选", "Restore all", "恢復全選", "모두 복원", "全選択に戻す")}</button>
      <button type="button" className="analysis-action" data-use-tasks="" disabled={busy || pending || !checked.pack} onClick={() => checked.pack && onChoose(checked.pack)}>{t("使用所选任务", "Use selected tasks", "使用所選任務", "선택한 문제 사용", "選択した課題を使用")}</button>
    </div>
    <details>
      <summary className="cursor-pointer text-[var(--blue)]">{t("保留一份本地副本", "Keep a local copy", "保留本機副本", "로컬 사본 보관", "ローカルにコピーを保存")}</summary>
      <p className="analysis-note">{t("包含所选题干、来源与评分规则。请勿公开私题。", "Includes selected prompts, sources and rules. Keep private tasks confidential.", "含所選題幹、來源和評分規則。請勿公開私題。", "선택한 문제, 출처, 채점 규칙이 포함됩니다. 비공개 문제를 공유하지 마세요.", "選択した課題・出典・採点ルールを含みます。非公開の内容を共有しないでください。")}</p>
      <button type="button" className="analysis-action" data-save-tasks="" disabled={busy || pending || !checked.pack} onClick={() => {
        try { if (checked.pack) exportPack(checked.pack); setFailed(false); } catch { setFailed(true); }
      }}>{t("下载所选 JSON", "Download selected JSON", "下載所選 JSON", "선택 JSON 다운로드", "選択した JSON を保存")}</button>
      {failed && <p role="alert">{t("下载失败，请检查浏览器设置。", "Download failed. Check browser settings.", "下載失敗，請檢查瀏覽器設定。", "다운로드 실패. 브라우저 설정을 확인하세요.", "保存できません。ブラウザーの設定を確認してください。")}</p>}
    </details>
  </section>;
}
