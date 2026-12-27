"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";
import type { HistoryTotals } from "./upgrade-history";
import { historyOrders, historyRoles, historyKinds, historyPhases, type ExtraFilters } from "./history-filters";
import { editPins, loadPins, PIN_KEY, PIN_LIMIT, PIN_CHANGE } from "./history-pins";

function subscribe(update: () => void) {
  const onStorage = (e: StorageEvent) => { if (e.key === null || e.key === PIN_KEY) update(); };
  window.addEventListener("storage", onStorage);
  window.addEventListener(PIN_CHANGE, update);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(PIN_CHANGE, update);
  };
}
function snapshot() {
  try { return JSON.stringify(loadPins(localStorage)); } catch { return ""; }
}

export function useHistoryPins() {
  const saved = useSyncExternalStore(subscribe, snapshot, () => "[]");
  const [fallback, setFallback] = useState<string[] | null>(null);
  const [full, setFull] = useState(false);
  const [undo, setUndo] = useState<{ before: string[]; after: string } | null>(null);
  const ids: string[] = useMemo(() => fallback ?? JSON.parse(saved || "[]"), [saved, fallback]);
  const canUndo = undo?.after === JSON.stringify(ids);

  function change(action: "add" | "remove" | "first" | "undo", selection: string[] = []) {
    // Re-read before writing to merge another tab's latest changes.
    const current = snapshot();
    const before = fallback ?? (current ? JSON.parse(current) as string[] : ids);
    if (action === "undo" && undo?.after !== JSON.stringify(before)) return;
    const next = action === "undo" ? undo?.before : editPins(before, action, selection);
    setFull(!next);
    if (!next) return;
    const after = JSON.stringify(next);
    setUndo(action === "undo" ? null : { before, after });
    if (!current || fallback) { setFallback(next); return; }
    try {
      if (next.length) localStorage.setItem(PIN_KEY, after);
      else localStorage.removeItem(PIN_KEY);
      window.dispatchEvent(new Event(PIN_CHANGE));
    } catch { setFallback(next); }
  }
  return { ids, change, full, canUndo, temporary: !saved || !!fallback };
}
type Pins = ReturnType<typeof useHistoryPins>;

export function pinCopy(locale: AppLocale) {
  const t = interfaceText(locale);
  return {
    pin: t("固定", "Pin", "固定", "고정", "固定"),
    remove: t("取消固定", "Unpin", "取消固定", "고정 해제", "固定を解除"),
    first: t("移到最前", "Move to top", "移到最前", "맨 위로", "先頭に移動"),
    show: t("查看固定项", "Show pinned", "查看固定項目", "고정 항목 보기", "固定項目を表示"),
    note: t("此浏览器只保存固定记录的编号。", "Only pinned IDs are saved in this browser.", "此瀏覽器僅儲存固定記錄的編號。", "이 브라우저에는 고정된 기록 ID만 저장됩니다.", "このブラウザーには固定した記録のIDのみ保存します。"),
  };
}

export function HistoryPin({ id, label, locale, pins }: { id: string; label: string; locale: AppLocale; pins: Pins }) {
  const copy = pinCopy(locale);
  const position = pins.ids.indexOf(id);
  return <button className="analysis-action" type="button" aria-pressed={position >= 0} aria-label={(position>=0 ? copy.remove : copy.pin) + " · " + label}
    onClick={() => pins.change(position >= 0 ? "remove" : "add", [id])}>
    {position >= 0 ? copy.remove : copy.pin}
  </button>;
}

