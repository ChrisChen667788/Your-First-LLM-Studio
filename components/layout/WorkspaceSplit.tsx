"use client";

import {
  Children,
  Fragment,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type CSSProperties,
} from "react";
import { useLocale } from "./LocaleProvider";
import { StudioIcon } from "./StudioIcon";
import { interfaceText } from "./workspace-routes";
import {
  applyPreset,
  defaultDock,
  normalizeDock,
  paneSize,
  readDock,
  resizeDock,
  type Dock,
  type Slot,
  type SplitId,
  type Preset,
} from "./workspace-sizing";

type Props = {
  layout: SplitId;
  className: string;
  children: ReactNode;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  lockOpen?: boolean;
  revealTarget?: string;
  lead?: ReactNode;
};
type Size = ReturnType<typeof paneSize>;
type Measure = Size["palette"];
type Text = ReturnType<typeof interfaceText>;

function foldLabel(t: Text, folded: boolean, label: string) {
  return (
    (folded ? t("展开", "Show", "展開", "펼치기", "開く") : t("收起", "Hide", "收合", "접기", "閉じる")) +
    " · " +
    label
  );
}

function ResizeRail({
  slot,
  enabled,
  measure,
  title,
  label,
  canFold,
  open,
  toggle,
  resize,
  reset,
  t,
}: {
  slot: Slot;
  enabled: boolean;
  measure: Measure;
  title: string;
  label: string;
  canFold: boolean;
  open: () => void;
  toggle: () => void;
  resize: (value: number | null, commit?: boolean) => void;
  reset: () => void;
  t: Text;
}) {
  const id = useId();
  const handle = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; width: number; pointer: number; grip: boolean } | null>(null);
  const [moving, setMoving] = useState(false);
  const { width, min, max, right, folded, limit } = measure;
  const direction = right ? -1 : 1;
  const fold = foldLabel(t, folded, label);
  const hint = t(
    "拖动调整宽度，双击还原。按 Enter 设置布局。",
    "Drag to resize. Double-click to reset. Press Enter for layout options.",
    "拖曳調整寬度，按兩下還原。按 Enter 設定配置。",
    "드래그하여 크기 조절, 더블 클릭하여 초기화, Enter로 레이아웃 설정.",
    "ドラッグで幅を変更、ダブルクリックでリセット、Enter で配置を設定。",
  );
  function cancel() {
    const previous = drag.current;
    if (!previous) return;
    drag.current = null;
    setMoving(false);
    resize(null);
    if (handle.current?.hasPointerCapture(previous.pointer))
      handle.current.releasePointerCapture(previous.pointer);
  }
  useLayoutEffect(() => {
    if (!enabled || folded) cancel();
    if (!moving) return;
    window.addEventListener("blur", cancel);
    return () => window.removeEventListener("blur", cancel);
  });

  return (
    <div
      className="ws-rail"
      data-slot={slot}
      hidden={!enabled}
      data-folded={folded || undefined}
      data-moving={moving}
      onPointerDown={(e) => {
        if (
          e.button !== 0 ||
          !e.isPrimary ||
          drag.current ||
          folded ||
          (e.target as Element).closest(".ws-fold")
        )
          return;
        e.preventDefault();
        handle.current?.focus({ preventScroll: true });
        handle.current?.setPointerCapture(e.pointerId);
        drag.current = {
          x: e.clientX,
          width,
          pointer: e.pointerId,
          grip: !!(e.target as Element).closest(".ws-grip"),
        };
        setMoving(true);
      }}
      onPointerMove={(e) => {
        const start = drag.current;
        if (!start || start.pointer !== e.pointerId) return;
        resize(limit(start.width + direction * (e.clientX - start.x)));
      }}
      onPointerUp={(e) => {
        const start = drag.current;
        if (!start || start.pointer !== e.pointerId) return;
        const end = limit(start.width + direction * (e.clientX - start.x));
        cancel();
        if (Math.abs(e.clientX - start.x) < 3 && start.grip) open();
        else if (end !== start.width) resize(end, true);
      }}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
    >
      <div
        className="ws-handle"
        ref={handle}
        role="separator"
        hidden={folded}
        aria-orientation="vertical"
        tabIndex={0}
        title={hint}
        aria-label={label}
        aria-describedby={id}
        aria-valuenow={width}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuetext={width + " px"}
        aria-keyshortcuts="ArrowLeft ArrowRight Home End Enter"
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.altKey || e.metaKey || e.ctrlKey) return;
          if (e.key === "Escape" && drag.current) {
            e.preventDefault();
            cancel();
            return;
          }
          if (drag.current) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            open();
            return;
          }
          const step = (e.shiftKey ? 32 : 8) * direction;
          const moves: Record<string, number> = {
            ArrowLeft: width - step,
            ArrowRight: width + step,
            Home: min,
            End: max,
          };
          if (Object.hasOwn(moves, e.key)) {
            e.preventDefault();
            const next = limit(moves[e.key]);
            if (next !== width) resize(next, true);
          }
        }}
        onDoubleClick={reset}
        onContextMenu={(e) => {
          e.preventDefault();
          open();
        }}
      />
      <span id={id} hidden>
        {hint}
      </span>
      <div className="ws-tools">
        {canFold && (
          <button
            type="button"
            aria-label={fold}
            title={fold}
            className="ws-fold"
            aria-expanded={!folded}
            onClick={toggle}
          >
            <StudioIcon name={right !== folded ? "right" : "left"} size={16} />
            {folded && <span>{label}</span>}
          </button>
        )}
        <div className="ws-grip">
          <button
            type="button"
            onClick={(e) => {
              if (folded || e.detail === 0) open();
            }}
            aria-label={title + " · " + label}
            aria-haspopup="dialog"
            title={title + " · " + label}
          >
            <svg viewBox="0 0 12 20" width="12" height="20" fill="currentColor" aria-hidden="true">
              {[5, 10, 15].map((y) => (
                <g key={y}>
                  <circle cx="4" cy={y} r="1.15" />
                  <circle cx="8" cy={y} r="1.15" />
                </g>
              ))}
            </svg>
          </button>
        </div>
        {moving && <span>{width} px</span>}
      </div>
    </div>
  );
}

