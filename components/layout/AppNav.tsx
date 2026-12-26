"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import { APP_LOCALES, LOCALE_LABELS, useLocale } from "./LocaleProvider";
import { destinations, interfaceText, sections } from "./workspace-routes";
import { SidebarGrip } from "./SidebarGrip";
import { StudioMark } from "./StudioMark";
import { StudioIcon } from "./StudioIcon";

const paletteModes = ["auto", "light", "dark"] as const;
type Palette = (typeof paletteModes)[number];
const modeIcons = { auto: "auto", light: "sun", dark: "moon" } as const;

function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Preferences can remain session-only. */
  }
}
type Destination = (typeof destinations)[number];
type ReportPending = Dispatch<SetStateAction<Destination | null>>;

/** Follow Next's actual transition, including interrupted navigations. Never estimate progress. */
function DestinationIcon({ item, report }: { item: Destination; report: ReportPending }) {
  const { pending } = useLinkStatus();
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => report(item), 240);
    return () => {
      window.clearTimeout(timer);
      report((previous) => (previous === item ? null : previous));
    };
  }, [pending, item, report]);
  return (
    <i className="nav-glyph" data-loading={pending}>
      <StudioIcon name={item.icon} />
    </i>
  );
}

function QuickSwitch({
  dialog,
  report,
}: {
  dialog: React.RefObject<HTMLDialogElement>;
  report: ReportPending;
}) {
  const { locale } = useLocale();
  const t = interfaceText(locale);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  // Native "close" is queued. A previous close must never clear a new search.
  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    function reset() {
      setQuery("");
      setIndex(0);
    }
    node.addEventListener("beforetoggle", reset);
    return () => node.removeEventListener("beforetoggle", reset);
  }, [dialog]);
  const [recent, setRecent] = useState<string[]>([]);
  const path = usePathname();
  useEffect(() => {
    if (!path || !destinations.some((d) => d.path === path)) return;
    // Keep only known paths in memory. Never include query strings, session IDs or prompts.
    setRecent((prev) => [path, ...prev.filter((item) => item !== path)].slice(0, 5));
  }, [path]);
  const recentIndex = (value: string) => (recent.indexOf(value) > 0 ? recent.indexOf(value) : Infinity);
  const terms = query.normalize("NFKC").trim().toLowerCase().split(/\s+/);
  const options = destinations.filter((d) => {
    const text = [...d.labels, d.path, d.keywords].join(" ").normalize("NFKC").toLowerCase();
    return terms.every((part) => text.includes(part));
  });
  if (!query.trim()) options.sort((a, b) => recentIndex(a.path) - recentIndex(b.path));
  const label = t("跳转到页面", "Go to page", "前往頁面", "페이지 이동", "ページに移動");
  const close = t("关闭", "Close", "關閉", "닫기", "閉じる");
  const clear = t("清除搜索", "Clear search", "清除搜尋", "검색어 지우기", "検索をクリア");
  useEffect(() => {
    dialog.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [index, query, dialog]);
  return (
    <dialog
      className="nav-dialog quick-switch"
      ref={dialog}
      aria-label={label}
      onClose={(e) => {
        if (e.currentTarget.open) return;
        setQuery("");
        setIndex(0);
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <div>
        <div className="switch-input">
          <StudioIcon name="search" size={20} />
          <input
            autoFocus
            ref={input}
            value={query}
            aria-label={label}
            placeholder={label}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded="true"
            aria-controls="quick-options"
            aria-activedescendant={options.length ? "jump-" + index : undefined}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229 || !options.length) return;
              if (e.key === "PageDown" || e.key === "PageUp") {
                e.preventDefault();
                setIndex((i) =>
                  Math.max(0, Math.min(options.length - 1, i + (e.key === "PageDown" ? 6 : -6))),
                );
                return;
              }
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setIndex((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
              } else if (e.key === "Enter" && options[index]) {
                e.preventDefault();
                // Use the same link and pending indicator for keyboard and pointer activation.
                document.getElementById("jump-" + index)?.click();
              }
            }}
          />
          {query && (
            <button
              type="button"
              className="switch-clear"
              aria-label={clear}
              title={clear}
              onClick={() => {
                setQuery("");
                setIndex(0);
                input.current?.focus({ preventScroll: true });
              }}
            >
              <StudioIcon name="close" size={13} />
            </button>
          )}
          <button
            type="button"
            className="switch-close"
            aria-label={close}
            title={close}
            aria-keyshortcuts="Escape"
            onClick={() => dialog.current?.close()}
          >
            <kbd aria-hidden="true">Esc</kbd>
            <span>{close}</span>
          </button>
        </div>
        <div id="quick-options" role="listbox" aria-label={label}>
          {options.map((d, i) => {
            const section = sections.find((group) => group.items.includes(d));
            return (
              <Link
                href={d.path}
                key={d.path}
                prefetch={false}
                role="option"
                tabIndex={-1}
                aria-selected={i === index}
                id={"jump-" + i}
                onPointerMove={(e) => {
                  if (e.pointerType === "mouse" && (e.movementX || e.movementY)) setIndex(i);
                }}
                onNavigate={() => dialog.current?.close()}
              >
                <DestinationIcon item={d} report={report} />
                {t(...d.labels)}
                <small>
                  {!query.trim() && recentIndex(d.path) !== Infinity
                    ? t("最近使用", "Recent", "最近使用", "최근", "最近")
                    : section && t(...section.title)}
                </small>
                {i === index && <StudioIcon name="next" size={16} />}
              </Link>
            );
          })}
        </div>
        {!options.length && (
          <p role="status">
            {t(
              "没有匹配的页面，试试模型或评测。",
              "No pages found. Try models or evaluation.",
              "找不到頁面，試試模型或評測。",
              "일치하는 페이지가 없습니다.",
              "該当するページがありません。",
            )}
          </p>
        )}
        <footer>
          <span aria-hidden="true">
            <kbd>↑</kbd> <kbd>↓</kbd> {t("选择", "Select", "選擇", "선택", "選択")}　<kbd>↵</kbd>{" "}
            {t("打开", "Open", "開啟", "열기", "開く")}
          </span>
          <span role="status" aria-atomic="true">
            {options.length > 0 &&
              t(
                `${options.length} 个页面`,
                `${options.length} ${options.length === 1 ? "page" : "pages"}`,
                `${options.length} 個頁面`,
                `${options.length}개 페이지`,
                `${options.length} 件`,
              )}
          </span>
        </footer>
      </div>
    </dialog>
  );
}

