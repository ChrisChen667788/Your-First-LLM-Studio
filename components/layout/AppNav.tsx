"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { APP_LOCALES, LOCALE_LABELS, useLocale } from "./LocaleProvider";

const primary = [
  ["/models", "模型", "Models"],
  ["/agent", "对话", "Chat"],
  ["/compare", "并排对比", "Compare"],
  ["/benchmarks", "评测", "Benchmarks"],
  ["/fine-tune", "微调", "Fine-tune"],
  ["/experiments", "实验记录", "Experiments"],
];
const secondary = [
  ["/retrieval", "知识检索", "Retrieval"],
  ["/workflows", "工作流", "Workflows"],
  ["/admin", "监控与设置", "Monitoring"],
  ["/release", "发布状态", "Release status"],
];

export function AppNav({ version }: { version?: string }) {
  const pathname = usePathname() ?? "/";
  const menu = useRef<HTMLDetailsElement>(null);
  const { locale, setLocale, dictionary } = useLocale();
  const english = locale === "en";
  const active = (href: string) => pathname === href || pathname.startsWith(href + "/");
  const close = () => { if (menu.current) menu.current.open = false; };
  useEffect(() => {
    close();
    const outside = (event: Event) => {
      if (!menu.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [pathname]);
  const link = ([href, zh, en]: string[]) => (
    <Link key={href} href={href} prefetch={false} aria-current={active(href) ? "page" : undefined}
      onClick={close}>{english ? en : href === "/agent" && !locale.startsWith("zh") ? dictionary.nav.agent : zh}</Link>
  );
  return (
    <nav className="studio-nav" aria-label={english ? "Main navigation" : "主导航"}>
      <div className="studio-nav-inner">
        <Link className="studio-mark" href="/" prefetch={false} aria-label="First LLM Studio">
          <svg aria-hidden="true" viewBox="0 0 32 32" width="28" height="28">
            <rect width="32" height="32" rx="8" fill="var(--action)" />
            <path d="M8 23V10h16M13 23v-8h8M18 23v-3h4" stroke="white" strokeWidth="2.4" fill="none" strokeLinejoin="round"/>
          </svg>
          First LLM Studio
        </Link>
        <div className="studio-tabs">{primary.map(link)}</div>
        <details ref={menu} className="studio-menu" onKeyDown={e=>{
          if (e.key === "Escape") { close(); menu.current?.querySelector("summary")?.focus(); }
        }}>
          <summary className={secondary.some(([href])=>active(href)) ? "current" : undefined}>
            <span className="menu-wide">{english ? "More" : "更多"}</span>
            <span className="menu-small">{english ? "Menu" : "菜单"}</span>
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="m3 5 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5"/></svg>
          </summary>
          <div className="menu-list">
            <div className="menu-small">{primary.map(link)}</div>
            {secondary.map(link)}
            {version && <small>{english ? "Source" : "源码版本"} v{version}</small>}
          </div>
        </details>
        <label className="studio-language">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true"><circle cx="8" cy="8" r="6.5"/><ellipse cx="8" cy="8" rx="3" ry="6.5"/><path d="M2 8h12"/></svg>
          <select value={locale} aria-label={dictionary.nav.language}
            onChange={e=>setLocale(APP_LOCALES.find(l=>l===e.currentTarget.value) ?? "zh-CN")}>
            {APP_LOCALES.map(l=><option key={l} value={l}>{LOCALE_LABELS[l]}</option>)}
          </select>
        </label>
      </div>
    </nav>
  );
}
