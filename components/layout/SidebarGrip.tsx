"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocale } from "./LocaleProvider";
import { interfaceText } from "./workspace-routes";

const initial = 218;
const limits = { min: 198, max: 298 };
const key = "studio.sidebar.width";
const clamp = (v: number) => Math.round(Math.max(limits.min, Math.min(limits.max, v)));

/** Resize the navigation independently of the editor. Never record pointer paths. */
export function SidebarGrip() {
  const { locale } = useLocale();
  const t = interfaceText(locale);
  const title = t(
    "调整侧栏宽度，双击复原",
    "Resize sidebar. Double-click to reset",
    "調整側欄寬度，按兩下還原",
    "사이드바 너비 조절. 두 번 클릭하여 복원",
    "サイドバーの幅を調整。ダブルクリックで戻す",
  );
  const help = t(
    "方向键每次调整 8 像素，按住 Shift 调整 32 像素。Enter 复原，Esc 取消拖动。",
    "Use the arrow keys for 8 px steps, or Shift and arrows for 32 px. Enter resets. Esc cancels a drag.",
    "方向鍵每次調整 8 像素，按住 Shift 調整 32 像素。Enter 還原，Esc 取消拖曳。",
    "방향키로 8px, Shift와 함께 32px씩 조절합니다. Enter로 복원하고 Esc로 드래그를 취소합니다.",
    "矢印キーで 8px、Shift と矢印キーで 32px ずつ調整します。Enter で元に戻し、Esc でドラッグを取り消します。",
  );
  const [size, setSize] = useState(initial);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; width: number; pointer: number; handle: HTMLElement } | null>(null);
  const apply = useCallback((value: number, persist = true) => {
    const width = clamp(value);
    document.documentElement.style.setProperty("--sidebar-size", width + "px");
    setSize(width);
    if (persist)
      try {
        localStorage.setItem(key, String(width));
      } catch {
        /* session only */
      }
  }, []);
  const cancel = useCallback(() => {
    const session = drag.current;
    if (!session) return;
    drag.current = null;
    if (session.handle.hasPointerCapture(session.pointer))
      session.handle.releasePointerCapture(session.pointer);
    apply(session.width, false);
    setDragging(false);
  }, [apply]);
  useLayoutEffect(() => {
    if (!dragging) return;
    const wide = matchMedia("(min-width: 1151px)");
    window.addEventListener("blur", cancel);
    wide.addEventListener("change", cancel);
    return () => {
      window.removeEventListener("blur", cancel);
      wide.removeEventListener("change", cancel);
      if (drag.current)
        document.documentElement.style.setProperty("--sidebar-size", drag.current.width + "px");
    };
  }, [dragging, cancel]);
  useEffect(() => {
    try {
      const width = Number(localStorage.getItem(key));
      if (Number.isFinite(width) && width > 0) apply(width, false);
    } catch {
      /* private browsing */
    }
  }, [apply]);
  return (
    <>
      <span id="sidebar-keys" hidden>
        {help}
      </span>
      <div
        className="rail-grip"
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-valuemin={limits.min}
        aria-valuemax={limits.max}
        aria-valuenow={size}
        aria-valuetext={size + " px"}
        aria-label={title}
        aria-describedby="sidebar-keys"
        data-dragging={dragging || undefined}
        data-width={size + " px"}
        title={title}
        onKeyDown={(e) => {
          if (e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return;
          if (drag.current) {
            if (e.key === "Escape" || e.key === "Tab") cancel();
            if (e.key !== "Tab") e.preventDefault();
            return;
          }
          const step = e.shiftKey ? 32 : 8;
          const target = {
            ArrowLeft: size - step,
            ArrowRight: size + step,
            Home: limits.min,
            End: limits.max,
            Enter: initial,
          };
          if (Object.prototype.hasOwnProperty.call(target, e.key)) {
            e.preventDefault();
            apply(target[e.key as keyof typeof target]);
          }
        }}
        onDoubleClick={() => apply(initial)}
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary || drag.current) return;
          e.currentTarget.focus({ preventScroll: true });
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, width: size, pointer: e.pointerId, handle: e.currentTarget };
          setDragging(true);
        }}
        onPointerMove={(e) => {
          if (drag.current?.pointer === e.pointerId && e.currentTarget.hasPointerCapture(e.pointerId)) {
            apply(drag.current.width + e.clientX - drag.current.x, false);
          }
        }}
        onPointerUp={(e) => {
          if (drag.current?.pointer === e.pointerId && e.currentTarget.hasPointerCapture(e.pointerId)) {
            apply(drag.current.width + e.clientX - drag.current.x);
            drag.current = null;
            setDragging(false);
          }
        }}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
      />
    </>
  );
}
