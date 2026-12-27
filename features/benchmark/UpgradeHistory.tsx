"use client";

import type { AppLocale } from "@/lib/i18n";
import { interfaceText } from "@/components/layout/workspace-routes";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { StudioIcon } from "@/components/layout/StudioIcon";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { HistoryControls, PinActions, HistoryPin, HistoryStats, useHistoryPins, filterLabels, pinCopy } from "./HistoryControls";
import { customFilters, defaultFilters, historyParams, type ExtraFilters } from "./history-filters";
import { isHistoryId } from "./history-pins";
import { choiceDescription, previousChoice } from "./personal-decision";
import { upgradeHref, type UpgradeEntry } from "./upgrade-entry";
import type { HistoryPage, HistoryStatus, RecentComparison } from "./upgrade-history";

const control = "rounded-lg border border-cyan-500/40 px-3 py-1.5 text-sm text-cyan-100 disabled:opacity-40";
const input = "min-w-0 flex-1 rounded-md border border-white/20 bg-slate-950 p-2 text-sm";
type Series = { id: string; project: string; lineage: string };
const initial = { extra: defaultFilters, stats: false, query: "", project: "", model: "", series: undefined as Series | undefined,
  state: "all" as HistoryStatus, cursor: "", revision: 0 };
const empty: HistoryPage = { sessions: [], nextCursor: null };

function recentDecision(row: RecentComparison, locale: AppLocale) {
  const t = interfaceText(locale);
  try {
    const info = JSON.parse(localStorage.getItem("studio.decision-log." + row.runId) || "null");
    if (typeof info?.log === "string" && Number.isInteger(info.sceneCount) && info.sceneCount > 0 && info.sceneCount <= 256)
      return choiceDescription(previousChoice(localStorage, info.log, info.sceneCount), row.baseline, row.candidate, locale === "en", locale);
  } catch { /* Reading the full report remains possible without browser storage. */ }
  return t("核对上次决定", "Review your previous choice", "核對上次決定", "이전 결정 확인", "前回の判断を確認");
}

