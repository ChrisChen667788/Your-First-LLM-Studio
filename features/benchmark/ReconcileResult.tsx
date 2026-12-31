import { useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { saveLocal } from "./PortableQueue";
import { reconcileText } from "./reconcile-text";
import { address, type Resolution, type locate } from "./reconcile-review";
import { share, verifyExample, checkedDownload, type Example } from "./reconcile-sample";
import css from "./Handover.module.css";
import style from "./Lineage.module.css";
type Text = ReturnType<typeof reconcileText>;
type Located = ReturnType<typeof locate>[number];
const metrics = ["proposals", "dispatched", "seen", "committed", "active"] as const;
export const branded = {
  ollama: "Ollama",
  lmstudio: "LM Studio",
  otlp: "OTLP",
  vllm: "vLLM",
  promptfoo: "Promptfoo",
  jsonl: "JSONL",
};
export function position(c: Text, r: Located) {
  const labels = { ...c, ...branded };
  return [
    "#" + r.file,
    c.line + " " + r.line + " · " + (r.row + 1),
    r.fileProof && r.kind === "query" ? c.inventory : c[r.stage],
    r.source && !r.representations?.length ? labels[r.source] : null,
    r.resourceIndex != null && "resourceSpans[" + (r.resourceIndex - 1) + "]",
    r.scopeIndex != null && "scopeSpans[" + (r.scopeIndex - 1) + "]",
    r.representations?.map((v) => labels[v]).join(" / "),
    r.origin && c[r.origin],
    r.testIndex != null && c.test + " " + r.testIndex,
    r.providerIndex != null && c.provider + " " + r.providerIndex,
    r.repeatIndex != null && c.round + " " + r.repeatIndex,
    r.passed != null && (r.passed ? c.pass : c.fail),
    r.toolPassed != null && c.toolGrade + " · " + (r.toolPassed ? c.pass : c.fail),
    r.partial && c.partial,
    r.ambiguous && c.conflict,
  ]
    .filter(Boolean)
    .join(" · ");
}
export function Redacted({ sample }: { sample: Example }) {
  const c = reconcileText(useInterfaceText());
  const refs = [...new Set(sample.rows.map((r) => r.ref).filter(Boolean))];
  return (
    <div className={css.path} data-rc-redacted="">
      <strong>{c.sample}</strong>
      <p>{c.loss}</p>
      <ol>
        {sample.rows.map((r, i) => (
          <li key={i}>
            #{r.group} · {c[r.stage]} · {r.ref ? "↔ " + (refs.indexOf(r.ref) + 1) : c.unknown}
          </li>
        ))}
      </ol>
    </div>
  );
}
export function ReconcileResult({ report: r, unbound }: { report: Resolution; unbound: boolean }) {
  const c = reconcileText(useInterfaceText());
  const target = useRef<HTMLDivElement>(null),
    button = useRef<HTMLButtonElement>(null);
  const [preview, set] = useState("");
  const [error, warn] = useState(false);
  const mounted = useRef<HTMLDivElement>(null);
  const places = r.conflicts.length ? [r.linked[0], ...r.conflicts] : r.linked;
  return (
    <div ref={mounted}>
      <div className={css.comparison} data-rc-report="">
        <strong data-rc-gap={r.gap}>{unbound ? c.checkFields : c[r.gap as keyof Text]}</strong>
        <dl className={style.metrics}>
          {metrics.map((k) => (
            <div key={k}>
              <dt>{c[k]}</dt>
              <dd data-rc-count={k} data-empty={r.counts[k] == null}>
                {r.counts[k] ?? c.unknown}
              </dd>
            </div>
          ))}
        </dl>
        {r.manual && <p>{c.manual}</p>}
        <div className={css.head}>
          <span>
            {c.unlinked} · {r.unlinked}
          </span>
          <button
            className="analysis-action"
            type="button"
            data-rc-jump=""
            ref={button}
            onClick={() => target.current?.focus()}
          >
            {r.gap === "conflict" ? c.jump : c.rows}
          </button>
        </div>
        <div
          tabIndex={-1}
          ref={target}
          data-rc-positions=""
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              button.current?.focus();
            }
          }}
        >
          {places.slice(0, 30).map((row) => (
            <p key={address(row)}>
              {position(c, row)}
              {r.mismatch.map((k) =>
                row.columns?.[k] ? (
                  <strong key={k}>
                    {" "}
                    · {c[k]} · {c.column} {row.columns[k]}
                  </strong>
                ) : null,
              )}
            </p>
          ))}
          {places.length > 30 && (
            <details>
              <summary>+{places.length - 30}</summary>
              {places.slice(30).map((row) => (
                <p key={address(row)}>{position(c, row)}</p>
              ))}
            </details>
          )}
          <button className="analysis-action" type="button" onClick={() => button.current?.focus()}>
            {c.back}
          </button>
        </div>
      </div>
      <div className={css.actions}>
        <button
          type="button"
          className="analysis-action"
          data-rc-share=""
          onClick={() => {
            try {
              set(share(r));
            } catch {
              warn(true);
            }
          }}
        >
          {c.share}
        </button>
        {preview && (
          <button
            type="button"
            className="analysis-action"
            data-rc-download=""
            onClick={async () => {
              try {
                const raw = await checkedDownload(preview);
                if (mounted.current) saveLocal(raw, "reconcile-sample.json");
              } catch {
                warn(true);
              }
            }}
          >
            {c.download}
          </button>
        )}
      </div>
      {error && <p role="alert">{c.error}</p>}
      {preview && <Redacted sample={verifyExample(preview)} />}
    </div>
  );
}
