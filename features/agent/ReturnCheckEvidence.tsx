"use client";
import { useState } from "react";
import type { ReturnCopy } from "./return-check-copy";
import {
  effortFields,
  evidenceTotals,
  linkedTask,
  taskKey,
  type EvidenceEffort,
  type ExcerptSupplement,
  type Chance,
  type Task,
} from "./return-check-ledger";
import ui from "./ReturnCheckDesk.module.css";

type Props = {
  c: ReturnCopy;
  chance: Chance;
  task: Task;
  source?: ExcerptSupplement;
  busy: boolean;
  go: (key: string) => void;
  save: (costs: EvidenceEffort, confirmed: boolean) => void;
  unlink: () => void;
};
const costLabel = (field: (typeof effortFields)[number], c: ReturnCopy) =>
  c[field === "check" ? "verifyTime" : field];

function Context({ c, source }: { c: ReturnCopy; source: ExcerptSupplement }) {
  return (
    <div className={ui.stats}>
      <span>
        {c.regions} <b>{source.regions}</b>
      </span>
      <span>
        {c.gaps} <b>{source.gaps}</b>
      </span>
      {source.sameAttempt && <small>{c.copyOnly}</small>}
    </div>
  );
}

export function ReturnCheckEvidence({ c, chance, task, source, busy, go, save, unlink }: Props) {
  const linked = task.evidence;
  const original = source && linkedTask(chance, source.token);
  const [costs, setCosts] = useState(() => ({
    prepare: String(linked?.effort.prepare ?? ""),
    check: String(linked?.effort.check ?? ""),
    correct: String(linked?.effort.correct ?? ""),
  }));
  const [confirmed, confirm] = useState(false);
  const [editing, edit] = useState(false);
  const [warning, warn] = useState(false);
  if (!source && !linked) return null;
  const summary = evidenceTotals(chance);
  const invalid = effortFields.some(
    (k) => costs[k] !== "" && (!/^(?:0|[1-9]\d{0,7})$/.test(costs[k]) || Number(costs[k]) > 31536000),
  );
  const known = (raw: string) => (raw === "" ? undefined : Number(raw));
  const id = taskKey(chance, task.number);
  return (
    <section className={ui.card} data-rc-evidence="" aria-label={c.evidence}>
      <div className={ui.row}>
        <strong>
          {c.evidence} · {id}
        </strong>
        <span>
          {c.forecast} · {c[task.planned]}
        </span>
      </div>
      {linked && (
        <div className={ui.band} data-rc-linked="">
          <strong>{c.linked}</strong>
          <Context c={c} source={linked} />
          <div className={ui.stats}>
            {effortFields.map((k) => (
              <span key={k}>
                {costLabel(k, c)} <b data-rc-recorded={k}>{linked.effort[k] ?? "—"}</b>
              </span>
            ))}
          </div>
          {warning && <small role="alert">{c.unlinkHint}</small>}
          <div className={ui.row}>
            <button
              type="button"
              className="cc-link"
              disabled={busy}
              data-rc-unlink=""
              onClick={() => {
                confirm(false);
                edit(false);
                if (warning) unlink();
                else warn(true);
              }}
            >
              {warning ? c.unlinkNow : c.unlink}
            </button>
            {warning && (
              <button
                type="button"
                className="cc-button"
                disabled={busy}
                data-rc-unlink-cancel=""
                onClick={() => warn(false)}
              >
                {c.cancel}
              </button>
            )}
          </div>
        </div>
      )}
      {source &&
        !warning &&
        (original && original.number !== task.number ? (
          <div className={ui.row}>
            <span>{c.linkedElsewhere}</span>
            <button
              type="button"
              className="cc-link"
              data-rc-duplicate=""
              disabled={busy}
              onClick={() => go(taskKey(chance, original.number))}
            >
              {taskKey(chance, original.number)}
            </button>
          </div>
        ) : linked && source.token !== linked.token ? (
          <small>{c.differentLink}</small>
        ) : linked && !editing ? (
          <button
            type="button"
            data-rc-edit-link=""
            className="cc-button"
            disabled={busy}
            onClick={() => edit(true)}
          >
            {c.updateLink}
          </button>
        ) : (
          <>
            <Context c={c} source={source} />
            <small>{c.costHint}</small>
            <div className={ui.grid}>
              {effortFields.map((k) => (
                <label key={k}>
                  {costLabel(k, c)}
                  <input
                    data-rc-cost={k}
                    autoComplete="off"
                    spellCheck={false}
                    inputMode="numeric"
                    maxLength={8}
                    disabled={busy}
                    value={costs[k]}
                    onChange={(e) => {
                      setCosts({ ...costs, [k]: e.target.value });
                      confirm(false);
                    }}
                  />
                </label>
              ))}
            </div>
            {invalid && <small role="alert">{c.invalidTime}</small>}
            <label>
              <input
                type="checkbox"
                data-rc-link-confirm=""
                checked={confirmed}
                disabled={busy || invalid}
                onChange={(e) => confirm(e.target.checked)}
              />{" "}
              {c.confirmLink}
            </label>
            <button
              type="button"
              data-rc-link=""
              className="cc-primary"
              disabled={busy || !confirmed || invalid}
              onClick={() => {
                save(
                  { prepare: known(costs.prepare), check: known(costs.check), correct: known(costs.correct) },
                  confirmed,
                );
                confirm(false);
                edit(false);
              }}
            >
              {linked ? c.updateLink : c.attach}
            </button>
          </>
        ))}
      <small>{c.linkPrivacy}</small>
      {summary.deliveries > 0 && (
        <div className={ui.stack}>
          <strong>
            {c.deliveryCount} · <b data-rc-deliveries="">{summary.deliveries}</b>
          </strong>
          <div className={ui.stats}>
            {summary.stages.map(({ field: k, known, missing }) => (
              <span key={k}>
                {costLabel(k, c)} <b>{missing === summary.deliveries ? "—" : known}</b>
                {missing > 0 && (
                  <small>
                    {" "}
                    · {c.missingTime} {missing}
                  </small>
                )}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
