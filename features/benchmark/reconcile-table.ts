import { z } from "zod";
import type { EvidenceRow, Material } from "./reconcile-types";
import { checks, decimalAmount, epochNs, type Clock, type AmountUnit } from "./reconcile-table-values";
import type { Table, TableRow } from "./reconcile-table-read";
export { parseTable, TableError, type Table } from "./reconcile-table-read";
export { summarizeQuery } from "./reconcile-table-values";

export type TableKind = "host" | "query";
const identities = ["service", "requestId", "callId", "dispatchId", "operationId", "recordId"] as const;
const coverage = ["filtered", "complete", "consistent"] as const;
const fields = ["event", "status", "time", ...identities, ...checks, ...coverage] as const;
export type Role = (typeof fields)[number];
export const tableRoles = {
  host: ["event", "service", "requestId", "callId", "dispatchId", "operationId", "time", ...checks],
  query: ["operationId", "recordId", "status", "time", ...coverage, "service", ...checks],
} as const satisfies Record<TableKind, readonly Role[]>;
export const tableStages = {
  host: ["approval", "dispatch", "returned"],
  query: ["committed", "reversed"],
} as const;
type Stage = (typeof tableStages)[TableKind][number];
export type Mapping = {
  kind: TableKind;
  fields: Partial<Record<Role, number>>;
  events: Partial<Record<Stage, string>>;
  unit: AmountUnit;
  clock: Clock;
  unix: boolean;
};

const names: Record<Role, string[]> = {
  event: ["event", "kind", "eventType", "eventName"],
  status: ["status", "state"],
  service: ["service", "serviceName", "serviceId"],
  requestId: ["requestId"],
  callId: ["callId", "toolCallId"],
  dispatchId: ["dispatchId"],
  operationId: ["operationId", "operationKey"],
  recordId: ["recordId", "commitId"],
  time: ["queriedAt", "timestamp", "time", "atMs", "atNs"],
  filtered: ["filtered"],
  complete: ["complete"],
  consistent: ["consistent"],
  amount: ["amount"],
  currency: ["currency"],
  target: ["target"],
};
const enums: Record<Stage, string[]> = {
  approval: ["approval", "approve", "approved"],
  dispatch: ["dispatch", "dispatched"],
  returned: ["reply", "returned", "response"],
  committed: ["committed", "active"],
  reversed: ["reversed", "revoked"],
};
function standard(role: Role, name: string) {
  return names[role].some(
    (key) => key === name || key.replace(/[A-Z]/g, (s) => "_" + s.toLowerCase()) === name,
  );
}
function findColumn(t: Table, role: Role) {
  const options = t.columns
    .map((c, i) => (!c.blocked && standard(role, c.name) ? i : -1))
    .filter((i) => i >= 0);
  return options.length === 1 ? options[0] : undefined;
}
export function guessTableKind(t: Table): TableKind {
  return t.format === "csv" || (findColumn(t, "recordId") !== undefined && findColumn(t, "event") === undefined)
    ? "query"
    : "host";
}

function cell(r: TableRow, m: Mapping, k: Role) {
  const index = m.fields[k];
  return index === undefined ? undefined : r.cells[index];
}
function value(r: TableRow, m: Mapping, k: Role) {
  const c = cell(r, m, k);
  return c && (c.type === "number" || c.type === "text" || c.type === "boolean") ? c.value : "";
}
function eventKey(r: TableRow, m: Mapping) {
  const c = cell(r, m, m.kind === "host" ? "event" : "status");
  if (!c || c.type === "empty" || c.type === "nested" || c.value.length > 96) return;
  return c.type + "_" + c.value;
}
export function tableEnums(t: Table, m: Mapping) {
  const list = new Map<string, { line: number; index: number; label?: string }>();
  t.rows.forEach((r, index) => {
    const key = eventKey(r, m);
    if (!key || list.has(key)) return;
    const name = value(r, m, m.kind === "host" ? "event" : "status");
    const known = [
      ...Object.values(enums).flat(),
      "success",
      "failed",
      "pending",
      "denied",
      "timeout",
    ].includes(name);
    list.set(key, { line: r.line, index, label: known ? name : undefined });
  });
  return list;
}
export function suggestEvents(t: Table, m: Mapping) {
  const events: Mapping["events"] = {};
  const list = [...tableEnums(t, m)];
  for (const stage of tableStages[m.kind]) {
    const matches = list.filter(([, item]) => item.label && enums[stage].includes(item.label));
    if (matches.length === 1) events[stage] = matches[0][0];
  }
  return events;
}