// The miniature uses the actual, bounded panel sizes for this screen.
function LayoutGlyph({ size, span }: { size: Size; span: number }) {
  const scale = 68 / Math.max(1, span);
  const panel = size.folded ? 4 : Math.min(49, Math.max(8, Math.round(size.width * scale)));
  const palette = size.palette.rail
    ? size.palette.folded
      ? 4
      : Math.min(16, Math.max(7, Math.round(size.palette.width * scale)))
    : 0;
  const main = 68 - panel - 3 - (palette ? palette + 3 : 0);
  return (
    <svg width={80} height={46} viewBox="0 0 80 46" fill="none" aria-hidden="true">
      <rect x="1" y="1" width="78" height="44" rx="6" stroke="currentColor" opacity=".5" />
      <g transform={size.right ? undefined : "translate(80 0) scale(-1 1)"}>
        {palette > 0 && (
          <rect x="6" y="6" width={palette} height="34" rx="2.5" fill="currentColor" opacity=".55" />
        )}
        <rect
          x={74 - panel - 3 - main}
          y="6"
          width={main}
          height="34"
          rx="2.5"
          fill="currentColor"
          opacity=".14"
        />
        <rect x={74 - panel} y="6" width={panel} height="34" rx="2.5" fill="currentColor" opacity=".85" />
      </g>
    </svg>
  );
}

function WidthControl({
  name,
  label,
  measure,
  toggle,
  resize,
  t,
}: {
  name?: string;
  label: string;
  measure: Measure;
  toggle?: () => void;
  resize: (pixels: number) => void;
  t: Text;
}) {
  const id = useId();
  const { folded, width, min, max } = measure;
  return (
    <div className="ws-size">
      <div>
        <label htmlFor={id}>{label}</label>
        {!folded && <b>{width} px</b>}
        {toggle && (
          <button
            type="button"
            className="ws-visibility"
            aria-expanded={!folded}
            aria-label={foldLabel(t, folded, name ?? label)}
            onClick={toggle}
          >
            {folded
              ? t("展开", "Show", "展開", "펼치기", "開く")
              : t("收起", "Hide", "收合", "접기", "閉じる")}
          </button>
        )}
      </div>
      <input
        id={id}
        type="range"
        disabled={folded}
        style={{ "--progress": ((width - min) * 100) / Math.max(1, max - min) + "%" } as CSSProperties}
        min={min}
        max={max}
        step={1}
        value={width}
        aria-valuetext={width + " px"}
        onChange={(e) => resize(e.target.valueAsNumber)}
      />
    </div>
  );
}

