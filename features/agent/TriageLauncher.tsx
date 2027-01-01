"use client";
import { forwardRef, useImperativeHandle, useRef, useState, useEffect } from "react";
import type { AgentTurn } from "./session-model";
import { triageText } from "./triage-text";
import { deferredPanel } from "./continuation-panel";
import { LocateLauncher } from "./LocateLauncher";
import { CrossoverLauncher } from "./CrossoverLauncher";
import css from "./Triage.module.css";

const { Panel: Desk, prepare: prepareDesk } = deferredPanel(() => import("./TriageDesk"));
export type TriageHandle = { open: (turn: AgentTurn, trigger: HTMLButtonElement) => void };
export type TriageProps = {
  locale: string;
  scope?: string;
  sessionId?: string;
  turns: AgentTurn[];
  originalInput: string;
};
export const TriageLauncher = forwardRef<TriageHandle, TriageProps>(function TriageLauncher(props, ref) {
  const c = triageText(props.locale);
  const modal = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const [opened, start] = useState<{ turn?: AgentTurn }>();
  function open(button: HTMLButtonElement, turn?: AgentTurn) {
    trigger.current = button;
    start({ turn });
  }
  useImperativeHandle(ref, () => ({ open: (turn, button) => open(button, turn) }), []);
  useEffect(() => {
    if (opened && !modal.current?.open) modal.current?.showModal();
  }, [opened]);
  return (
    <>
      <div className={css.launch} style={{ flexWrap: "wrap", gap: 8 }}>
        <CrossoverLauncher locale={props.locale} scope={props.scope} />
        <LocateLauncher locale={props.locale}/>
        <button
          type="button"
          className="cc-link"
          data-triage-open=""
          onFocus={prepareDesk}
          onPointerEnter={prepareDesk}
          aria-haspopup="dialog"
          onClick={(e) => open(e.currentTarget)}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            aria-hidden
          >
            <circle cx="8.5" cy="8.5" r="5.6" />
            <path d="m13 13 4 4M6 8.5h5M8.5 6v5" />
          </svg>
          {c.title}
        </button>
      </div>
      {opened && (
        <dialog
          ref={modal}
          className={css.dialog}
          aria-label={c.title}
          data-triage-dialog=""
          onClose={() => {
            start(undefined);
            trigger.current?.focus();
          }}
        >
          <div className={css.top}>
            <strong>{c.title}</strong>
            <button
              type="button"
              className="cc-button"
              data-triage-close=""
              onClick={() => modal.current?.close()}
            >
              {c.close}
            </button>
          </div>
          <div className={css.body}>
            <Desk {...props} initial={opened.turn} />
          </div>
        </dialog>
      )}
    </>
  );
});
