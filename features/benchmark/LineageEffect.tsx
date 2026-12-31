"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { EffectReport } from "./lineage-effect";
import { effectText } from "./lineage-effect-text";
import css from "./Handover.module.css";

export function LineageEffect({ report: r }: { report: EffectReport }) {
  const t = effectText(useInterfaceText());
  return (
    <section data-lineage-effect={r.state} data-effect-complete={r.complete} className={css.path}>
      <strong className={r.conflict || r.duplicate ? css.risk : undefined}>{t.state[r.state]}</strong>
      <p>
        {t.count.committed} <b data-effect-committed="">{r.committed ?? t.unknown}</b> · {t.count.reversed}{" "}
        <b data-effect-reversed="">{r.reversed ?? t.unknown}</b> · {t.count.active}{" "}
        <b data-effect-active="">{r.active ?? t.unknown}</b>
      </p>
      {r.difference !== undefined && (
        <p data-effect-difference="">
          {t.difference} <bdi>{r.difference}</bdi>
        </p>
      )}
      {r.issues.map((k) => (
        <p key={k} data-effect-issue={k}>
          {t.issues[k]}
        </p>
      ))}
      {r.committed !== null && !r.complete && !r.issues.includes("unsafe") && <p>{t.bound}</p>}
      {(["otherScopes", "otherKeys", "reused"] as const).map(
        (k) =>
          r[k] > 0 && (
            <p key={k}>
              {t.count[k]} · {r[k]}
            </p>
          ),
      )}
      {r.evidence.length > 0 && (
        <details data-effect-evidence="">
          <summary>
            {t.facts} · {r.evidence.length}
          </summary>
          <ol style={{ paddingInlineStart: "1.5em", listStyleType: "decimal" }}>
            {r.evidence.map((point, i) => (
              <li key={i}>
                {t.events[point.kind]} · {t.line} {point.line}
                {point.size !== undefined && <> · {point.size}</>}
                {point.stage && <> · {t.stage[point.stage]}</>}
                {point.atMs !== undefined && (
                  <>
                    {" "}
                    · {t.clock} {point.clock ?? t.unknown} · {point.atMs} ms
                  </>
                )}
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}
