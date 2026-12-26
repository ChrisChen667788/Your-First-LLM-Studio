"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { choiceDescription, previousChoice } from "./personal-decision";
import { upgradeHref, type UpgradeEntry } from "./upgrade-entry";
import type { HistoryPage, RecentComparison } from "./upgrade-history";

const control = "rounded-lg border border-cyan-500/40 px-3 py-1.5 text-sm text-cyan-100 disabled:opacity-40";
const input = "min-w-0 flex-1 rounded-md border border-white/20 bg-slate-950 p-2 text-sm";
const initial = { query: "", project: "", cursor: "", revision: 0 };
const empty: HistoryPage = { sessions: [], nextCursor: null };

function recentDecision(row: RecentComparison, en: boolean) {
  try {
    const info = JSON.parse(localStorage.getItem("studio.decision-log." + row.runId) || "null");
    if (typeof info?.log === "string" && Number.isInteger(info.sceneCount) && info.sceneCount > 0 && info.sceneCount <= 256)
      return choiceDescription(previousChoice(localStorage, info.log, info.sceneCount), row.baseline, row.candidate, en);
  } catch { /* Reading the full report remains possible without browser storage. */ }
  return en ? "Review your previous choice" : "核对上次决定";
}

export function UpgradeHistory({ locale, resume = false, entry }: { locale: string; resume?: boolean; entry?: UpgradeEntry }) {
  const t = (zh: string, en: string) => locale.startsWith("zh") ? zh : en;
  const [interrupted, setInterrupted] = useState<HistoryPage["sessions"]>([]);
  const [recent, setRecent] = useState<RecentComparison[]>([]);
  const [query, setQuery] = useState("");
  const [project, setProject] = useState("");
  const [request, setRequest] = useState(initial);
  const [result, setResult] = useState({ ...empty, revision: -1, failed: false });
  const sequence = useRef(0);
  const loading = result.revision !== request.revision;
  const filtered = !!request.project || !!request.query;
  const { sessions, nextCursor } = result;

  useEffect(() => {
    const ctrl = new AbortController();
    const params = new URLSearchParams({ view: "history", limit: "5" });
    if (resume && !request.revision) params.set("recent", "1");
    if (request.cursor) params.set("cursor", request.cursor);
    if (request.project) params.set("projectId", request.project);
    if (request.query) params.set("q", request.query);
    fetch("/api/benchmarks/upgrade?" + params, { cache: "no-store", signal: ctrl.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        const page: HistoryPage = await response.json();
        if (!Array.isArray(page.sessions)) throw new Error();
        if (ctrl.signal.aborted || request.revision !== sequence.current) return;
        if (resume && page.recent) {
          setRecent(page.recent);
          setInterrupted(page.interrupted ?? []);
        }
        setResult(prev => ({
          sessions: request.cursor ? [...prev.sessions, ...page.sessions] : page.sessions,
          nextCursor: page.nextCursor,
          revision: request.revision, failed: false,
        }));
      })
      .catch(() => {
        if (!ctrl.signal.aborted && request.revision === sequence.current)
          setResult(prev => ({ ...prev, revision: request.revision, failed: true }));
      });
    return () => ctrl.abort();
  }, [request, resume]);

  function search(query: string, project: string) {
    setResult({ ...empty, failed: false, revision: -1 });
    setRequest({ query: query.trim(), project: project.trim(), cursor: "", revision: ++sequence.current });
  }
  function more(cursor: string) {
    if (loading || sequence.current !== request.revision) return;
    setRequest({ ...request, cursor, revision: ++sequence.current });
  }
  if (!filtered && !sessions.length && !result.failed && (!loading || request.revision === 0)) return null;
  const error = result.failed && (
    <p role="alert" className="text-sm text-amber-100">
      {t("未能读取历史评测。", "Could not load comparison history.")}{" "}
      <button type="button" className={control} disabled={loading} onClick={() => more(request.cursor)}>
        {t("重试", "Retry")}
      </button>
      {request.cursor && (
        <button type="button" className={control} disabled={loading} onClick={() => search(request.query, request.project)}>
          {t("返回第一页", "Back to first page")}
        </button>
      )}
    </p>
  );
  if (!sessions.length && !filtered && error) return error;
  return (
    <>
    {resume && !!interrupted.length && <section aria-label={t("未完成的评测","Unfinished comparisons")} className="space-y-2">
      <h2 className="text-sm text-slate-300">{t("未完成的评测","Unfinished comparisons")}</h2>
      {interrupted.map(row=><Link key={row.id} prefetch={false} href={upgradeHref(entry,row.id)}
        className="flex flex-wrap justify-between gap-2 break-words rounded-lg border border-white/15 p-3 text-sm">
        <bdi>{row.label} · {new Date(row.createdAt).toLocaleDateString(locale)}</bdi>
        <span className="text-cyan-100">{t("核对进度和剩余调用","Check progress and remaining calls")}</span>
      </Link>)}
    </section>}
    {resume && !!recent.length && <section className="space-y-2" aria-label={t("最近项目", "Recent projects")}>
      <h2 className="text-sm text-slate-300">{t("最近项目", "Recent projects")}</h2>
      {recent.map(row => <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/15 bg-slate-900 px-4 py-3" key={row.id}>
        <div className="min-w-0 flex-1 break-words">
          <Link prefetch={false} href={upgradeHref(entry, row.id)} className="font-medium hover:underline">
            <bdi>{row.project}</bdi> · <bdi>{row.label}</bdi>
          </Link>
          <p className="break-all text-xs text-slate-400">{t("系列", "Series")} <bdi>{row.lineage}</bdi> · {new Date(row.createdAt).toLocaleDateString(locale)}</p>
          <p className="text-sm text-slate-200"><bdi>{recentDecision(row, !locale.startsWith("zh"))}</bdi></p>
        </div>
        <Link prefetch={false} className={control} href={upgradeHref(entry, row.id, true)}>
          {t("继续换模", "Compare again")}
        </Link>
      </div>)}
    </section>}
    <details className="rounded-2xl border border-white/15 bg-slate-900 p-5 space-y-4">
      <summary className="cursor-pointer">{t("历史评测", "History")}</summary>
      <form className="flex flex-col gap-2 sm:flex-row" onSubmit={event => {
        event.preventDefault();
        search(query, project);
      }}>
        <input type="search" dir="auto" maxLength={200} className={input}
          value={query} onChange={e => setQuery(e.target.value)}
          aria-label={t("按题包名称查找", "Search by task pack")} placeholder={t("题包名称", "Task pack name")} />
        <input type="search" dir="auto" maxLength={256} className={input}
          value={project} onChange={e => setProject(e.target.value)}
          aria-label={t("历史项目编号", "History project ID")} placeholder={t("项目编号（完全匹配）", "Exact project ID")} />
        <button type="submit" className={control}>{t("查找", "Search")}</button>
        {(filtered || query || project) && <button type="button" className={control}
          onClick={() => { setProject(""); setQuery(""); search("", ""); }}>{t("清除", "Clear")}</button>}
      </form>
      {filtered && <p className="break-words text-sm text-slate-300">
        {t("当前筛选", "Current filters")} · <bdi>{[request.project,request.query].filter(Boolean).join(" / ")}</bdi>
      </p>}
      <ul aria-busy={loading} className="space-y-1 break-words">
        {sessions.map(s => (
          <li key={s.id}>
            <Link prefetch={false} className="text-cyan-100 underline" href={upgradeHref(entry, s.id)}>
              <bdi>{s.label}</bdi> · {new Date(s.createdAt).toLocaleString(locale)}
            </Link>
          </li>
        ))}
      </ul>
      {loading && <p role="status">{t("正在读取…", "Loading…")}</p>}
      {!loading && !result.failed && !sessions.length && <p role="status">{t("没有匹配的评测。", "No matching comparisons.")}</p>}
      {error}
      {nextCursor && !result.failed && (
        <button type="button" className={control} disabled={loading} onClick={() => more(nextCursor)}>
          {t("加载更早记录", "Load older comparisons")}
        </button>
      )}
    </details>
    </>
  );
}
