"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useLocale, useInterfaceText } from "@/components/layout/LocaleProvider";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { PIN_KEY, PIN_CHANGE, readPins } from "./history-pins";
import {
  homeQuery,
  homeRecords,
  homeViews,
  nextLink,
  privacyKey,
  type HomeRecord,
  type HomeView,
} from "./home-evaluations";

type Request = { view: HomeView; tick: number };
type Response = { request: Request; rows: HomeRecord[]; failed: boolean };

export function useRecentEvaluations() {
  const [masked, setMasked] = useState<boolean | null>(null);
  const tabPreference = useRef<boolean | null>(null);
  const restoreFocus = useRef(false);
  const [temporary, setTemporary] = useState(false);
  const [request, change] = useState<Request>({ view: "all", tick: 0 });
  const [response, setResponse] = useState<Response>();
  function open(view: HomeView) {
    change((prev) => ({ view, tick: prev.tick + 1 }));
  }
  function privacy(next: boolean) {
    restoreFocus.current = true;
    setMasked(next);
    setResponse(undefined);
    open("all");
    try {
      localStorage.setItem(privacyKey, next ? "1" : "0");
      tabPreference.current = null;
      setTemporary(false);
    } catch {
      tabPreference.current = next;
      setTemporary(true);
    }
  }

  useEffect(() => {
    function restore() {
      let value = tabPreference.current;
      if (value === null) {
        try {
          value = localStorage.getItem(privacyKey) === "1";
          setTemporary(false);
        } catch {
          value = true;
          setTemporary(true);
        }
      }
      setMasked(value);
      if (value) setResponse(undefined);
    }
    function refresh() {
      change((prev) => ({ ...prev, tick: prev.tick + 1 }));
    }
    function pinned() {
      change((prev) => (prev.view === "pinned" ? { ...prev, tick: prev.tick + 1 } : prev));
    }
    function storage(e: StorageEvent) {
      if (e.key === null || e.key === privacyKey) {
        restore();
        refresh();
      }
      if (e.key === PIN_KEY) pinned();
    }
    function visible() {
      if (document.visibilityState === "visible") {
        restore();
        refresh();
      }
    }
    function pageshow(event: PageTransitionEvent) {
      if (event.persisted) visible();
    }
    restore();
    window.addEventListener("storage", storage);
    window.addEventListener(PIN_CHANGE, pinned);
    window.addEventListener("pageshow", pageshow);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.removeEventListener("storage", storage);
      window.removeEventListener(PIN_CHANGE, pinned);
      window.removeEventListener("pageshow", pageshow);
      document.removeEventListener("visibilitychange", visible);
    };
  }, []);

  useEffect(() => {
    if (masked !== false) return;
    const abort = new AbortController();
    const timeout = setTimeout(() => {
      abort.abort();
      setResponse({ request, rows: [], failed: true });
    }, 9000);
    async function load() {
      try {
        const pins = request.view === "pinned" ? readPins(localStorage) : [];
        const url = homeQuery(request.view, pins);
        let rows: HomeRecord[] = [];
        if (url) {
          const result = await fetch(url, { cache: "no-store", redirect: "error", signal: abort.signal });
          if (!result.ok) throw Error("history");
          rows = homeRecords(await result.json(), request.view, pins);
        }
        if (!abort.signal.aborted) setResponse({ request, rows, failed: false });
      } catch {
        if (!abort.signal.aborted) setResponse({ request, rows: [], failed: true });
      } finally {
        clearTimeout(timeout);
      }
    }
    void load();
    return () => {
      clearTimeout(timeout);
      abort.abort();
    };
  }, [request, masked]);
  const active = response?.request === request && masked === false ? response : undefined;
  const returning = masked === false && (request.view !== "all" || !!response?.rows.length);
  useEffect(() => {
    if (!restoreFocus.current) return;
    const button = document.querySelector<HTMLButtonElement>("[data-overview-history] [data-privacy]");
    if (document.activeElement === document.body || document.activeElement === button) button?.focus();
    if (masked || active) restoreFocus.current = false;
  }, [masked, active, returning]);
  return { masked, privacy, temporary, open, view: request.view, active, returning };
}