export function AppNav({ version, children }: { version?: string; children: ReactNode }) {
  const pathname = usePathname() ?? "/";
  const { locale, setLocale, dictionary } = useLocale();
  const t = interfaceText(locale);
  const [compact, setCompact] = useState(false);
  const [theme, setTheme] = useState<Palette>("auto");
  const [mac, setMac] = useState(false);
  const [pending, setPending] = useState<Destination | null>(null);
  const drawer = useRef<HTMLDialogElement>(null);
  const quick = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [hint, setHint] = useState<{ name: string; center: number } | null>(null);
  useEffect(() => {
    if (!compact) return;
    const rail = document.getElementById("studio-rail");
    if (!rail) return;
    function reveal(event: Event) {
      const el = event.target instanceof Element ? event.target.closest("a[aria-label]") : null;
      if (!el || (event.type === "focusin" && !el.matches(":focus-visible"))) return;
      const rect = el.getBoundingClientRect();
      setHint({ name: el.getAttribute("aria-label")!, center: rect.top + rect.height / 2 });
    }
    const hide = () => setHint(null);
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") hide();
    };
    rail.addEventListener("pointerover", reveal);
    rail.addEventListener("focusin", reveal);
    rail.addEventListener("focusout", hide);
    rail.addEventListener("pointerout", hide);
    rail.addEventListener("scroll", hide, true);
    window.addEventListener("keydown", escape);
    window.addEventListener("resize", hide);
    return () => {
      rail.removeEventListener("pointerover", reveal);
      rail.removeEventListener("focusin", reveal);
      rail.removeEventListener("focusout", hide);
      rail.removeEventListener("pointerout", hide);
      rail.removeEventListener("scroll", hide, true);
      window.removeEventListener("keydown", escape);
      window.removeEventListener("resize", hide);
    };
  }, [compact]);
  const current = destinations.find((d) => d.path === pathname);
  const highlighted = sections
    .flatMap((s) => s.items)
    .filter((d) => d.path === pathname || (d.path !== "/" && pathname.startsWith(d.path + "/")))
    .sort((a, b) => b.path.length - a.path.length)[0];
  const section = sections.find((s) => s.items.includes(highlighted));
  const jump = t("快速跳转", "Quick switch", "快速跳轉", "빠른 이동", "クイック移動");
  const openQuick = () => {
    drawer.current?.close();
    quick.current?.showModal();
    quick.current?.querySelector("input")?.focus({ preventScroll: true });
    quick.current?.querySelector("[role=listbox]")?.scrollTo(0, 0);
  };
  useEffect(() => {
    setMac(/Mac|iPhone|iPad/.test(navigator.platform));
    try {
      setCompact(localStorage.getItem("studio.sidebar") === "compact");
      const storedTheme = paletteModes.find((m) => m === localStorage.getItem("studio.appearance")) ?? "auto";
      setTheme(storedTheme);
      document.documentElement.dataset.appearance = storedTheme;
    } catch {
      /* Fall back to system settings. */
    }
    const key = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        !e.shiftKey &&
        e.key.toLowerCase() === "k" &&
        !e.isComposing
      ) {
        if (
          e.repeat ||
          document.querySelector('[data-studio-focus], .rail-grip[data-dragging], .ws-rail[data-moving="true"]')
        ) {
          e.preventDefault();
          return;
        }
        if (document.querySelector("dialog[open]") && !drawer.current?.open && !quick.current?.open) return;
        e.preventDefault();
        if (quick.current?.open) quick.current.close();
        else openQuick();
      }
    };
    const wide = matchMedia("(min-width: 921px)");
    const closeDrawer = () => {
      if (wide.matches && drawer.current?.open) {
        drawer.current.close();
        document
          .querySelector<HTMLAnchorElement>(".desk-rail a[aria-current]")
          ?.focus({ preventScroll: true });
      }
    };
    wide.addEventListener("change", closeDrawer);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      wide.removeEventListener("change", closeDrawer);
    };
  }, []);
  useEffect(() => {
    const title = current ? interfaceText(locale)(...current.labels) : "";
    document.title = title ? title + " · First LLM Studio" : "First LLM Studio";
  }, [current, locale]);
  useLayoutEffect(() => {
    setHint(null);
    drawer.current?.close();
    quick.current?.close();
  }, [pathname]);
  const appearance = t("切换外观", "Change theme", "切換外觀", "테마 변경", "テーマを変更");
  const changeTheme = (value: Palette) => {
    document.documentElement.dataset.appearance = value;
    store("studio.appearance", value);
    setTheme(value);
  };
  const modeLabel = (theme: Palette) =>
    theme === "auto"
      ? t("跟随系统", "System", "跟隨系統", "시스템", "システム")
      : theme === "light"
        ? t("浅色", "Light", "淺色", "라이트", "ライト")
        : t("深色", "Dark", "深色", "다크", "ダーク");
  const nav = t("主导航", "Main navigation", "主導覽", "기본 탐색", "メインナビゲーション");
  const progress =
    pending &&
    t(
      `正在打开${t(...pending.labels)}`,
      `Opening ${t(...pending.labels)}`,
      `正在開啟${t(...pending.labels)}`,
      `${t(...pending.labels)} 여는 중`,
      `${t(...pending.labels)}を開いています`,
    );
  const close = t("关闭", "Close", "關閉", "닫기", "閉じる");
  const collapse = compact
    ? t("展开侧栏", "Expand sidebar", "展開側欄", "사이드바 펼치기", "サイドバーを展開")
    : t("收起侧栏", "Collapse sidebar", "收合側欄", "사이드바 접기", "サイドバーを閉じる");
  const sidebar = (mobile = false) => (
    <div className="nav-stack">
      <div className="nav-brand">
        <Link prefetch={false} href="/" aria-label="First LLM Studio" onClick={() => drawer.current?.close()}>
          <StudioMark />
          <span>First LLM Studio</span>
        </Link>
        {mobile && (
          <button aria-label={close} className="icon-key" onClick={() => drawer.current?.close()}>
            <StudioIcon name="close" />
          </button>
        )}
      </div>
      <nav aria-label={nav} className="nav-groups">
        {sections.map((s) => (
          <div key={s.title[0]} className="nav-group">
            <p>{t(...s.title)}</p>
            {s.items.map((d) => (
              <Link
                href={d.path}
                prefetch={false}
                key={d.path}
                aria-label={t(...d.labels)}
                aria-current={highlighted === d ? "page" : undefined}
                onNavigate={() => drawer.current?.close()}
              >
                <DestinationIcon item={d} report={setPending} />
                <span>{t(...d.labels)}</span>
              </Link>
            ))}
          </div>
        ))}
      </nav>
      <a
        className="nav-foot"
        href="https://github.com/ChrisChen667788/Your-First-LLM-Studio"
        target="_blank"
        rel="noreferrer"
        aria-label="GitHub"
        title={compact && !mobile ? undefined : "GitHub"}
      >
        <StudioIcon name="open" size={17} />
        <span>GitHub</span>
        <small>v{version}</small>
      </a>
    </div>
  );
  return (
    <div className="desk" data-route={current?.icon} data-compact={compact}>
      <a className="desk-skip" href="#studio-content" onClick={() => content.current?.focus()}>
        {t("跳至正文", "Skip to content", "跳至內容", "본문 바로가기", "本文へ")}
      </a>
      <button
        type="button"
        className="desk-skip desk-skip-layout"
        onClick={() => {
          const rail = content.current?.querySelector<HTMLElement>('.ws-rail[data-slot="panel"]:not([hidden])');
          const target = rail?.querySelector<HTMLElement>(".ws-handle:not([hidden]), .ws-fold:not(:disabled)");
          (target ?? content.current)?.focus();
        }}
      >
        {t("跳至面板布局", "Skip to panel layout", "跳至面板配置", "패널 레이아웃으로 이동", "パネル配置へ移動")}
      </button>
      <aside className="desk-rail" id="studio-rail">
        {sidebar()}
        {!compact && <SidebarGrip />}
        {compact && hint && (
          <span aria-hidden="true" className="rail-caption" style={{ top: hint.center }}>
            {hint.name}
          </span>
        )}
      </aside>
      <dialog
        ref={drawer}
        className="nav-dialog mobile-nav"
        aria-label={nav}
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        {sidebar(true)}
      </dialog>
      <div className="desk-canvas">
        <header className="desk-header" data-loading={pending ? "true" : undefined}>
          <button
            aria-label={collapse}
            title={collapse}
            aria-controls="studio-rail"
            aria-expanded={!compact}
            className="icon-key fold-rail"
            onClick={() => {
              setHint(null);
              store("studio.sidebar", compact ? "wide" : "compact");
              setCompact(!compact);
            }}
          >
            <StudioIcon name="panel" size={19} />
          </button>
          <button
            aria-label={nav}
            className="icon-key show-drawer"
            aria-haspopup="dialog"
            onClick={(event) => {
              // WebKit does not focus buttons on pointer clicks. Set the modal return point explicitly.
              event.currentTarget.focus({ preventScroll: true });
              drawer.current?.showModal();
            }}
          >
            <StudioIcon name="menu" size={20} />
          </button>
          <div className="desk-trail">
            {pending ? (
              <StudioIcon name="clock" size={16} />
            ) : (
              section &&
              current?.path !== "/" && (
                <>
                  <span>{t(...section.title)}</span>
                  <StudioIcon name="right" size={14} />
                </>
              )
            )}
            <strong title={progress || undefined}>
              {progress || (current ? t(...current.labels) : "First LLM Studio")}
            </strong>
          </div>
          <div className="sr-only" role="status" aria-atomic="true">
            {progress}
          </div>
          <button
            className="jump-key"
            title={jump}
            aria-label={jump}
            aria-keyshortcuts="Meta+k Control+k"
            aria-haspopup="dialog"
            onClick={(event) => {
              event.currentTarget.focus({ preventScroll: true });
              openQuick();
            }}
          >
            <StudioIcon name="search" size={16} />
            <span>{jump}</span>
            <kbd>{mac ? "⌘ K" : "Ctrl K"}</kbd>
          </button>
          <div className="theme-choices" role="group" aria-label={appearance}>
            {paletteModes.map((item) => (
              <button
                key={item}
                type="button"
                aria-label={modeLabel(item)}
                aria-pressed={theme === item}
                title={modeLabel(item)}
                onClick={() => changeTheme(item)}
              >
                <StudioIcon name={modeIcons[item]} size={16} />
              </button>
            ))}
          </div>
          <label className="theme-mobile">
            <StudioIcon name={modeIcons[theme]} />
            <select
              aria-label={appearance}
              value={theme}
              onChange={(e) => changeTheme(e.target.value as Palette)}
            >
              {paletteModes.map((item) => (
                <option value={item} key={item}>
                  {modeLabel(item)}
                </option>
              ))}
            </select>
          </label>
          <label className="desk-language">
            <StudioIcon name="globe" size={16} />
            <select
              aria-label={dictionary.nav.language}
              value={locale}
              onChange={(e) => setLocale(APP_LOCALES.find((l) => l === e.currentTarget.value) ?? "zh-CN")}
            >
              {APP_LOCALES.map((l) => (
                <option key={l} value={l}>
                  {LOCALE_LABELS[l]}
                </option>
              ))}
            </select>
            <StudioIcon name="down" size={13} />
          </label>
        </header>
        <div className="desk-main" id="studio-content" tabIndex={-1} ref={content}>
          {children}
        </div>
      </div>
      <QuickSwitch dialog={quick} report={setPending} />
    </div>
  );
}
