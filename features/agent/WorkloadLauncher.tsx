"use client";
import { useState, useRef } from "react";
import { workCopy } from "./workload-copy";
import { deferredPanel } from "./continuation-panel";
import type { Week } from "./crossover-types";
import type { Receipt } from "./crossover-return";
import type { Exception } from "./workload-trial";
import frame from "./Triage.module.css";
import ui from "./Crossover.module.css";
import styles from "./Workload.module.css";
const { Panel, prepare } = deferredPanel(() => import("./WorkloadDesk"));
export type JournalProps = {
  locale: string;
  week: Week;
  candidate: string;
  receipt?: Receipt;
  sample: boolean;
  exception?: Exception;
  onCarry: (v?: Exception) => void;
  checklist: import("./adoption-types").Check[];
  onChecklist: (v: import("./adoption-types").Check[]) => void;
};
export function WorkloadLauncher(props: JournalProps) {
  const c = workCopy(props.locale),
    demo = props.sample || !props.receipt;
  const [active, set] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null),
    button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={button}
        className={demo ? "cc-button" : "cc-primary"}
        type="button"
        aria-haspopup="dialog"
        data-use-open={demo ? "example" : "personal"}
        onFocus={prepare}
        onPointerEnter={prepare}
        onClick={() => {
          set(true);
          dialog.current?.showModal();
        }}
      >
        {demo ? c.try : c.open}
      </button>
      <dialog
        ref={dialog}
        data-use-dialog=""
        className={[frame.dialog, ui.dialog, styles.journal].join(" ")}
        aria-label={c.title}
        onClose={(e) => {
          e.stopPropagation();
          button.current?.focus();
        }}
      >
        <div className={frame.top}>
          <strong>{c.title}</strong>
          <button type="button" className="cc-button" data-use-close="" onClick={() => dialog.current?.close()}>
            {c.close}
          </button>
        </div>
        {active && (
          <div className={frame.body}>
            <Panel {...props} sample={demo} />
          </div>
        )}
      </dialog>
    </>
  );
}