export function PinActions({ ids, locale, pins, show, viewing }: {
  ids: string[]; locale: AppLocale; pins: Pins; show: () => void; viewing: boolean;
}) {
  const copy = pinCopy(locale);
  const t = interfaceText(locale);
  const pinned = pins.ids;
  const missing = ids.filter(id => !pinned.includes(id));
  return <div className="flex min-w-0 flex-wrap items-center gap-2">
    {!!pinned.length && <button className="analysis-action" type="button" onClick={show}>
      {copy.show} · {pinned.length}
    </button>}
    {!viewing && missing.length > 1 && <button className="analysis-action" type="button"
      onClick={() => pins.change("add", missing)}>
      {t("固定已显示的记录", "Pin displayed rows", "固定顯示的記錄", "표시된 기록 고정", "表示中の記録を固定")} · +{missing.length}
    </button>}
    {viewing && !!pinned.length && <button className="analysis-action" type="button" onClick={() => pins.change("remove", pinned)}>
      {t("取消所有固定", "Unpin all", "取消所有固定", "모두 고정 해제", "すべての固定を解除")}
    </button>}
    {pins.canUndo && <button className="analysis-action" type="button" onClick={() => pins.change("undo")}>
      {t("撤销固定操作", "Undo pin edit", "復原固定操作", "고정 변경 취소", "固定操作を元に戻す")}
    </button>}
    {pins.full && <span role="alert" className="analysis-note">{t(
      "最多固定 20 条。此次未修改，请先取消部分固定。","Pin up to 20. No changes made. Unpin some first.",
      "最多固定 20 筆。本次未變更，請先取消部分固定。","최대 20개까지 고정 가능합니다. 변경되지 않았습니다. 일부를 먼저 해제하세요.",
      "固定は20件までです。変更せず、先に他の固定を解除してください。")}</span>}
    {pins.temporary && <span role="status" className="analysis-note">{t(
      "无法保存。固定操作仅在当前页面生效。","Unable to save. Pin edits apply to this page only.",
      "無法儲存。固定操作僅在本頁生效。","저장할 수 없습니다. 현재 페이지에서만 고정됩니다.","保存できません。固定の変更はこのページでのみ有効です。")}</span>}
    {!pins.temporary && (pinned.length > 0 || missing.length > 1) && <span className="analysis-note">{copy.note}</span>}
  </div>;
}

export function phaseNames(locale: AppLocale) {
  const t = interfaceText(locale);
  return {
    any:t("全部进度","All stages","全部進度","모든 단계","すべての進捗"),
    running:t("上次仍在运行","Last seen running","上次仍在執行","마지막 확인 시 실행 중","前回は実行中"),
    stopped:t("已停止","Stopped","已停止","중지됨","停止済み"),
    retry:t("可重试","Retry available","可重試","재시도 가능","再試行可能"),
    failed:t("运行失败","Run failed","執行失敗","실행 실패","実行失敗"),
    pilot:t("已试跑","Pilot completed","已試跑","시험 완료","試行済み"),
    unstarted:t("尚未启动","Not started","尚未啟動","시작 전","未開始"),
  };
}

export function filterLabels(locale: AppLocale) {
  const t = interfaceText(locale);
  const order = {
    newest:t("最近保存","Newest first","最近儲存","최근 저장순","新しい順"),
    oldest:t("最早保存","Oldest first","最早儲存","오래된 순","古い順"),
    fewest:t("计划调用从少到多","Fewest planned calls","計畫呼叫由少到多","계획 호출 적은 순","予定呼び出しが少ない順"),
    largest:t("计划调用从多到少","Most planned calls","計畫呼叫由多到少","계획 호출 많은 순","予定呼び出しが多い順"),
    label:t("题包名称顺序","Task pack name","題包名稱順序","문제 묶음 이름순","問題セット名順"),
    pinned:t("固定顺序","Pin order","固定順序","고정순","固定順"),
  };
  const role = {
    any:t("两侧模型或系列","Either model or series","兩側模型或系列","양쪽 모델 또는 시리즈","いずれかのモデルまたはシリーズ"),
    baseline:t("仅当前模型","Baseline only","僅目前模型","기준 모델만","現行モデルのみ"),
    candidate:t("仅候选模型","Candidate only","僅候選模型","후보 모델만","候補モデルのみ"),
    lineage:t("仅系列名称","Series name only","僅系列名稱","시리즈 이름만","シリーズ名のみ"),
  };
  const kind = {
    all:t("全部记录","All records","全部記錄","모든 기록","すべての記録"),
    primary:t("原评测","Originals","原評測","원본 평가","元の評価"),
    supplement:t("仅补测","Supplements only","僅補測","추가 평가만","追加評価のみ"),
  };
  return {order,role,kind,phases:phaseNames(locale)};
}

