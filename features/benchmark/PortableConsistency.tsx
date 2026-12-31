"use client";
import { useMemo, useState, useId } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { consistencyText } from "./portable-consistency-text";
import { consistencyReport } from "./portable-consistency";
import type { PortablePlan } from "./portable-types";
import type { ScoredReply } from "./portable-review";
import { saveLocal } from "./PortableQueue";
import css from "./PortableReview.module.css";

type Props = { plan: PortablePlan; rows: ScoredReply[]; onPick: (lines: number[]) => void; locked: boolean };
const sides = ["A", "B"] as const;
function ConsistencyBody({ plan, rows, onPick, locked }: Props) {
  const c = consistencyText(useInterfaceText());
  const report = useMemo(() => consistencyReport(plan, rows), [plan, rows]);
  const [preview, setPreview] = useState<string>();
  const [saved, setSaved] = useState<{ raw: string; status: "ok" | "failed" }>();
  const { summary, raw, picks } = report;
  const id = useId();
  return (
    <>
      <p>{c.description}</p>
      <div className={css.scores}>
        {sides.map((side) => (
          <div key={side} className={css.tile} data-consistency-side={side}>
            <b>
              {side} · {c.independent} {summary[side].independent}
            </b>
            <span>
              {c.repeated} {summary[side].repeatedGroups}
            </span>
            <span>
              {c.flip} {summary[side].flips}
            </span>
            <span>
              {c.value} {summary[side].values}
            </span>
            <span>
              {c.layout} {summary[side].layout}
            </span>
            <span>
              {c.unparsed} {summary[side].unparsed}
            </span>
          </div>
        ))}
      </div>
      <p className={css.note}>{locked ? c.locked : c.note}</p>
      <div className={css.actions}>
        <button
          type="button"
          className="analysis-action"
          data-consistency-pick=""
          disabled={locked || !picks.length}
          onClick={() => {
            if (!locked && picks.length) onPick([...picks]);
          }}
        >
          {c.pick} · {picks.length}
        </button>
        <span data-consistency-lines="">{picks.map((line) => "#" + line).join(" · ")}</span>
      </div>
      {report.tasks.map((task) => (
        <details className={css.card} key={task.line} data-consistency-line={task.line}>
          <summary>
            #{task.line}
            {task.critical ? " · " + c.critical : ""} · A {c[task.A.status]} · B {c[task.B.status]}
          </summary>
          {sides.map((side) => {
            const result = task[side];
            const skipped = (Object.keys(result.excluded) as (keyof typeof result.excluded)[]).filter(
              (k) => result.excluded[k],
            );
            const first = result.changes[0];
            return (
              <div className={css.card} key={side}>
                <b>
                  {side} · {c.independent} {result.independent}
                </b>
                {first && (
                  <p data-consistency-first={side}>
                    {c.first} · {first.from} → {first.to} · {c[first.kind]}
                  </p>
                )}
                {!!skipped.length && (
                  <p>
                    {c.excluded} · {skipped.map((k) => c[k] + " " + result.excluded[k]).join(" / ")}
                  </p>
                )}
                {result.groups.map((group) => (
                  <div key={group.rounds[0]} className={css.note}>
                    <p>
                      <bdi>{group.model}</bdi> · <bdi>{group.template}</bdi> · <code>{group.mode}</code> · {c.context}{" "}
                      {group.history}
                    </p>
                    <p>
                      {c.round} · {group.rounds.join(", ")}
                    </p>
                    {group.changes.map((change) => (
                      <p key={change.to}>
                        {change.from} → {change.to} · {c[change.kind]}
                      </p>
                    ))}
                  </div>
                ))}
              </div>
            );
          })}
        </details>
      ))}
      <button
        type="button"
        className="analysis-action"
        data-consistency-preview=""
        aria-expanded={preview === raw}
        aria-controls={id}
        onClick={() => setPreview(preview === raw ? undefined : raw)}
      >
        {c.preview}
      </button>
      <div id={id} hidden={preview !== raw}>
        {preview === raw && (
          <>
            <pre dir="ltr" data-consistency-content="">
              {raw}
            </pre>
            <button
              className="analysis-action"
              type="button"
              data-consistency-save=""
              onClick={() => {
                try {
                  saveLocal(raw, "consistency.json");
                  setSaved({ raw, status: "ok" });
                } catch {
                  setSaved({ raw, status: "failed" });
                }
              }}
            >
              {c.save}
            </button>
            {saved?.raw === raw && <p role={saved.status === "failed" ? "alert" : "status"}>{c[saved.status]}</p>}
          </>
        )}
      </div>
    </>
  );
}

export function PortableConsistency(props: Props) {
  const c = consistencyText(useInterfaceText());
  const [open, toggle] = useState(false);
  return (
    <details
      className={css.panel}
      data-consistency=""
      onToggle={(event) => {
        if (event.currentTarget === event.target) toggle(event.currentTarget.open);
      }}
    >
      <summary>{c.title}</summary>
      {open && <ConsistencyBody {...props} />}
    </details>
  );
}
