"use client";

import { useId, useMemo, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { compareFields, isFieldMap, ruleFields, type FieldInput, type FieldMap } from "./handover-field";
import { fieldText } from "./handover-field-text";
import { useFocusAfterAction } from "./useFocusAfterAction";
import css from "./HandoverField.module.css";

type Props = {
  input: FieldInput;
  mapping?: FieldMap;
  onChange: (next: FieldMap | undefined) => void;
};
const empty: FieldMap = { from: "", to: "" };
export function HandoverField({ input, mapping, onChange }: Props) {
  const c = fieldText(useInterfaceText());
  const candidates = useMemo(() => ruleFields(input), [input]);
  const result = useMemo(() => compareFields(input, mapping), [input, mapping]);
  const [draft, setDraft] = useState(mapping ?? empty);
  const [issue, warn] = useState<"from" | "to">();
  const source = useRef<HTMLInputElement>(null),
    target = useRef<HTMLInputElement>(null);
  const noteId = useId(),
    errorId = useId(),
    notice = useRef<HTMLDivElement>(null);
  const focus = useFocusAfterAction(notice);
  const selected = candidates.findIndex((v) => v.from === draft.from && v.type === draft.type);
  const shapes = [result.left, result.right];
  function edit(next: FieldMap) {
    setDraft(next);
    warn(undefined);
  }
  function confirm() {
    if (!isFieldMap({ ...draft })) {
      const wrong = isFieldMap({ from: draft.from, to: "" }) ? "to" : "from";
      warn(wrong);
      (wrong === "to" ? target : source).current?.focus();
      return;
    }
    // An explicit type from the old rule remains a constraint, never a cast.
    const type = draft.type ?? compareFields(input, draft).fromType;
    const next = type ? { ...draft, type } : draft;
    edit(next);
    onChange(next);
    focus();
  }
  function clear() {
    edit(empty);
    onChange(undefined);
    focus();
  }
  return (
    <details className={css.section} data-handover-field="">
      <summary>
        {c.title} · <strong data-field-status={result.status}>{c.status[result.status]}</strong>
      </summary>
      <div className={css.grid}>
        {shapes.map((shape, i) => (
          <div key={i}>
            <b>{i === 0 ? c.host : c.next}</b>
            {shape ? (
              <>
                <p>
                  {c.kind[shape.outer]}
                  {shape.layers > 0 && " → " + c.kind[shape.inner]}
                </p>
                <span>
                  {c.layers} · {shape.layers}
                </span>
              </>
            ) : (
              <p>—</p>
            )}
          </div>
        ))}
      </div>
      {result.status === "encoded" && <p>{c.encoded}</p>}
      {result.removed > 0 && (
        <p>
          {c.removed} · {result.removed}
        </p>
      )}
      {!!candidates.length && (
        <label>
          {c.prior}
          <select
            data-field-rule=""
            value={selected + 1}
            onChange={(e) => edit(candidates[Number(e.target.value) - 1] ?? empty)}
          >
            <option value={0}>{c.manual}</option>
            {candidates.map((item, i) => (
              <option key={i} value={i + 1}>
                {item.from || c.root}
                {item.type && " · " + c.kind[item.type]}
              </option>
            ))}
          </select>
        </label>
      )}
      <p id={noteId}>{c.guide}</p>
      <div className={css.grid}>
        {(["from", "to"] as const).map((key) => (
          <label key={key}>
            {c[key]}
            <input
              ref={key === "from" ? source : target}
              data-field-source={key === "from" ? "" : undefined}
              data-field-target={key === "to" ? "" : undefined}
              value={draft[key]}
              dir="ltr"
              autoComplete="off"
              spellCheck={false}
              placeholder={key === "from" ? "/items/0/sku" : "/data/items/0/sku"}
              aria-invalid={issue === key}
              aria-describedby={issue === key ? errorId : noteId}
              onChange={(e) =>
                edit(key === "from" ? { from: e.target.value, to: draft.to } : { ...draft, to: e.target.value })
              }
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  e.stopPropagation();
                  confirm();
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  edit(mapping ?? empty);
                }
              }}
            />
          </label>
        ))}
      </div>
      {issue && (
        <p id={errorId} role="alert">
          {c.field.invalid}
        </p>
      )}
      <div className={css.controls}>
        <button type="button" className="analysis-action" data-field-apply="" onClick={confirm}>
          {c.apply}
        </button>
        {!!mapping && (
          <button type="button" className="analysis-action" data-field-clear="" onClick={clear}>
            {c.clear}
          </button>
        )}
      </div>
      <div ref={notice} role="status" tabIndex={-1} data-field-result={result.field}>
        <strong>{c.field[result.field]}</strong>
        {mapping && isFieldMap(mapping) && (
          <>
            <p>
              {c.active} · <bdi>{mapping.from || c.root}</bdi> → <bdi>{mapping.to || c.root}</bdi>
            </p>
            {mapping.type && (
              <p>
                {c.expected} · {c.kind[mapping.type]}
              </p>
            )}
            {(result.fromType || result.toType) && (
              <p>
                {result.fromType ? c.kind[result.fromType] : "—"} → {result.toType ? c.kind[result.toType] : "—"}
              </p>
            )}
          </>
        )}
      </div>
    </details>
  );
}