export function HistoryControls({value, update, locale, pins}: {
  value: ExtraFilters; update: (value: ExtraFilters) => void; locale: AppLocale; pins: number;
}) {
  const t=interfaceText(locale);
  const {order,role,kind,phases}=filterLabels(locale);
  const field = "mt-1 block w-full min-w-0 rounded-lg border border-white/20 p-2 text-sm";
  const range = (key: "startDay" | "endDay" | "low" | "high", label: string) => {
    const date = key.endsWith("Day");
    return <label className="min-w-0">{label}<input className={field} value={value[key]}
      type={date ? "date" : "text"} inputMode={date ? undefined : "numeric"} maxLength={date ? undefined : 7}
      pattern={date ? undefined : "[0-9]{0,7}"} onChange={e=>update({...value,[key]:e.target.value})}/></label>;
  };
  const select = (key: "order" | "role" | "kind" | "phase", label: string, keys: readonly string[], labels: Record<string,string>) =>
    <label className="min-w-0">{label}<select aria-label={label} className={field} value={value[key]}
      onChange={e=>update({...value,[key]:e.target.value,...(e.target.value==="pinned" && {pins:true,limit:Math.max(value.limit,25)})})}>
      {keys.map(k=><option key={k} value={k} disabled={k==="pinned"&&!pins}>{labels[k]}</option>)}
    </select></label>;
  return <details className="min-w-0 text-sm sm:col-span-2">
    <summary className="cursor-pointer py-1">{t("排序、日期与调用预算", "Sort, dates and call budget", "排序、日期與呼叫預算", "정렬, 날짜, 호출 예산", "並び順・日付・呼び出し予算")}</summary>
    <div className="mt-2 grid min-w-0 gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,185px),1fr))]">
      {select("order",t("排列顺序","Sort order","排列順序","정렬 순서","並び順"),historyOrders,order)}
      {select("role",t("模型检索范围","Search in","模型檢索範圍","검색 범위","検索対象"),historyRoles,role)}
      {select("kind",t("记录类型","Record type","記錄類型","기록 유형","記録の種類"),historyKinds,kind)}
      {select("phase",t("上次进度","Last stage","上次進度","마지막 단계","前回の進捗"),historyPhases,phases)}
      {range("startDay",t("起始日 (UTC)","From (UTC)","開始日 (UTC)","시작일 (UTC)","開始日 (UTC)"))}
      {range("endDay",t("结束日 (UTC)","Through (UTC)","結束日 (UTC)","종료일 (UTC)","終了日 (UTC)"))}
      {range("low",t("最少计划调用","Min planned calls","最少計畫呼叫","최소 계획 호출","予定回数の下限"))}
      {range("high",t("最多计划调用","Max planned calls","最多計畫呼叫","최대 계획 호출","予定回数の上限"))}
      <label className="min-w-0">{t("每页记录","Rows per page","每頁記錄","페이지당 기록","表示件数")}
        <select className={field} value={value.limit} onChange={e=>update({...value,limit:Number(e.target.value)})}>
          {[5,10,25,50].map(n=><option key={n} disabled={value.pins&&n<25}>{n}</option>)}
        </select>
      </label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={value.pins} disabled={!pins && !value.pins}
        onChange={e=>update({...value,pins:e.target.checked,limit:e.target.checked?Math.max(value.limit,25):value.limit,...(!e.target.checked&&value.order==="pinned"&&{order:"newest" as const})})}/>
        {t("仅固定项","Pinned only","僅固定項目","고정 항목만","固定した項目のみ")}</label>
    </div>
  </details>;
}

export function HistoryStats({stats, locale}: {stats: HistoryTotals; locale: AppLocale}) {
  const t = interfaceText(locale);
  const fields = [
    [t("匹配记录","Matches","符合的記錄","일치 기록","該当件数"), stats.matches],
    [t("项目","Projects","專案","프로젝트","プロジェクト"), stats.projects],
    [t("可复用","Reusable","可沿用","재사용 가능","再利用可能"), stats.reusable],
    [t("未完成","Unfinished","未完成","미완료","未完了"),stats.pending],
    [t("待正式评测","Before evaluation","待正式評測","평가 전","本評価前"),stats.drafts],
    [t("计划调用总数","Total planned calls","計畫呼叫總數","총 계획 호출","予定呼び出し総数"),stats.planned],
  ];
  return <div role="status"><dl className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
    {fields.map(([k,n])=><div key={k} className="min-w-0"><dt className="analysis-note">{k}</dt><dd className="tabular-nums">{n.toLocaleString(locale)}</dd></div>)}
  </dl></div>;
}
