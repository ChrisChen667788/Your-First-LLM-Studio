"use client";

import { useEffect, useState, type ComponentType } from "react";
import { interfaceText } from "@/components/layout/workspace-routes";
import { normalizeLocale } from "@/lib/i18n";

// Restoring a saved study used to cross two serial Suspense fallbacks. Keep
// splitting the bundles, but mount each panel as soon as its module resolves.
// The module promise holds code only, never a user's selection or session.
export function deferredPanel<P extends { locale: string }>(load: () => Promise<{ default: ComponentType<P> }>) {
  let request: ReturnType<typeof load> | undefined;
  const get = () =>
    (request ??= load().catch((error) => {
      request = undefined;
      throw error;
    }));
  function Panel(props: P) {
    const t = interfaceText(normalizeLocale(props.locale));
    const [View, setView] = useState<ComponentType<P>>();
    const [failed, fail] = useState(false);
    useEffect(() => {
      if (failed) return;
      let live = true;
      void get().then(
        (mod) => {
          if (live) setView(() => mod.default);
        },
        () => {
          if (live) fail(true);
        },
      );
      return () => {
        live = false;
      };
    }, [failed]);
    if (View) return <View {...props} />;
    if (!failed)
      return <p role="status">{t("正在打开…", "Opening…", "正在開啟…", "여는 중…", "開いています…")}</p>;
    return (
      <div role="alert">
        {t(
          "面板加载失败。",
          "Could not load this panel.",
          "面板載入失敗。",
          "패널을 열 수 없습니다.",
          "パネルを読み込めませんでした。",
        )}
        <button type="button" className="cc-link" onClick={() => fail(false)}>
          {t("重试", "Retry", "重試", "다시 시도", "再試行")}
        </button>
      </div>
    );
  }
  return {
    Panel,
    prepare: () => {
      void get().catch(() => {});
    },
  };
}
