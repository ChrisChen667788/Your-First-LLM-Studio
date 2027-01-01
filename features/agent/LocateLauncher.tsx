"use client";
import { useRef, useState } from "react";
import { interfaceText } from "@/components/layout/workspace-routes";
import { normalizeLocale } from "@/lib/i18n";
import { deferredPanel } from "./continuation-panel";
import css from "./Triage.module.css";
const { Panel, prepare } = deferredPanel(() => import("./LocateStart"));
export function LocateLauncher({ locale }: { locale: string }) {
  const t = interfaceText(normalizeLocale(locale));
  const title = t("旧错复测", "Retest a failure", "舊錯複測", "오류 재검사", "過去の誤りを再テスト");
  const [open, set] = useState(false);
  const button = useRef<HTMLButtonElement>(null),
    dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        className="cc-link"
        type="button"
        ref={button}
        aria-haspopup="dialog"
        data-lc-launch=""
        onFocus={prepare}
        onPointerEnter={prepare}
        onClick={() => {
          set(true);
          dialog.current?.showModal();
        }}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 20 20"
          strokeWidth="1.6"
          stroke="currentColor"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path d="M3 8a7 7 0 1 1 1.3 6.1M3 4v4h4m0 2 2 2 4-4" />
        </svg>
        {title}
      </button>
      <dialog
        ref={dialog}
        aria-label={title}
        data-lc-dialog=""
        className={css.dialog}
        onClose={() => {
          set(false);
          button.current?.focus();
        }}
      >
        <div className={css.top}>
          <strong>{title}</strong>
          <button type="button" data-lc-exit="" className="cc-button" onClick={() => dialog.current?.close()}>
            {t("关闭", "Close", "關閉", "닫기", "閉じる")}
          </button>
        </div>
        {open && (
          <div className={css.body}>
            <Panel locale={locale} />
          </div>
        )}
      </dialog>
    </>
  );
}
