"use client";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { InputReport } from "./handover-input";
import { inputText } from "./handover-input-text";
import css from "./PortableReview.module.css";

export function HandoverInput({ report: r }: { report: InputReport }) {
  const c = inputText(useInterfaceText());
  if (r.binding !== "matched")
    return (
      <p className={css.note} data-handover-input={r.binding}>
        {c.binding[r.binding]}
      </p>
    );
  const stages = [
    ["received", r.received, r.receivedTarget],
    ["rendered", r.rendered, r.renderedTarget],
    ["effective", r.effective, r.target],
  ] as const;
  const w = r.window;
  const format = (v: number | null | undefined, u: string) => (v == null ? c.unknown : v + " " + u);
  return (
    <section className={css.card} data-handover-input={r.binding}>
      <strong>{c.title}</strong>
      {r.interrupted && (
        <p className={css.note} data-input-interrupted="">
          {c.interrupted}
        </p>
      )}
      <ol style={{ paddingInlineStart: "1.4em", listStyleType: "decimal", marginBlock: "0.5rem" }}>
        {stages.map(([key, confirmed, state]) => (
          <li key={key} data-input-stage={key} data-input-state={confirmed ? state : "unknown"}>
            {c[key]} · <strong>{confirmed ? c.state[state] : c.absent}</strong>
          </li>
        ))}
      </ol>
      {r.added !== null && r.removed !== null && !!(r.added || r.removed || r.different) && (
        <p data-input-delta="client">
          {c.changedFromClient} · {c.added} {r.added} · {c.removed} {r.removed}
          {!!r.different && (
            <>
              {" "}
              · {c.different} {r.different}
            </>
          )}
        </p>
      )}
      {r.renderDelta && !!(r.renderDelta.added || r.renderDelta.removed || r.renderDelta.different) && (
        <p data-input-delta="server">
          {c.changedFromServer} · {c.added} {r.renderDelta.added} · {c.removed} {r.renderDelta.removed}
          {!!r.renderDelta.different && (
            <>
              {" "}
              · {c.different} {r.renderDelta.different}
            </>
          )}
        </p>
      )}
      {(!r.received || !r.rendered || !r.effective) && (
        <p className={css.note}>
          {c.gap} {r.gap && c.reason[r.gap]}
        </p>
      )}
      <details data-input-details="">
        <summary>{c.context}</summary>
        <dl>
          {w &&
            (["configured", "loaded", "reserved", "input"] as const).map((key) => (
              <div key={key} className={css.title}>
                <dt>{c[key]}</dt>
                <dd style={{ margin: 0 }} data-input-value={key}>
                  {format(w[key], c.unit[w.unit ?? "unknown"])}
                </dd>
              </div>
            ))}
          {w &&
            (["available", "excess"] as const).map((key) => (
              <div key={key} className={css.title}>
                <dt>{c[key]}</dt>
                <dd style={{ margin: 0 }} data-input-value={key}>
                  {format(r[key], c.unit.tokens)}
                </dd>
              </div>
            ))}
          <div className={css.title}>
            <dt>{c.duplicate}</dt>
            <dd style={{ margin: 0 }} data-input-value="duplicate">
              {format(r.duplicateTokens, c.unit.tokens)}
            </dd>
          </div>
          <div className={css.title}>
            <dt>{c.wait}</dt>
            <dd style={{ margin: 0 }} data-input-value="wait">
              {format(r.waitMs, "ms")}
            </dd>
          </div>
        </dl>
        {w && !r.effective && <p>{c.estimate}</p>}
        {r.clipped.length > 0 && (
          <>
            <p>{c.clipped}</p>
            <ul>
              {r.clipped.map(({ message, state }) => (
                <li data-input-clip={message} key={message}>
                  #{message} · {c.state[state]}
                </li>
              ))}
            </ul>
          </>
        )}
      </details>
    </section>
  );
}