function suggestedClock(t: Table, m: Mapping): Clock {
  const clocks = new Set<Clock>(
    t.rows
      .map((r) => value(r, m, "time"))
      .filter(Boolean)
      .map((s) =>
        epochNs(s, "iso", false) !== undefined
          ? "iso"
          : /^\d{13}$/.test(s)
            ? "ms"
            : /^\d{19}$/.test(s)
              ? "ns"
              : "",
      ),
  );
  return clocks.size === 1 ? [...clocks][0] : "";
}
export function suggestMapping(t: Table, kind: TableKind): Mapping {
  const m: Mapping = { kind, fields: {}, events: {}, unit: "", clock: "", unix: false };
  for (const k of tableRoles[kind]) {
    const idx = findColumn(t, k);
    if (idx !== undefined) m.fields[k] = idx;
  }
  m.clock = suggestedClock(t, m);
  m.events = suggestEvents(t, m);
  return m;
}

// Persist only generic role/type information. No column labels, ordinal
// positions, selected event strings, row data or coverage decisions.
const pref = z.strictObject({
  format: z.enum(["json", "jsonl", "csv"]),
  kind: z.enum(["host", "query"]),
  roles: z
    .array(
      z.strictObject({
        role: z.enum(fields),
        type: z.enum(["text", "number", "boolean", "mixed", "nested", "empty"]),
        standard: z.boolean(),
      }),
    )
    .min(1)
    .max(fields.length),
  clock: z.enum(["", "ms", "ns", "iso"]),
  unit: z.enum(["", "major", "hundredth"]),
});
export type TablePreference = z.infer<typeof pref>;
export function safePreference(value: unknown): TablePreference | undefined {
  const parsed = pref.safeParse(value);
  if (!parsed.success) return;
  const roles: readonly Role[] = tableRoles[parsed.data.kind];
  const used = parsed.data.roles.map((r) => r.role);
  if (used.some((k) => !roles.includes(k)) || new Set(used).size !== used.length) return;
  return parsed.data;
}
export function tablePreference(t: Table, m: Mapping) {
  return safePreference({
    format: t.format,
    kind: m.kind,
    clock: m.clock,
    unit: m.unit,
    roles: tableRoles[m.kind].flatMap((role) => {
      const idx = m.fields[role];
      if (idx === undefined) return [];
      const c = t.columns[idx];
      return [
        {
          role,
          type: c.type,
          standard: c.name === (role === "time" && m.kind === "query" ? "queriedAt" : role),
        },
      ];
    }),
  });
}
export function reuseMapping(t: Table, kind: TableKind, p: TablePreference) {
  const m = suggestMapping(t, kind);
  const review: Partial<Record<Role, "name" | "type" | "unit">> = {};
  if (p.kind !== kind || p.format !== t.format) return { mapping: m, review, compatible: false };
  for (const k of tableRoles[kind]) {
    const prior = p.roles.find((r) => r.role === k);
    const idx = m.fields[k],
      col = idx === undefined ? undefined : t.columns[idx];
    if (!prior) delete m.fields[k];
    else if (!prior.standard || col?.name !== (k === "time" && kind === "query" ? "queriedAt" : k))
      review[k] = "name";
    else if (prior.type !== col.type || col.type === "mixed") review[k] = "type";
    else if (k === "time" && (m.clock !== p.clock || !m.clock)) review[k] = "unit";
    if (k === "amount" && prior && !review[k]) review[k] = "unit";
  }
  if (m.fields.time === undefined) m.clock = "";
  if (m.fields.amount !== undefined && review.amount === "unit") m.unit = p.unit;
  m.events = suggestEvents(t, m);
  return { mapping: m, review, compatible: true };
}

type Issue =
  | "identity"
  | "event"
  | "scope"
  | "clock"
  | "coverage"
  | "state"
  | "amount"
  | "currency"
  | "target"
  | "duplicate";
