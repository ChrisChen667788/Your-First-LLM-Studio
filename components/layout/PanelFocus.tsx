"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { useLocale } from "./LocaleProvider";
import { StudioIcon } from "./StudioIcon";
import { interfaceText } from "./workspace-routes";

/** Enlarge the existing surface in place. Do not remount editors, charts or pending requests. */
export function PanelFocus({ panel, title }: { panel: string; title: string }) {
  const { locale } = useLocale();
  const t = interfaceText(locale);
  const button = useRef<HTMLButtonElement>(null);
  const returnPoint = useRef<{ left: number; top: number } | null>(null);
  const [active, setActive] = useState(false);
  const caption = active
    ? t("还原面板", "Restore panel", "還原面板", "패널 복원", "パネルを戻す")
    : t("放大面板", "Maximize panel", "放大面板", "패널 확대", "パネルを最大化");

  useLayoutEffect(() => {
    // Restore after React has completed its own selection restoration for this commit.
    if (!active) {
      if (returnPoint.current) {
        // A tall panel leaves the document flow while maximized. The browser may clamp scrollY.
        window.scrollTo({ ...returnPoint.current, behavior: "instant" });
        button.current?.focus({ preventScroll: true });
        returnPoint.current = null;
      }
      return;
    }
    const trigger = button.current;
    const surface = trigger?.closest<HTMLElement>(panel);
    if (!surface || !trigger) return;
    const prior = ["role", "aria-modal", "aria-label", "popover"].map(
      (key) => [key, surface.getAttribute(key)] as const,
    );
    const scroll = surface.scrollTop;
    returnPoint.current ??= { left: window.scrollX, top: window.scrollY };
    const leavePage = () => {
      // History and in-page anchors own their scroll position.
      returnPoint.current = null;
      setActive(false);
    };
    const muted: HTMLElement[] = [];
    surface.dataset.studioFocus = "true";
    surface.setAttribute("role", "dialog");
    surface.setAttribute("aria-modal", "true");
    surface.setAttribute("aria-label", title);
    if (typeof surface.showPopover === "function") {
      surface.setAttribute("popover", "manual");
      surface.showPopover();
    }
    // Keep every other branch out of keyboard navigation, including other toolbars.
    for (let node: HTMLElement | null = surface; node && node !== document.body; node = node.parentElement) {
      for (const sibling of Array.from(node.parentElement?.children ?? [])) {
        if (sibling !== node && sibling instanceof HTMLElement && !sibling.inert) {
          sibling.inert = true;
          muted.push(sibling);
        }
      }
    }
    surface.scrollTop = 0;
    trigger.focus({ preventScroll: true });
    const keyboard = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229 || e.defaultPrevented || document.querySelector("dialog[open]"))
        return;
      if (e.key === "Escape" && !e.repeat) {
        if (e.target instanceof HTMLInputElement && e.target.type === "search" && e.target.value) return;
        e.preventDefault();
        setActive(false);
      }
      if (e.key !== "Tab") return;
      const focusable = Array.from(
        surface.querySelectorAll<HTMLElement>(
          "a[href], button, input, textarea, select, summary, [tabindex], [contenteditable=true]",
        ),
      ).filter(
        (el) =>
          el.tabIndex >= 0 &&
          !el.matches(":disabled") &&
          !el.closest("[inert]") &&
          el.getClientRects().length &&
          getComputedStyle(el).visibility !== "hidden",
      );
      const from = focusable.indexOf(document.activeElement as HTMLElement);
      if (from < 0 || from === (e.shiftKey ? 0 : focusable.length - 1)) {
        e.preventDefault();
        (focusable[e.shiftKey ? focusable.length - 1 : 0] ?? trigger).focus();
      }
    };
    function leave(e: MouseEvent) {
      if (
        e.target instanceof Element &&
        e.target.closest('a[href]:not([download], [target="_blank"])') &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.shiftKey &&
        !e.altKey
      )
        leavePage();
    }
    surface.addEventListener("click", leave);
    window.addEventListener("keydown", keyboard);
    window.addEventListener("hashchange", leavePage);
    window.addEventListener("popstate", leavePage);
    return () => {
      surface.removeEventListener("click", leave);
      window.removeEventListener("keydown", keyboard);
      window.removeEventListener("hashchange", leavePage);
      window.removeEventListener("popstate", leavePage);
      muted.forEach((el) => {
        el.inert = false;
      });
      if (typeof surface.hidePopover === "function" && surface.matches(":popover-open"))
        surface.hidePopover();
      delete surface.dataset.studioFocus;
      for (const [key, value] of prior) {
        if (value === null) surface.removeAttribute(key);
        else surface.setAttribute(key, value);
      }
      surface.scrollTop = scroll;
    };
  }, [active, panel, title]);

  return (
    <button
      type="button"
      ref={button}
      className="pane-focus"
      aria-label={caption + " · " + title}
      title={caption + (active ? " · Esc" : "")}
      aria-keyshortcuts={active ? "Escape" : undefined}
      aria-expanded={active}
      onClick={() => setActive((value) => !value)}
    >
      <StudioIcon name={active ? "shrink" : "expand"} size={17} />
      {active && <span>{caption}</span>}
    </button>
  );
}
