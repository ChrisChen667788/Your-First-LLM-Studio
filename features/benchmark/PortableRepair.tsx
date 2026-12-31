import { useId, useMemo, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { displayLocalPath } from "./personal-json-document";
import { usePersonalJsonText } from "./personal-json-text";
import { allowedRepairs, repairKinds, repairTrial, repairImpact, type RepairKind } from "./portable-repair";
import { repairText } from "./portable-repair-text";
import type { portableReport, ScoredReply } from "./portable-review";
import type { PortablePlan, PortableSide } from "./portable-types";
import css from "./PortableReview.module.css";

export type RepairProps = {
  plan: PortablePlan;
  rows: ScoredReply[];
  suggestions: Record<string, string[]>;
  onTrial: (id: string, kinds: string[]) => void;
} & Pick<ReturnType<typeof portableReport>, "included">;
type Props = RepairProps & { row: ScoredReply };
const button = "analysis-action";

function Trial({ plan, row, rows, included, suggestions, onTrial }: Props) {
  const text = repairText(useInterfaceText()),
    json = usePersonalJsonText();
  const [kinds, change] = useState<RepairKind[]>([]);
  const [side, select] = useState<PortableSide>(row.side);
  const [selected, pick] = useState<string>();
  const target = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLFieldSetElement>(null);
  const initial = allowedRepairs(suggestions[row.reply.id] ?? []);
  const pair = rows.find(
    (r) =>
      r.side !== row.side &&
      r.reply.id === row.reply.id &&
      r.reply.round === row.reply.round &&
      included.has(r) &&
      r.reply.state === "complete",
  );
  const active = side === row.side ? row : pair;
  const current = useMemo(() => repairTrial(plan, row, kinds), [plan, row, kinds]);
  const other = useMemo(() => pair && repairTrial(plan, pair, kinds), [plan, pair, kinds]);
  const trial = side === row.side ? current : other;
  const [limit, show] = useState(12);
  const impact = useMemo(() => repairImpact(plan, rows, included), [plan, rows, included]);
  const paths = [...new Set([...current.fields, ...(other?.fields ?? [])].map((f) => f.path))];
  const path = selected !== undefined && paths.includes(selected) ? selected : (current.first?.path ?? paths[0]);
  const field = trial?.fields.find((f) => f.path === path);
  const label = (path: string) => (path ? displayLocalPath(path) : text.object);
  function apply(next: RepairKind[]) {
    change(next);
    pick(undefined);
    onTrial(row.reply.id, next);
  }
  function reset() {
    apply([]);
    select(row.side);
    panel.current?.focus();
  }
  return (
    <fieldset className={css.card + " min-w-0"} ref={panel} tabIndex={-1} data-repair-panel="">
      <legend className="font-medium">
        {text.trial} · #{row.original}
      </legend>
      {repairKinds.map((k) => (
        <label key={k} className={css.confirm}>
          <input
            type="checkbox"
            data-repair-kind={k}
            checked={kinds.includes(k)}
            onChange={(e) => apply(e.target.checked ? [...kinds, k] : kinds.filter((a) => a !== k))}
          />
          {text.kinds[k]}
        </label>
      ))}
      <div className={css.actions}>
        {!!initial.length && !kinds.length && (
          <button className={button} type="button" data-repair-reuse="" onClick={() => apply(initial)}>
            {text.reuse} · {initial.map((k) => text.kinds[k]).join(" / ")}
          </button>
        )}
        <button type="button" className={button} data-repair-reset="" onClick={reset}>
          {text.reset}
        </button>
      </div>
      <div className={css.actions}>
        {(["A", "B"] as const).map((name) => (
          <button
            key={name}
            type="button"
            className={button}
            data-repair-side={name}
            aria-pressed={side === name}
            onClick={() => select(name)}
          >
            {name} · #{row.original}
          </button>
        ))}
      </div>
      {active && trial ? (
        <div role="status" aria-atomic="true">
          <strong data-repair-result={trial.outcome}>{text.result[trial.outcome]}</strong>
          <p>
            {text.original} → {text.trial}
          </p>
          <div className={css.title}>
            {text.personal}
            <span>
              {json.verdict[active.verdict]} →{" "}
              <strong data-repair-after={trial.result.verdict}>{json.verdict[trial.result.verdict]}</strong>
            </span>
          </div>
          <div className={css.title}>
            {text.strict}
            <span>
              {json.verdict[active.strict]} →{" "}
              <strong data-repair-strict={trial.result.strict}>{json.verdict[trial.result.strict]}</strong>
            </span>
          </div>
          {trial.result.problem && <p className={css.note}>{json.issue[trial.result.problem]}</p>}
        </div>
      ) : (
        <p role="status" data-repair-unavailable="">
          {text.unavailable}
        </p>
      )}
      {trial && (
        <>
          {paths.length > 0 && (
            <div className="my-3 space-y-2">
              <label>
                {text.field}
                <select dir="ltr" value={path} data-repair-field="" onChange={(e) => pick(e.target.value)}>
                  {paths.map((p) => (
                    <option key={p} value={p}>
                      {label(p)}
                    </option>
                  ))}
                </select>
              </label>
              {trial.first && (
                <button
                  className={button}
                  type="button"
                  data-repair-jump=""
                  onClick={() => {
                    pick(trial.first?.path);
                    target.current?.focus();
                  }}
                >
                  {text.first}
                </button>
              )}
              <div ref={target} tabIndex={-1} className={css.note} data-repair-location="" role="status">
                <bdi dir="ltr">
                  <code>{label(path)}</code>
                </bdi>
                <div data-repair-issue={field?.issue ?? "missing"}>
                  {field
                    ? json.field[field.issue]
                    : trial.result.problem
                      ? json.issue[trial.result.problem]
                      : text.missing}
                </div>
              </div>
            </div>
          )}
          <p>{trial.changed ? text.local : text.same}</p>
          <pre className="max-h-60 overflow-auto" tabIndex={0} dir="auto" data-repair-preview="">
            {trial.result.reply.text}
          </pre>
        </>
      )}
      <details className="mt-3" data-repair-impact="">
        <summary className="py-2">
          {text.impact} · {impact.tasks}
        </summary>
        <ul>
          {impact.groups.slice(0, limit).map((g) => (
            <li key={g.path}>
              <bdi dir="ltr">
                <code>{label(g.path)}</code>
              </bdi>{" "}
              · {g.tasks}
            </li>
          ))}
        </ul>
        {limit < impact.groups.length && (
          <button type="button" className={button} onClick={() => show((n) => n + 12)}>
            {text.more} · {limit}/{impact.groups.length}
          </button>
        )}
      </details>
    </fieldset>
  );
}

export function PortableRepair(props: Props) {
  const [open, toggle] = useState(false);
  const id = useId();
  const t = repairText(useInterfaceText());
  if (!props.included.has(props.row) || props.row.reply.state !== "complete") return null;
  return (
    <div className="my-3">
      <button
        type="button"
        className={button}
        data-repair-open=""
        aria-expanded={open}
        aria-controls={id}
        onClick={() => toggle((v) => !v)}
      >
        {open ? t.close : t.open}
      </button>
      <p className="analysis-note">{t.note}</p>
      <div id={id}>{open && <Trial {...props} />}</div>
    </div>
  );
}
