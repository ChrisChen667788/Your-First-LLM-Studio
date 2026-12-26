"use client";

import { interfaceText } from "./workspace-routes";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from "react";
import {
  APP_LOCALES,
  LOCALE_LABELS,
  getDictionary,
  preferredLocale,
  type AppLocale
} from "@/lib/i18n";

type LocaleContextValue = {
  locale: AppLocale;
  setLocale: (locale: AppLocale) => void;
  dictionary: ReturnType<typeof getDictionary>;
};

const LocaleContext = createContext<LocaleContextValue | null>(null);

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<AppLocale>("zh-CN");

  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem("agent-ui-locale");
    } catch { /* Storage may be disabled in a private window. */ }
    setLocaleState(preferredLocale(stored, navigator.languages?.length ? navigator.languages : [navigator.language]));
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  // Never persist the server default over an explicit choice during hydration.
  const setLocale = useCallback((next: AppLocale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem("agent-ui-locale", next);
    } catch { /* The language can still be changed for the active tab. */ }
  }, []);

  const value = useMemo(
    () => ({
      locale,
      setLocale,
      dictionary: getDictionary(locale)
    }),
    [locale, setLocale]
  );

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale() {
  const value = useContext(LocaleContext);
  if (!value) {
    throw new Error("useLocale must be used inside LocaleProvider.");
  }
  return value;
}

export { APP_LOCALES, LOCALE_LABELS };

/** A stable formatter for effects, callbacks and inline five-language labels. */
export function useInterfaceText() {
  const { locale } = useLocale();
  return useMemo(() => interfaceText(locale), [locale]);
}
