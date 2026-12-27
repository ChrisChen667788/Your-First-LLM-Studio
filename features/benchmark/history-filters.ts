import { isHistoryId, PIN_LIMIT } from "./history-pins";

export const historyOrders = ["newest", "oldest", "fewest", "largest", "label", "pinned"] as const;
export const historyRoles = ["any", "baseline", "candidate", "lineage"] as const;
export const historyKinds = ["all", "primary", "supplement"] as const;
export const historyPhases = ["any", "running", "failed", "stopped", "retry", "pilot", "unstarted"] as const;
export type HistoryOrder = typeof historyOrders[number];
export type HistoryPhase = typeof historyPhases[number];
export type ExtraFilters = {
  order: HistoryOrder; role: typeof historyRoles[number];
  kind: typeof historyKinds[number]; phase: HistoryPhase;
  startDay: string; endDay: string; low: string; high: string;
  pins: boolean; limit: number;
};
export const defaultFilters: ExtraFilters = {
  order: "newest", role: "any", kind: "all", phase: "any",
  startDay: "", endDay: "", low: "", high: "", pins: false, limit: 5,
};

export function customFilters(filters: ExtraFilters) {
  return (Object.keys(defaultFilters) as (keyof ExtraFilters)[]).some(key => filters[key] !== defaultFilters[key]);
}
export type HistoryCriteria = {
  order?: string; role?: string; kind?: string; phase?: string;
  startDay?: string; endDay?: string; low?: string; high?: string;
  pins?: string[]; stats?: boolean; metadata?: boolean;
};

function dayValid(value?: string) {
  if (value === undefined) return true;
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0,10) === value;
}

export function validateFilters({order, role, phase, kind, startDay, endDay, pins, low, high}: HistoryCriteria) {
  if ((order !== undefined && !historyOrders.some(key => order === key)) ||
      (role !== undefined && !historyRoles.some(key => role === key)) ||
      (phase !== undefined && !historyPhases.some(key => phase === key)) ||
      (kind !== undefined && !historyKinds.some(key => kind === key))) throw new Error("请核对历史筛选条件。");
  if (!dayValid(startDay) || !dayValid(endDay) || (startDay && endDay && startDay > endDay))
    throw new Error("请核对评测日期范围。");
  if ([low,high].some(v => v !== undefined && !/^\d{1,7}$/.test(v)) ||
    (low && high && Number(low) > Number(high))) throw new Error("请核对计划调用次数。");
  if ((order === "pinned" && !pins) || (pins && (!pins.length || pins.length > PIN_LIMIT ||
      new Set(pins).size !== pins.length || !pins.every(isHistoryId)))) throw new Error("请核对固定的记录。");
}

export function readHistoryFilters(params: URLSearchParams): HistoryCriteria {
  const filters: HistoryCriteria = { metadata: params.get("metadata") === "1", stats: params.get("stats") === "1" };
  for (const key of ["order","role","kind","phase","startDay","endDay","low","high"] as const)
    if (params.has(key)) filters[key] = params.get(key)!;
  const raw = params.get("pins");
  if (raw !== null) filters.pins = raw.split(",", PIN_LIMIT + 1);
  return filters;
}

export function historyParams(filters: ExtraFilters, ids: string[], params: URLSearchParams) {
  for (const key of ["order","role","kind","phase","startDay","endDay","low","high"] as const)
    if (filters[key] !== defaultFilters[key]) params.set(key,filters[key]);
  if (filters.pins) params.set("pins",ids.join(","));
  params.set("limit", String(filters.limit));
  params.set("metadata","1");
}