export function RecentList({
  masked,
  privacy,
  temporary,
  open,
  view,
  active,
}: ReturnType<typeof useRecentEvaluations>) {
  const t = useInterfaceText();
  const { locale } = useLocale();
  const views = {
    all: t("最近", "Recent", "最近", "최근", "最近"),
    reuse: t("可续测", "Reusable", "可續測", "재사용 가능", "再評価可"),
    pending: t("待恢复", "Interrupted", "待復原", "복구 대기", "再開待ち"),
    pinned: t("已固定", "Pinned", "已釘選", "고정", "固定"),
  };
  const state = {
    pending: t("检查进度", "Check progress", "查看進度", "진행 확인", "進捗を確認"),
    reuse: t("沿用题单", "Reuse tasks", "沿用題組", "문제 재사용", "課題を再利用"),
    draft: t("打开方案", "Open plan", "開啟方案", "계획 열기", "計画を開く"),
    done: t("查看报告", "Report", "查看報告", "보고서", "レポート"),
  };
  return (
    <section className="overview-panel overview-recent" data-overview-history="">
      <header>
        <div className="row-label">
          <StudioIcon name="history" />
          <h2>{t("最近的换模评测", "Recent evaluations", "最近的換模評測", "최근 평가", "最近の評価")}</h2>
        </div>
        <Link href="/benchmarks/upgrade" prefetch={false}>
          {t("所有评测", "All evaluations", "所有評測", "모든 평가", "すべての評価")}
          <StudioIcon name="right" size={15} />
        </Link>
      </header>
      {masked !== null && (
        <div className="home-view-toolbar">
          {!masked && (
            <div role="group" aria-label={t("评测状态", "Evaluation status", "評測狀態", "평가 상태", "評価状態")}>
              {homeViews.map((key) => (
                <button key={key} onClick={() => open(key)} aria-pressed={key === view}>
                  {views[key]}
                </button>
              ))}
            </div>
          )}
          <button data-privacy="" onClick={() => privacy(!masked)}>
            {masked
              ? t("显示记录", "Show history", "顯示紀錄", "기록 표시", "履歴を表示")
              : t("在首页隐藏", "Hide on home", "在首頁隱藏", "홈에서 숨기기", "ホームで隠す")}
          </button>
        </div>
      )}
      {temporary && (
        <p className="analysis-note">
          {t(
            "偏好仅在本页生效",
            "Preference applies to this page only",
            "偏好僅適用本頁",
            "이 페이지에만 적용됩니다",
            "このページのみ有効",
          )}
        </p>
      )}
      {masked ? (
        <p>
          {t(
            "本页已隐藏历史，原报告保留。",
            "History hidden here. Reports are unchanged.",
            "本頁已隱藏歷程，原報告保留。",
            "기록만 숨기고 보고서는 보존합니다.",
            "履歴を隠しています。レポートは保持されます。",
          )}
        </p>
      ) : !active ? (
        <p role="status">{t("正在读取记录…", "Loading…", "載入中…", "불러오는 중…", "読み込み中…")}</p>
      ) : active.failed ? (
        <p role="alert">
          {t(
            "无法读取评测记录。",
            "Could not load evaluations.",
            "無法載入評測記錄。",
            "기록을 불러올 수 없습니다.",
            "記録を取得できません。",
          )}{" "}
          <button onClick={() => open(view)}>{t("重试", "Retry", "重試", "다시 시도", "再試行")}</button>
        </p>
      ) : active.rows.length ? (
        <ul>
          {active.rows.map((record) => (
            <li key={record.id} className="home-recent-row">
              <Link
                href={"/benchmarks/upgrade?id=" + encodeURIComponent(record.id)}
                prefetch={false}
                className="home-record"
              >
                <StudioIcon name={record.state === "pending" ? "restore" : "test"} />
                <span>
                  {record.label.trim() || state[record.state]}
                  <time dateTime={record.createdAt}>
                    {new Date(record.createdAt).toLocaleString(locale, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                    {record.planned !== undefined && (
                      <>
                        {" "}
                        · {t("计划调用", "Planned calls", "預計呼叫", "예정 호출", "予定リクエスト")}{" "}
                        {record.planned}
                      </>
                    )}
                  </time>
                </span>
              </Link>
              {record.state === "reuse" ? (
                <Link className="home-reuse" href={nextLink(record)} prefetch={false}>
                  {state.reuse}
                  <StudioIcon name="arrow" size={15} />
                </Link>
              ) : (
                <span className="home-state">{state[record.state]}</span>
              )}
            </li>
          ))}
        </ul>
      ) : view !== "all" ? (
        <p>
          {view === "pinned"
            ? t(
                "在评测历史中固定常用方案。",
                "Pin a plan in evaluation history.",
                "在評測歷程中釘選方案。",
                "평가 기록에서 계획을 고정하세요.",
                "評価履歴で計画を固定してください。",
              )
            : t(
                "没有匹配的记录。",
                "No matches.",
                "沒有符合的紀錄。",
                "일치하는 기록 없음.",
                "一致する記録がありません。",
              )}{" "}
          <button onClick={() => open("all")}>{views.all}</button>
        </p>
      ) : (
        <p>
          {t(
            "还没有评测记录。保存方案后，可以从这里继续。",
            "No evaluations yet. Saved plans will appear here.",
            "尚無評測紀錄。可從這裡繼續已儲存的方案。",
            "저장된 평가 계획이 여기에 표시됩니다.",
            "保存した評価プランがここに表示されます。",
          )}
          <Link href="/benchmarks/upgrade?example=1" prefetch={false}>
            {t(
              "试用离线示例",
              "Try an offline example",
              "試用離線範例",
              "오프라인 예시 열기",
              "オフラインの例を試す",
            )}
            <StudioIcon name="arrow" size={15} />
          </Link>
        </p>
      )}
    </section>
  );
}
