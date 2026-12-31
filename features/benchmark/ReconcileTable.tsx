"use client";

import { useMemo, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import {
  mapTable,
  reuseMapping,
  suggestEvents,
  suggestMapping,
  tableEnums,
  tablePreference,
  tableRoles,
  tableStages,
  type Table,
  type TableKind,
  type TablePreference,
  type Mapping,
  type Role,
} from "./reconcile-table";
import type { Material } from "./reconcile-types";
import { tableText } from "./reconcile-table-text";
import css from "./Handover.module.css";
import style from "./Lineage.module.css";

type Props = {
  table: Table;
  kind: TableKind;
  onApply: (material: Material) => void;
  onEdit: () => void;
  preference?: TablePreference;
  onSave: (pref: TablePreference) => void;
};

export function ReconcileTable(props: Props) {
  return <TableForm key={props.kind} {...props} />;
}

function TableForm({ table, kind, onApply, onEdit, preference, onSave }: Props) {
  const c = tableText(useInterfaceText());
  const [m, set] = useState(() => suggestMapping(table, kind));
  const [review, check] = useState<ReturnType<typeof reuseMapping>["review"]>({});
  const [confirmed, confirm] = useState<Partial<Record<Role, boolean>>>({});
  const [approved, approve] = useState(false);
  const [applied, mark] = useState(false);
  const [index, show] = useState(0);
  const { material, preview, invalid } = useMemo(() => mapTable(table, m), [table, m]);
  const enums = [...tableEnums(table, m)];
  const pref = tablePreference(table, m);
  const roles = tableRoles[kind];
  const current = preview[index];
  const position = (line: number, i: number) => c.line + " " + line + " · #" + (i + 1);
  const ready =
    !invalid &&
    roles.every((k) => !review[k] || confirmed[k]) &&
    (!table.versioned || approved) &&
    material.rows.length > 0;
  function edit(next: Mapping) {
    set(next);
    mark(false);
    onEdit();
  }
  function changeField(k: Role, raw: string) {
    confirm({ ...confirmed, [k]: false });
    const fields = { ...m.fields };
    if (!raw) delete fields[k];
    else fields[k] = Number(raw);
    const next = { ...m, fields };
    if (k === "event" || k === "status") next.events = suggestEvents(table, next);
    if (k === "time") {
      next.clock = "";
      next.unix = false;
    }
    if (k === "amount") next.unit = "";
    edit(next);
  }
  function label(i: number) {
    const col = table.columns[i];
    return (
      c.col +
      " " +
      (i + 1) +
      " · " +
      (col.blocked ? c.skip : (col.envelope ? "$." : "") + col.name + " · " + c.type[col.type])
    );
  }
  const issues = preview.flatMap((p, i) => (p.reason ? [i] : []));
  return (
    <div data-rc-table={kind}>
      <strong>
        {table.format.toUpperCase()} · {c.col} {table.columns.length} · {c.line} {table.rows.length}
      </strong>
      <p>{kind === "host" ? c.manual : c.scope}</p>
      {preference?.kind === kind && preference.format === table.format && (
        <button
          type="button"
          className="analysis-action"
          data-rc-reuse={kind}
          onClick={() => {
            const v = reuseMapping(table, kind, preference);
            confirm({});
            check(v.review);
            edit(v.mapping);
          }}
        >
          {c.reuse}
        </button>
      )}
      <div className={style.path}>
        {roles.map((k) => (
          <div key={k} style={{ flex: "1 1 150px", minWidth: 0 }}>
            <label>
              {c.role[k]}
              <select
                data-rc-field={k}
                value={m.fields[k] ?? ""}
                onChange={(e) => changeField(k, e.target.value)}
              >
                <option value="">{c.skip}</option>
                {table.columns.map((col, i) => (
                  <option key={i} value={i} disabled={col.blocked || col.type === "nested"}>
                    {label(i)}
                  </option>
                ))}
              </select>
            </label>
            {review[k] && (
              <label className={css.check}>
                <input
                  type="checkbox"
                  data-rc-confirm={k}
                  checked={!!confirmed[k]}
                  style={{ width: "auto", padding: 0 }}
                  onChange={(e) => {
                    confirm({ ...confirmed, [k]: e.target.checked });
                    edit(m);
                  }}
                />
                {c.role[k]} · {c.drift[review[k]]} · {c.confirm}
              </label>
            )}
          </div>
        ))}
      </div>
      <div className={style.path}>
        {tableStages[kind].map((stage) => (
          <label key={stage}>
            {c.stage[stage]}
            <select
              data-rc-enum={stage}
              value={enums.findIndex(([key]) => m.events[stage] === key)}
              onChange={(e) => {
                const events = { ...m.events };
                const selected = enums[Number(e.target.value)];
                if (!selected) delete events[stage];
                else events[stage] = selected[0];
                edit({ ...m, events });
              }}
            >
              <option value={-1}>{c.skip}</option>
              {enums.map(([, item], i) => (
                <option key={i} value={i}>
                  {item.label && item.label + " · "}
                  {position(item.line, item.index)}
                </option>
              ))}
            </select>
          </label>
        ))}
        {m.fields.amount !== undefined && (
          <label>
            {c.unit}
            <select
              data-rc-unit={kind}
              value={m.unit}
              onChange={(e) => edit({ ...m, unit: e.target.value as Mapping["unit"] })}
            >
              <option value="">{c.unknown}</option>
              <option value="major">{c.major}</option>
              <option value="hundredth">{c.hundredth}</option>
            </select>
          </label>
        )}
        {m.fields.time !== undefined && (
          <label>
            {c.clock}
            <select
              data-rc-clock={kind}
              value={m.clock}
              onChange={(e) => edit({ ...m, clock: e.target.value as Mapping["clock"], unix: false })}
            >
              <option value="">{c.unknown}</option>
              <option value="iso">ISO 8601 · {c.zoned}</option>
              <option value="ms">ms</option>
              <option value="ns">ns</option>
            </select>
          </label>
        )}
        {(m.clock === "ms" || m.clock === "ns") && (
          <label>
            {c.base}
            <select
              data-rc-base={kind}
              value={m.unix ? "unix" : ""}
              onChange={(e) => edit({ ...m, unix: e.target.value === "unix" })}
            >
              <option value="">{c.unknown}</option>
              <option value="unix">Unix</option>
            </select>
          </label>
        )}
      </div>
      {!current ? (
        <p>{c.empty}</p>
      ) : (
        <div className={css.path}>
          <label>
            {c.preview} · {material.rows.length} / {preview.length}
            <select value={index} data-rc-preview={kind} onChange={(e) => show(Number(e.target.value))}>
              {preview.map((p, i) => (
                <option value={i} key={i}>
                  {position(p.source.line, i)} · {p.row ? c.stage[p.row.stage] : c.omitted}
                  {p.reason && " · " + c.reason[p.reason]}
                </option>
              ))}
            </select>
          </label>
          <div role="status">
            {position(current.source.line, index)} · {current.row ? c.stage[current.row.stage] : c.omitted}
            {current.reason && " · " + c.reason[current.reason]}
          </div>
          {issues.length > 0 && (
            <button
              type="button"
              className="analysis-action"
              data-rc-issue={kind}
              onClick={() => show(issues.find((i) => i > index) ?? issues[0])}
            >
              {c.next} · {issues.length}
            </button>
          )}
          <details>
            <summary>{c.detail}</summary>
            {roles.map((k) => {
              const idx = m.fields[k];
              if (idx === undefined) return null;
              const cell = current.source.cells[idx];
              return (
                <div key={k}>
                  {c.role[k]} · {c.col} {idx + 1} · {c.type[cell?.type ?? "empty"]}
                  {k === "time" &&
                    m.clock &&
                    " · " +
                      (m.clock === "iso"
                        ? "ISO 8601 · 1e-" + (cell?.value.match(/\.(\d{1,9})/)?.[1]?.length ?? 0) + " s"
                        : m.clock)}
                </div>
              );
            })}
          </details>
        </div>
      )}
      {table.versioned && (
        <label className={css.check}>
          <input
            type="checkbox"
            data-rc-version={kind}
            checked={approved}
            onChange={(e) => {
              approve(e.target.checked);
              edit(m);
            }}
          />
          {c.version}
        </label>
      )}
      <div className={css.actions}>
        <button
          type="button"
          className="analysis-action"
          disabled={!ready}
          data-rc-apply={kind}
          onClick={() => {
            onApply(material);
            mark(true);
          }}
        >
          {applied ? c.applied : c.apply}
        </button>
        <button
          type="button"
          className="analysis-action"
          disabled={!ready || !pref}
          data-rc-save={kind}
          onClick={() => pref && onSave(pref)}
        >
          {c.save}
        </button>
      </div>
      <small>{c.privacy}</small>
    </div>
  );
}