// Keep the same keyed editor subtrees when switching sides, folding, or falling back to stacked panes.
export function WorkspaceSplit({
  layout,
  className,
  children,
  collapsed,
  onToggleCollapsed,
  lockOpen,
  revealTarget,
  lead,
  ...attrs
}: Props) {
  const { locale } = useLocale();
  const t = interfaceText(locale);
  const label = {
    workflow: t("节点设置", "Node settings", "節點設定", "노드 설정", "ノード設定"),
    draft: t("节点设置", "Node settings", "節點設定", "노드 설정", "ノード設定"),
    chat: t("模型与历史", "Models and history", "模型與歷史", "모델 및 기록", "モデルと履歴"),
    compare: t("对比模型", "Compared models", "比較模型", "비교 모델", "比較モデル"),
    retrieval: t("检索测试", "Test search", "檢索測試", "검색 테스트", "検索テスト"),
  }[layout];
  const palette = t("添加节点", "Add nodes", "新增節點", "노드 추가", "ノードを追加");
  const name = t("面板布局", "Panel layout", "面板配置", "패널 레이아웃", "パネルの配置");
  const presets: Record<Preset, string> = {
    editor: t("专注编辑", "Focus", "專注編輯", "집중", "集中"),
    balanced: t("均衡", "Balanced", "均衡", "균형", "標準"),
    details: t("宽面板", "Wide panel", "寬面板", "넓은 패널", "パネルを広く"),
  };
  const anchor = useRef<HTMLDivElement>(null);
  const options = useRef<HTMLDialogElement>(null);
  const origin = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const key = "studio.dock.v1." + layout;
  const [span, setSpan] = useState(0);
  const [saved, setSaved] = useState(defaultDock);
  const [editing, setEditing] = useState<Dock | null>(null);
  const [temporary, setTemporary] = useState(false);
  const [preview, setPreview] = useState<Dock | null>(null);
  const draft = layout === "draft";
  const canFold = !lockOpen && (collapsed === undefined || !!onToggleCollapsed);
  const dock = { ...saved, folded: canFold && (collapsed ?? saved.folded) };
  const size = paneSize(layout, span, preview ?? dock);
  const pendingDock = editing ?? dock;
  const pending = paneSize(layout, span, pendingDock);
  const fixedRight = layout === "workflow" || draft || layout === "retrieval";
  const active = size.enabled;

  useLayoutEffect(() => {
    const wrapper = anchor.current!;
    const observer = new ResizeObserver(([entry]) => setSpan(Math.floor(entry.contentRect.width)));
    setSpan(wrapper.clientWidth);
    observer.observe(wrapper);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    try {
      const next = readDock(localStorage.getItem(key), layout);
      if (revealTarget && next.folded && location.hash === "#" + revealTarget) {
        setSaved({ ...next, folded: false });
        requestAnimationFrame(() => document.getElementById(revealTarget)?.focus());
      } else setSaved(next);
      setTemporary(false);
    } catch {
      setSaved(defaultDock);
      setTemporary(true);
    }
    setPreview(null);
    options.current?.close();
  }, [key, layout, revealTarget]);
  useLayoutEffect(() => {
    if (!active) {
      setPreview(null);
      options.current?.close();
    }
  }, [active]);

  function save(value: Dock) {
    if (canFold && collapsed !== undefined && !!value.folded !== collapsed) onToggleCollapsed?.();
    const clean = normalizeDock(value, layout);
    setSaved(clean);
    try {
      const serialized = JSON.stringify(clean);
      if (serialized === JSON.stringify(defaultDock)) localStorage.removeItem(key);
      else localStorage.setItem(key, serialized);
      setTemporary(false);
    } catch {
      setTemporary(true);
    }
  }

  // A deep link must never resolve to the inside of a folded panel.
  useLayoutEffect(() => {
    if (!revealTarget || !active || !size.folded) return;
    const hash = "#" + revealTarget;
    function reveal() {
      save({ ...dock, folded: false });
      requestAnimationFrame(() => document.getElementById(revealTarget!)?.focus());
    }
    function followHash() {
      if (location.hash === hash) reveal();
    }
    function followLink(e: MouseEvent) {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if ((e.target as Element).closest("a")?.getAttribute("href") === hash) reveal();
    }
    document.addEventListener("click", followLink);
    window.addEventListener("hashchange", followHash);
    return () => {
      document.removeEventListener("click", followLink);
      window.removeEventListener("hashchange", followHash);
    };
  });

  function open() {
    const sheet = options.current;
    if (!sheet || sheet.open || !active) return;
    origin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setEditing(dock);
    sheet.showModal();
    sheet.querySelector<HTMLButtonElement>(".ws-heading button")?.focus({ preventScroll: true });
  }
  function rail(slot: Slot) {
    const main = slot === "panel";
    return (
      <ResizeRail
        key={slot}
        slot={slot}
        enabled={active}
        measure={main ? size : size.palette}
        title={name}
        label={main ? label : palette}
        t={t}
        canFold={!main || canFold}
        open={open}
        toggle={() =>
          save(main ? { ...dock, folded: !dock.folded } : { ...dock, paletteFolded: !dock.paletteFolded })
        }
        resize={(pixels, commit) => {
          if (pixels === null) {
            setPreview(null);
            return;
          }
          const next = resizeDock(dock, paneSize(layout, span, dock), slot, pixels);
          if (commit) save(next);
          else setPreview(next);
        }}
        reset={() => save(defaultDock)}
      />
    );
  }
  const panes = Children.toArray(children);
  const frame = (idx: number) => <Fragment key={idx}>{panes[idx]}</Fragment>;
  const last = panes.length - 1;
  const content = [frame(fixedRight ? last : 0), rail("panel"), frame(fixedRight ? last - 1 : 1)];
  const columns = [size.rail + "px", "minmax(0,1fr)"];
  if (!size.folded) columns.unshift(size.width + "px");
  if (draft) {
    content.push(rail("palette"), frame(0));
    columns.push(size.palette.rail + "px");
    if (!size.palette.folded) columns.push(size.palette.width + "px");
  }
  if (active ? size.right : fixedRight) {
    content.reverse();
    columns.reverse();
  }
  const preset = (id: Preset) => applyPreset(id, pendingDock, layout);
  const current =
    pending.folded && (!draft || pending.palette.folded)
      ? "editor"
      : pendingDock.width === null && !pendingDock.paletteWidth && !pending.folded && !pending.palette.folded
        ? (pendingDock.preset ?? "balanced")
        : null;
  return (
    <div
      {...attrs}
      ref={anchor}
      className={className + " ws-split"}
      tabIndex={-1}
      data-layout={layout}
      data-split={active || undefined}
      data-side={size.right ? "right" : "left"}
      data-flip={(active && dock.flip) || undefined}
      data-folded={(active && size.folded) || undefined}
      data-palette-folded={(active && size.palette.folded) || undefined}
      style={{ "--ws-columns": columns.join(" ") } as CSSProperties}
    >
      {lead}
      {content}
      <dialog
        className="ws-settings"
        aria-labelledby={titleId}
        ref={options}
        onKeyDown={(event) => {
          // WebKit can omit buttons from the native tab sequence. Include every visible
          // control even after collapsing a side, which disables its width slider.
          if (event.key !== "Tab" || event.metaKey || event.ctrlKey || event.altKey) return;
          const controls = Array.from(
            event.currentTarget.querySelectorAll<HTMLElement>("button:enabled, input:enabled"),
          ).filter((item) => item.tabIndex >= 0 && item.getClientRects().length > 0);
          if (!controls.length) return;
          const index = controls.indexOf(document.activeElement as HTMLElement);
          const next = index < 0 ? (event.shiftKey ? controls.length - 1 : 0) : index + (event.shiftKey ? -1 : 1);
          event.preventDefault();
          controls[(next + controls.length) % controls.length].focus();
        }}
        onClose={() => {
          setEditing(null);
          if (document.activeElement === document.body || !anchor.current?.contains(document.activeElement)) {
            const trigger = origin.current;
            const visible = trigger?.getClientRects().length
              ? trigger
              : trigger?.closest(".ws-rail")?.querySelector<HTMLElement>(".ws-fold");
            ((active && visible) || anchor.current)?.focus({ preventScroll: true });
          }
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) options.current?.close();
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (editing) save(editing);
            options.current?.close();
          }}
        >
          <div className="ws-heading">
            <h2 id={titleId}>
              <StudioIcon name="panel" size={18} />
              {name}
            </h2>
            <button
              type="button"
              aria-label={t("关闭", "Close", "關閉", "닫기", "閉じる")}
              onClick={() => options.current?.close()}
            >
              <StudioIcon name="close" size={17} />
            </button>
          </div>
          <div
            className="ws-presets"
            role="group"
            aria-label={t("布局预设", "Presets", "配置預設", "프리셋", "プリセット")}
          >
            {(Object.keys(presets) as Preset[]).map((id) => (
              <button
                type="button"
                key={id}
                data-preset={id}
                disabled={id === "editor" && !canFold}
                aria-pressed={current === id}
                onClick={() => setEditing(preset(id))}
              >
                <LayoutGlyph span={span} size={paneSize(layout, span, preset(id))} />
                {presets[id]}
              </button>
            ))}
          </div>
          <div className="ws-position">
            <span>
              {draft
                ? t("设置面板位置", "Settings position", "設定面板位置", "설정 패널 위치", "設定パネルの位置")
                : label}
            </span>
            <div className="ws-sides" role="group" aria-label={label}>
              {[false, true].map((right) => (
                <button
                  type="button"
                  key={String(right)}
                  aria-pressed={pending.right === right}
                  onClick={() => setEditing({ ...pendingDock, flip: fixedRight !== right })}
                >
                  <StudioIcon name="panel" size={16} />
                  {right
                    ? t("右侧", "Right", "右側", "오른쪽", "右側")
                    : t("左侧", "Left", "左側", "왼쪽", "左側")}
                </button>
              ))}
            </div>
          </div>
          <div className="ws-dimensions">
            <WidthControl
              name={label}
              label={draft ? label : t("面板宽度", "Panel width", "面板寬度", "패널 너비", "パネル幅")}
              measure={pending}
              t={t}
              toggle={canFold ? () => setEditing({ ...pendingDock, folded: !pending.folded }) : undefined}
              resize={(pixels) => setEditing(resizeDock(pendingDock, pending, "panel", pixels))}
            />
            {draft && (
              <WidthControl
                label={palette}
                measure={pending.palette}
                t={t}
                toggle={() => setEditing({ ...pendingDock, paletteFolded: !pending.palette.folded })}
                resize={(pixels) => setEditing(resizeDock(pendingDock, pending, "palette", pixels))}
              />
            )}
          </div>
          <small>
            {temporary
              ? t(
                  "设置仅在当前页面有效",
                  "Settings apply only to this page",
                  "設定僅在本頁有效",
                  "이 페이지에서만 적용됩니다",
                  "このページのみ有効です",
                )
              : t(
                  "应用后保存在此浏览器",
                  "Saved in this browser when applied",
                  "套用後儲存在此瀏覽器",
                  "적용하면 이 브라우저에 저장됩니다",
                  "適用するとこのブラウザに保存されます",
                )}
          </small>
          <div className="ws-actions">
            <button type="button" onClick={() => setEditing(defaultDock)}>
              <StudioIcon name="reset" size={16} />
              {t("恢复默认", "Reset", "還原預設", "초기화", "リセット")}
            </button>
            <button type="submit">{t("应用", "Apply", "套用", "적용", "適用")}</button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