export function UpgradeHistory({ locale, resume = false, entry }: { locale: AppLocale; resume?: boolean; entry?: UpgradeEntry }) {
  const ui = useInterfaceText();
  const [interrupted, setInterrupted] = useState<HistoryPage["sessions"]>([]);
  const [recent, setRecent] = useState<RecentComparison[]>([]);
  const [query, setQuery] = useState("");
  const [model, setModel] = useState("");
  const [state, setState] = useState<HistoryStatus>("all");
  const drawer = useRef<HTMLDetailsElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const nextFocus = useRef<{ revision: number; index: number; origin: Element | null } | null>(null);
  const previous = useRef<typeof initial | null>(null);
  const states: Record<HistoryStatus, string> = {
    all: ui("全部状态", "All states", "全部狀態", "모든 상태", "すべての状態"),
    pending: ui("未完成", "Unfinished", "未完成", "미완료", "未完了"),
    draft: ui("尚未正式运行", "Not evaluated", "尚未正式執行", "평가 전", "本評価前"),
    done: ui("已完成", "Completed", "已完成", "완료", "完了"),
    reuse: ui("可沿用题单", "Reusable worksheet", "可沿用題單", "재사용 가능", "再利用可能"),
  };
  const [project, setProject] = useState("");
  const [extra, setExtra] = useState(defaultFilters);
  const [invalidRange, setInvalidRange] = useState(false);
  const [trail, setTrail] = useState<(typeof initial)[]>([]);
  const pins = useHistoryPins();
  const pinText = pinCopy(locale);
  const {phases,order,role,kind} = filterLabels(locale);
  const [request, setRequest] = useState(initial);
  const bookmarks = request.extra.pins ? pins.ids.join(",") : null;
  const cancel = useRef<(() => void) | null>(null);
  const [result, setResult] = useState({ ...empty, revision: -1, failed: false, cancelled: false, bookmarks });
  const sequence = useRef(0);
  const loading = result.revision !== request.revision || result.bookmarks!==bookmarks;
  const filtered = customFilters(request.extra) || !!request.series || !!request.project || !!request.query || !!request.model || request.state !== "all";
  const { sessions, nextCursor } = result.bookmarks === bookmarks ? result : empty;

  useEffect(() => {
    const ctrl = new AbortController();
    const params = new URLSearchParams({ view: "history" });
    historyParams(request.extra, bookmarks ? bookmarks.split(",") : [], params);
    if (request.stats) params.set("stats", "1");
    if (bookmarks === "") {
      // Last bookmark removed. Never fall through to unrestricted history.
      void Promise.resolve().then(() => {
        if (!ctrl.signal.aborted) setResult({...empty, revision:request.revision, failed:false, cancelled:false, bookmarks});
      });
      return () => ctrl.abort();
    }
    params.set("state", request.state);
    if (request.series) params.set("seriesOf", request.series.id);
    if (request.model) params.set("model", request.model);
    if (resume && !request.cursor && !filtered) params.set("recent", "1");
    if (request.cursor) params.set("cursor", request.cursor);
    if (request.project && !request.series) params.set("projectId", request.project);
    if (request.query) params.set("q", request.query);
    const abort = (cancelled: boolean) => {
      if (ctrl.signal.aborted || sequence.current !== request.revision) return;
      ctrl.abort();
      cancel.current = null;
      setResult(prev => ({ ...(prev.bookmarks===bookmarks ? prev : empty), revision: request.revision, cancelled, failed: true, bookmarks }));
    };
    cancel.current = () => abort(true);
    const timer = window.setTimeout(() => abort(false), 15000);
    fetch("/api/benchmarks/upgrade?" + params, { cache: "no-store", signal: ctrl.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        const page: HistoryPage = await response.json();
        if (!Array.isArray(page.sessions) || page.sessions.length > Number(params.get("limit")) ||
            page.sessions.some(row=>typeof row?.id!=="string" || typeof row?.label!=="string" ||
              !Number.isFinite(Date.parse(row?.createdAt))) ||
            (page.nextCursor && (!page.sessions.length || page.nextCursor !== page.sessions.at(-1)?.id ||
              page.nextCursor === request.cursor))) throw new Error();
        if (ctrl.signal.aborted || request.revision !== sequence.current) return;
        previous.current = request;
        if (resume && page.recent) {
          setRecent(page.recent);
          setInterrupted(page.interrupted ?? []);
        }
        setResult(prev => ({
          sessions: [...new Map([...(request.cursor ? prev.sessions : []), ...page.sessions].map(row=>[row.id,row])).values()],
          stats: page.stats, bookmarks, cancelled:false,
          nextCursor: page.nextCursor,
          revision: request.revision, failed: false,
        }));
      })
      .catch(() => {
        if (!ctrl.signal.aborted && request.revision === sequence.current)
          setResult(prev => ({ ...(prev.bookmarks===bookmarks ? prev : empty), revision: request.revision, failed: true, cancelled:false, bookmarks }));
      }).finally(() => { window.clearTimeout(timer); });
    return () => { window.clearTimeout(timer); cancel.current = null; ctrl.abort(); };
  }, [request, resume, filtered, bookmarks]);

  useEffect(() => {
    const target = nextFocus.current;
    if (!target || target.revision !== result.revision) return;
    nextFocus.current = null;
    // Do not steal focus after a long read if the user has already moved on.
    if (document.activeElement !== document.body && document.activeElement !== target.origin) return;
    const link = list.current?.children[target.index]?.querySelector<HTMLAnchorElement>("a");
    if (link && !result.failed) link.focus();
    else drawer.current?.querySelector<HTMLElement>(result.failed ? '[role="alert"] button' : "summary")?.focus();
  }, [result]);

  function search(query: string, project: string, model: string, state: HistoryStatus, series?: Series,
    extra: ExtraFilters = defaultFilters, stats = false, remember = true) {
    if ((extra.startDay && extra.endDay && extra.startDay > extra.endDay) ||
        (extra.low && extra.high && Number(extra.low)>Number(extra.high))) {
      setInvalidRange(true);
      return;
    }
    setInvalidRange(false);
    if (extra.pins && extra.limit<25) { extra={...extra,limit:25}; setExtra(extra); }
    const prior = previous.current;
    if (remember && prior && !result.failed) setTrail(before => [...before.slice(-7), prior]);
    setResult({ ...empty, failed: false, cancelled:false, revision: -1, bookmarks });
    setRequest({ extra, stats, query: query.trim(), project: project.trim(), model: model.trim(), state, series, cursor: "", revision: ++sequence.current });
  }
  function recall(filters: typeof initial, remember = true) {
    setExtra(filters.extra);
    setProject(filters.project);
    setQuery(filters.query);
    setModel(filters.model);
    setState(filters.state);
    search(filters.query, filters.project, filters.model, filters.state, filters.series, filters.extra, filters.stats, remember);
    if (drawer.current) drawer.current.open = true;
    nextFocus.current = { revision: sequence.current, index: 0, origin: document.activeElement };
  }
  function seriesButton(row: HistoryPage["sessions"][number]) {
    const { id, project, lineage } = row;
    if (!project || !lineage || (request.series?.project === project && request.series.lineage === lineage)) return null;
    return <button type="button" className="analysis-action history-series"
      onClick={() => recall({ ...initial, project, series: { id, project, lineage } })}>
      {ui("同系列记录", "Series history", "同系列記錄", "같은 시리즈 기록", "同じシリーズの履歴")}
      <span className="sr-only"> · <bdi>{project} / {lineage}</bdi></span>
    </button>;
  }
  function showPinned() {
    recall({...initial,extra:{...defaultFilters, order:"pinned", pins:true, limit:25}});
  }
  function more(cursor: string) {
    if (loading || sequence.current !== request.revision) return;
    setRequest({ ...request, cursor, revision: ++sequence.current });
    nextFocus.current = { revision: sequence.current, index: cursor ? sessions.length : 0, origin: document.activeElement };
  }
  if (!filtered && !sessions.length && !result.failed && (!loading || request.revision === 0) && !pins.ids.length && !pins.canUndo) return null;
  const error = result.failed && (
    <p role="alert" className="text-sm text-amber-100">
      {result.cancelled ? ui("已取消读取。","Loading cancelled.","已取消讀取。","불러오기를 취소했습니다.","読み込みを中止しました。") : ui("未能读取历史评测。", "Could not load comparison history.", "未能讀取歷程評測。", "이전 평가를 불러오지 못했습니다.", "評価履歴を取得できません。")}{" "}
      <button type="button" className={control} disabled={loading} onClick={() => more(request.cursor)}>
        {ui("重试", "Retry", "重試", "다시 시도", "再試行")}
      </button>
      {!request.cursor && filtered && <button type="button" className={control} disabled={loading}
        onClick={() => recall(previous.current ?? initial)}>
        {ui("恢复上次筛选", "Restore previous filters", "還原上次篩選", "이전 필터 복원", "前の絞り込みに戻す")}
      </button>}
      {request.cursor && (
        <button type="button" className={control} disabled={loading} onClick={() => recall(request)}>
          {ui("返回第一页", "Back to first page", "返回第一頁", "첫 페이지로", "最初のページに戻る")}
        </button>
      )}
    </p>
  );
  if (!sessions.length && !filtered && error && !previous.current) return error;
  return (
    <>
    {resume && pins.ids.length>0 && <button type="button" className="analysis-action" onClick={showPinned}>
      {pinText.show} · {pins.ids.length}
    </button>}
    {resume && !!interrupted.length && <section aria-label={ui("未完成的评测", "Unfinished comparisons", "未完成的評測", "미완료 평가", "未完了の評価")} className="space-y-2">
      <h2 className="text-sm text-slate-300">{ui("未完成的评测", "Unfinished comparisons", "未完成的評測", "미완료 평가", "未完了の評価")}</h2>
      {interrupted.length >= 3 && <button type="button" className={control} onClick={() => {
        recall({ ...initial, state: "pending" });
        if (drawer.current) {
          drawer.current.open = true;
          drawer.current.querySelector("summary")?.focus();
        }
      }}>{ui("查看全部未完成评测", "Show all unfinished", "查看全部未完成評測", "미완료 평가 모두 보기", "未完了の評価をすべて表示")}</button>}
      {interrupted.map(row=><Link key={row.id} prefetch={false} href={upgradeHref(entry,row.id)}
        className="flex flex-wrap justify-between gap-2 break-words rounded-lg border border-white/15 p-3 text-sm">
        <bdi>{row.label} · {new Date(row.createdAt).toLocaleDateString(locale)}</bdi>
        <span className="text-cyan-100">{ui("核对进度和剩余调用", "Check progress and remaining calls", "核對進度和剩餘呼叫", "진행 상황과 남은 호출 확인", "進捗と残りの呼び出しを確認")}</span>
      </Link>)}
    </section>}
    {resume && !!recent.length && <section className="space-y-2" aria-label={ui("最近项目", "Recent projects", "最近項目", "최근 프로젝트", "最近のプロジェクト")}>
      <h2 className="text-sm text-slate-300">{ui("最近项目", "Recent projects", "最近項目", "최근 프로젝트", "最近のプロジェクト")}</h2>
      {recent.map(row => <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/15 bg-slate-900 px-4 py-3" key={row.id}>
        <div className="history-project min-w-0 flex-1 break-words">
          <Link prefetch={false} href={upgradeHref(entry, row.id)} className="font-medium hover:underline">
            <bdi>{row.project}</bdi> · <bdi>{row.label}</bdi>
          </Link>
          <p className="break-all text-xs text-slate-400">{ui("系列", "Series", "系列", "시리즈", "シリーズ")} <bdi>{row.lineage}</bdi> · {new Date(row.createdAt).toLocaleDateString(locale)}</p>
          <p className="text-sm text-slate-200"><bdi>{recentDecision(row, locale)}</bdi></p>
        </div>
        {isHistoryId(row.id) && <HistoryPin id={row.id} label={row.label} pins={pins} locale={locale}/>}
        {seriesButton(row)}
        <Link prefetch={false} className={control + " history-return"} href={upgradeHref(entry, row.id, true)}>
          {ui("继续换模", "Compare again", "繼續換模", "모델 교체 계속하기", "次のモデルを評価")}
        </Link>
      </div>)}
    </section>}
    <details ref={drawer} className="up-history rounded-2xl border border-white/15 bg-slate-900 p-5 space-y-4">
      <summary className="cursor-pointer"><StudioIcon name="history" size={16}/>{ui("历史评测", "History", "歷程評測", "평가 기록", "評価履歴")}</summary>
      <form autoComplete="off" className="grid grid-cols-1 gap-2 sm:grid-cols-2" onSubmit={event => {
        event.preventDefault();
        search(query, project, model, state, request.series, extra, request.stats);
      }}>
        <input type="search" dir="auto" maxLength={200} className={input}
          value={query} onChange={e => setQuery(e.target.value)}
          aria-label={ui("按题包名称查找", "Search by task pack", "按題包名稱查找", "문제 묶음 이름으로 찾기", "問題セット名で検索")} placeholder={ui("题包名称", "Task pack name", "題包名稱", "문제 묶음 이름", "問題セット名")} />
        <input type="search" dir="auto" maxLength={256} className={input}
          value={project} readOnly={!!request.series} onChange={e => setProject(e.target.value)}
          aria-label={ui("历史项目编号", "History project ID", "歷程項目編號", "이전 프로젝트 ID", "以前のプロジェクト ID")} placeholder={ui("项目编号（完全匹配）", "Exact project ID", "項目編號（完全匹配）", "프로젝트 ID(정확히 일치)", "プロジェクト ID（完全一致）")} />
        <input type="search" dir="auto" maxLength={200} className={input}
          value={model} onChange={e => setModel(e.target.value)}
          aria-label={ui("模型或系列", "Model or series", "模型或系列", "모델 또는 시리즈", "モデルまたはシリーズ")}
          placeholder={ui("模型或系列", "Model or series", "模型或系列", "모델 또는 시리즈", "モデルまたはシリーズ")} />
        <select className={input} aria-label={ui("评测状态", "Comparison state", "評測狀態", "평가 상태", "評価状態")}
          value={state} onChange={e => setState(e.target.value as HistoryStatus)}>
          {Object.entries(states).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <div className="min-w-0 sm:col-span-2">
          <HistoryControls value={extra} update={setExtra} locale={locale} pins={pins.ids.length}/>
          {invalidRange && <p className="analysis-note" role="alert">{ui("请检查日期或调用次数范围。","Check date and call ranges.","請檢查日期或呼叫次數範圍。","날짜와 호출 범위를 확인하세요.","日付・呼び出し回数の範囲を確認してください。")}</p>}
        </div>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <button type="submit" className={control}><StudioIcon name="search" size={15}/>{ui("查找", "Search", "查找", "찾기", "検索")}</button>
          {(filtered || query || project || model || state !== "all" || customFilters(extra)) && <button type="button" className={control}
            onClick={() => { setTrail([]); recall(initial,false); }}>{ui("清除", "Clear", "清除", "지우기", "クリア")}</button>}
          {!!trail.length && <button className="analysis-action" type="button" onClick={() => {
            recall(trail[trail.length-1],false);
            setTrail(trail.slice(0,-1));
          }}>{ui("上次查找","Back one search","上次搜尋","이전 검색","ひとつ前の検索")}</button>}
        </div>
      </form>
      <PinActions ids={sessions.map(s=>s.id).filter(isHistoryId)} locale={locale} pins={pins}
        show={showPinned} viewing={request.extra.pins}/>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="analysis-action" disabled={loading} onClick={() => recall(request,false)}>
          {ui("刷新记录","Refresh records","重新整理記錄","기록 새로고침","履歴を更新")}
        </button>
        <button type="button" className="analysis-action" disabled={loading} aria-pressed={request.stats}
          onClick={() => recall({...request, stats: !request.stats}, false)}>
          {ui("汇总匹配记录","Summarize matches","彙總符合的記錄","일치 기록 요약","該当履歴を集計")}
        </button>
        {loading && <button type="button" className="analysis-action" onClick={()=>cancel.current?.()}>
          {ui("取消读取历史","Cancel history request","取消讀取歷程","기록 불러오기 취소","履歴の読み込みを中止")}
        </button>}
      </div>
      {result.stats && !result.failed && result.bookmarks===bookmarks && <HistoryStats stats={result.stats} locale={locale}/>}
      {filtered && <p className="break-words text-sm text-slate-300">
        {ui("当前筛选", "Current filters", "當前篩選", "현재 필터", "現在の絞り込み")} · <bdi>{[request.project, request.series?.lineage, request.query, request.model, request.state !== "all" && states[request.state],
          request.extra.phase!=="any"&&phases[request.extra.phase], request.extra.pins&&pinText.show,
          request.extra.order!=="newest"&&order[request.extra.order], request.extra.role!=="any"&&role[request.extra.role],
          request.extra.kind!=="all"&&kind[request.extra.kind],
          request.extra.limit!==5&&[ui("每页记录","Rows per page","每頁記錄","페이지당 기록","表示件数"),request.extra.limit].join(" "),
          (request.extra.startDay || request.extra.endDay) && [request.extra.startDay||"…",request.extra.endDay||"…","UTC"].join(" "),
          (request.extra.low||request.extra.high) && [request.extra.low||0,request.extra.high||"∞"].join("–") + " " + ui("次计划调用","planned calls","次計畫呼叫","계획 호출","予定回数"),
        ].filter(Boolean).join(" / ")}</bdi>
        {request.series && <>{" "}<button className="analysis-action" type="button"
          onClick={() => recall({ ...request, series: undefined })}>
          {ui("不限系列", "All series in project", "不限系列", "프로젝트의 모든 시리즈", "プロジェクト内の全シリーズ")}
        </button></>}
      </p>}
      <ul ref={list} aria-busy={loading} className="space-y-1 break-words">
        {sessions.map(s => (
          <li key={s.id} className="flex flex-wrap items-center gap-x-2 max-sm:flex-col max-sm:items-stretch">
            <Link prefetch={false} className="up-saved-run min-w-0 flex-1" href={upgradeHref(entry, s.id)}>
              <StudioIcon name="file" size={17}/>
              <span className="min-w-0 [overflow-wrap:anywhere]">
                <bdi>{s.label}</bdi>
                {s.state && <span className="block text-xs text-slate-400">
                  {states[s.state]}{s.phase && <> · {phases[s.phase]}</>}
                  {s.planned !== undefined && <> · {s.planned} {ui("次计划调用","planned calls","次計畫呼叫","계획 호출","予定回数")}</>}
                  {s.parent && <> · {ui("补测","Supplement","補測","추가 평가","追加評価")}</>}{s.project && <> · <bdi>{s.project}</bdi>{s.lineage && <> / <bdi>{s.lineage}</bdi></>}</>}
                  {s.baseline && s.candidate && <> · <bdi>{s.baseline}</bdi> → <bdi>{s.candidate}</bdi></>}
                </span>}
              </span>
              <time dateTime={s.createdAt}>{new Date(s.createdAt).toLocaleString(locale)}</time>
              <StudioIcon name="right" size={16}/>
            </Link>
            {isHistoryId(s.id) && <HistoryPin id={s.id} label={s.label} locale={locale} pins={pins}/>}
            {request.extra.pins && pins.ids.indexOf(s.id)>0 && <button type="button" className="analysis-action"
              aria-label={pinText.first+" · "+s.label} onClick={()=>pins.change("first",[s.id])}>{pinText.first}</button>}
            {s.parent && isHistoryId(s.parent) && <Link prefetch={false} className="analysis-action" href={upgradeHref(entry,s.parent)}>
              {ui("查看原评测","Open original","檢視原評測","원본 평가 보기","元の評価を開く")}
            </Link>}
            {seriesButton(s)}
            {s.state === "reuse" && <Link prefetch={false} className={control + " history-return text-center"} href={upgradeHref(entry, s.id, true)}>
              {ui("继续换模", "Compare again", "繼續換模", "모델 교체 계속하기", "次のモデルを評価")}
              <span className="sr-only"> · <bdi>{s.label}</bdi> · {new Date(s.createdAt).toLocaleString(locale)}</span>
            </Link>}
          </li>
        ))}
      </ul>
      {loading && <p role="status">{ui("正在读取…", "Loading…", "正在讀取…", "불러오는 중…", "読み込み中…")}</p>}
      {!loading && !result.failed && !sessions.length && <p role="status">{ui("没有匹配的评测。", "No matching comparisons.", "沒有匹配的評測。", "일치하는 평가가 없습니다.", "一致する評価がありません。")}</p>}
      {error}
      {nextCursor && !result.failed && (
        <button type="button" className={control} disabled={loading} onClick={() => more(nextCursor)}>
          {request.extra.order!=="newest" ? ui("加载下一页","Load next page","載入下一頁","다음 페이지","次のページ") : ui("加载更早记录", "Load older comparisons", "載入更早記錄", "이전 기록 더 보기", "過去の履歴をさらに表示")}
        </button>
      )}
    </details>
    </>
  );
}