type Projected = EvidenceRow & { stage: "approval" | "dispatch" | "returned" | "query" };
type Preview = { source: TableRow; reason?: Issue; row?: Projected };
function identity(r: TableRow, m: Mapping, k: (typeof identities)[number]) {
  const c = cell(r, m, k);
  if (c && /^(?:sk-|gh[pousr]_|xox[baprs]-|Bearer:|github_pat_)/i.test(c.value)) return;
  if (c?.type === "number" && /^\d{1,160}$/.test(c.value)) return c.value;
  return c?.type === "text" && /^[\p{L}\p{N}_.:-]{1,160}$/u.test(c.value) ? c.value : undefined;
}
export function mapTable(t: Table, m: Mapping) {
  const roles: readonly Role[] = tableRoles[m.kind];
  const indices = Object.values(m.fields);
  const selected = Object.values(m.events);
  const invalid =
    indices.some((i) => !t.columns[i] || t.columns[i].blocked) ||
    Object.keys(m.fields).some((k) => !roles.includes(k as Role)) ||
    new Set(indices).size !== indices.length ||
    new Set(selected).size !== selected.length;
  const host = m.kind === "host";
  const serviceColumns = t.columns.map((c, i) => (standard("service", c.name) ? i : -1)).filter((i) => i >= 0);
  const originColumns = t.columns.map((c) => c.name.toLowerCase());
  const preview: Preview[] = t.rows.map((source, index) => {
    if (invalid) return { source, reason: "duplicate" };
    const key = eventKey(source, m);
    const stage = key && tableStages[m.kind].find((s) => m.events[s] === key);
    if (host && !stage) return { source, reason: "event" };
    const row: Projected = {
      line: source.line,
      index,
      manual: true,
      stage: stage === "approval" || stage === "dispatch" || stage === "returned" ? stage : "query",
    };
    source.cells.forEach((c, i) => {
      const name = originColumns[i],
        raw = c?.value.toLowerCase();
      if (
        ((name === "mock" || name === "simulated") && raw === "true") ||
        (name === "origin" && raw === "mock")
      )
        row.origin = "mock";
      else if (
        !row.origin &&
        ((name === "cached" && raw === "true") || (name === "origin" && raw === "cached"))
      )
        row.origin = "cached";
    });
    for (const k of identities) {
      const id = identity(source, m, k);
      if (id) row[k] = id;
      else if (value(source, m, k) || (k === "service" && m.fields.service !== undefined))
        return { source, reason: "identity" };
    }
    if (serviceColumns.some((i) => source.cells[i]?.value && source.cells[i]?.value !== row.service))
      return { source, reason: "scope" };
    if (
      host
        ? !row.callId && !row.dispatchId && !row.operationId && !row.requestId
        : !row.operationId || !row.recordId
    )
      return { source, reason: "identity" };
    let reason: Issue | undefined;
    const time = value(source, m, "time");
    if (m.fields.time !== undefined) {
      row.atNs = epochNs(time, m.clock, m.unix);
      if (!row.atNs) reason = "clock";
    }
    if (!host) {
      if (stage === "committed" || stage === "reversed") row.active = stage === "committed";
      else reason ??= "state";
      row.coverage = !!row.atNs && coverage.every((k) => value(source, m, k) === "true");
      if (!row.coverage) reason ??= "coverage";
    }
    if (!host || stage === "dispatch")
      for (const k of checks) {
        const col = m.fields[k];
        if (col === undefined) continue;
        (row.columns ??= {})[k] = col + 1;
        const raw = value(source, m, k);
        if (cell(source, m, k)?.type !== "boolean") {
          if (k === "amount") row.amount = decimalAmount(raw, m.unit);
          else if (k === "currency" && /^[A-Z]{3}$/.test(raw)) row.currency = raw;
          else if (k === "target" && /^[^\p{Cc}\p{Cf}]{1,256}$/u.test(raw) && raw.trim()) row.target = raw;
        }
        if (!row[k]) {
          row.partial = true;
          reason ??= k;
        }
      }
    return { source, reason, row };
  });
  // Never merge matching IDs from distinct services, even when the exported
  // records are interleaved or ordered differently.
  const scoped = new Map<string, Set<string>>();
  function keys(r: EvidenceRow) {
    return identities.slice(1).flatMap((k) => (r[k] ? [k + "=" + r[k]] : []));
  }
  for (const { row } of preview)
    if (row?.service)
      for (const k of keys(row)) {
        const services = scoped.get(k) ?? new Set<string>();
        services.add(row.service);
        scoped.set(k, services);
      }
  for (const p of preview)
    if (p.row && keys(p.row).some((k) => (scoped.get(k)?.size ?? 0) > 1)) {
      p.reason = "scope";
      delete p.row;
    }
  const rows = preview.flatMap((p) => (p.row ? [p.row] : []));
  if (!host && rows.length !== t.rows.length) for (const row of rows) row.coverage = false;
  const material: Material = { kind: m.kind, rows, partial: preview.some((p) => !!p.reason) };
  return { preview, material, invalid };
}
