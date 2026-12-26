"use client";

import { useSyncExternalStore } from "react";
import { useInterfaceText } from "./LocaleProvider";

type Surface = "models" | "events" | "windows";
const transient = new Map<Surface, boolean>();
const changed = "studio:density";
const preference = (scope: Surface) => "studio.density." + scope;

function read(scope: Surface) {
  if (transient.has(scope)) return transient.get(scope)!;
  try {
    return localStorage.getItem(preference(scope)) === "compact";
  } catch {
    return false;
  }
}

function subscribe(notify: () => void) {
  window.addEventListener(changed, notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener(changed, notify);
    window.removeEventListener("storage", notify);
  };
}

/** Density is local to a surface. Never reset the selection, filters or editor. */
export function RowDensity({ scope }: { scope: Surface }) {
  const ui = useInterfaceText();
  const compact = useSyncExternalStore(subscribe, () => read(scope), () => false);
  const label = ui("紧凑行距", "Compact rows", "緊湊列距", "행 간격 좁게", "行間を詰める");
  function toggle() {
    try {
      localStorage.setItem(preference(scope), compact ? "normal" : "compact");
      transient.delete(scope);
    } catch {
      transient.set(scope, !compact);
    }
    window.dispatchEvent(new Event(changed));
  }
  return (
    <button type="button" className="row-density" aria-label={label} aria-pressed={compact}
      title={compact ? ui("恢复标准行距", "Restore standard rows", "還原標準列距", "기본 행 간격 복원", "標準の行間に戻す") : label}
      onClick={toggle}>
      <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="1.6">
        <path d="M3 8.5h14M3 11.5h14"/>
        <path d={compact ? "M7 4.5 10 2l3 2.5M7 15.5l3 2.5 3-2.5" : "M7 3l3 2.5L13 3M7 17l3-2.5 3 2.5"}/>
      </svg>
    </button>
  );
}
