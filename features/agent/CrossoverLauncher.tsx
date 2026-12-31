"use client";
import { useRef, useState } from "react";
import { deferredPanel } from "./continuation-panel";
import { crossCopy } from "./crossover-copy";
import type { Incident } from "./crossover-decision";
import layout from "./Triage.module.css";
import ui from "./Crossover.module.css";
const { Panel, prepare } = deferredPanel(() => import("./CrossoverDesk"));
export function CrossoverLauncher({
  locale,
  incident,
  scope,
}: {
  locale: string;
  incident?: Incident;
  scope?: string;
}) {
  const c = crossCopy(locale),
    t = c.t;
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        ref={trigger}
        aria-haspopup="dialog"
        className={incident ? "cc-button" : "cc-link"}
        data-cross-open={incident ? "case" : "direct"}
        onFocus={prepare}
        onPointerEnter={prepare}
        onClick={() => {
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        <svg
          width="16"
          height="16"
          fill="none"
          viewBox="0 0 20 20"
          aria-hidden="true"
          stroke="currentColor"
          strokeWidth="1.55"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M3 4h3c5 0 3 12 8 12h3m-3-3 3 3-3 3M3 16h3q1.5 0 2.5-2M12 6q1-2 2-2h3m-3-3 3 3-3 3" />
        </svg>
        {incident
          ? t(
              "加入日常工作，比较换模方案",
              "Compare with daily work",
              "加入日常工作，比較換模方案",
              "일상 작업과 함께 비교",
              "普段の作業と合わせて比較",
            )
          : c.title}
      </button>
      <dialog
        className={layout.dialog + " " + ui.dialog}
        ref={dialog}
        data-cross-dialog=""
        aria-label={c.title}
        onClose={(event) => {
          // React bubbles dialog close to the enclosing case dialog. Preserve that investigation.
          event.stopPropagation();
          setOpen(false);
          trigger.current?.focus();
        }}
      >
        <div className={layout.top}>
          <strong>{c.title}</strong>
          <button type="button" className="cc-button" data-cross-close="" onClick={() => dialog.current?.close()}>
            {c.close}
          </button>
        </div>
        {open && (
          <div className={layout.body}>
            <Panel
              key={JSON.stringify([scope, incident?.key])}
              scope={scope}
              locale={locale}
              incident={incident}
            />
          </div>
        )}
      </dialog>
    </>
  );
}
