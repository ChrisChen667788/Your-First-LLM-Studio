import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { useLocale } from "@/components/layout/LocaleProvider";
import { interfaceText } from "@/components/layout/workspace-routes";
import { PanelFocus } from "@/components/layout/PanelFocus";
import { StudioIcon } from "@/components/layout/StudioIcon";

type Cursor = { stamp: number; locked: boolean } | null;
type Inspector = { cursor: Cursor; set: React.Dispatch<React.SetStateAction<Cursor>> };
const Context = createContext<Inspector | null>(null);

export function usePlotCursor() {
  const shared = useContext(Context);
  const [cursor, set] = useState<Cursor>(null);
  return shared ?? { cursor, set };
}

export function PlotInspector({
  title,
  children,
  series,
}: {
  title: string;
  children: React.ReactNode;
  series: Array<Array<{ timestamp: string }>>;
}) {
  const { locale } = useLocale();
  const t = interfaceText(locale);
  const [cursor, set] = useState<Cursor>(null);
  const times = useMemo(() => {
    const buckets = new Set<number>();
    for (const points of series)
      for (const point of points) {
        const timestamp = Date.parse(point.timestamp);
        if (Number.isFinite(timestamp)) buckets.add(timestamp);
      }
    return [...buckets].sort((a, b) => a - b);
  }, [series]);
  const selected = cursor?.stamp ?? times.at(-1);
  const locked = !!cursor?.locked;
  const format = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      }),
    [locale],
  );
  const position = selected == null ? -1 : times.indexOf(selected);
  useEffect(() => {
    if (cursor && position < 0) set(null);
  }, [cursor, position]);

  const previous = t("上个采样点", "Previous sample", "上個取樣點", "이전 샘플", "前のサンプル");
  const next = t("下个采样点", "Next sample", "下個取樣點", "다음 샘플", "次のサンプル");
  const latest = t("回到最新", "Latest", "回到最新", "최신", "最新に戻る");
  const help = t(
    "在图中移动指针同步读数，点按或按空格固定，Esc 返回最新。",
    "Move across a chart to inspect the same instant. Click or press Space to pin. Esc returns to the latest sample.",
    "移動指標同步讀數，點按或按空格固定，Esc 返回最新。",
    "클릭 또는 스페이스로 고정하고 Esc로 최신 값을 봅니다.",
    "クリックかスペースで固定し、Esc で最新に戻ります。",
  );
  function step(button: HTMLButtonElement, offset: -1 | 1) {
    // WebKit doesn't focus a button on pointer clicks. Keep Escape inside the active inspector.
    button.focus({ preventScroll: true });
    const stamp = times[position + offset];
    if (position >= 0 && stamp !== undefined) set({ stamp, locked: true });
  }

  return (
    <section
      className="plot-inspector"
      aria-label={title}
      onKeyDown={(e) => {
        if (cursor && e.key === "Escape" && !e.nativeEvent.isComposing && !e.defaultPrevented) {
          e.preventDefault();
          set(null);
        }
      }}
    >
      <div className="plot-bar">
        <strong>
          <StudioIcon name="device" size={17} />
          {title}
        </strong>
        {selected != null && (
          <div className="plot-stepper" role="group" aria-label={title}>
            <button
              type="button"
              aria-label={previous}
              title={previous}
              aria-disabled={position <= 0}
              onClick={(event) => step(event.currentTarget, -1)}
            >
              <StudioIcon name="left" size={16} />
            </button>
            <time data-locked={locked} title={help}>
              <StudioIcon name={locked ? "lock" : "clock"} size={14} />
              {format.format(selected)}
              <span role="status" className="sr-only">
                {locked
                  ? t("已固定", "Pinned", "已固定", "고정됨", "固定済み") + " " + format.format(selected)
                  : ""}
              </span>
            </time>
            <button
              type="button"
              aria-label={next}
              title={next}
              aria-disabled={position < 0 || position >= times.length - 1}
              onClick={(event) => step(event.currentTarget, 1)}
            >
              <StudioIcon name="right" size={16} />
            </button>
            <button type="button" className="plot-follow" aria-disabled={!cursor} onClick={() => set(null)}>
              {latest}
            </button>
          </div>
        )}
        <PanelFocus panel=".plot-inspector" title={title} />
      </div>
      <div className="plot-samples">
        <Context.Provider value={{ cursor, set }}>{children}</Context.Provider>
      </div>
    </section>
  );
}
