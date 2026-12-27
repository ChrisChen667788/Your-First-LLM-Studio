import { isHistoryId } from "./history-pins";

export const homeViews = ["all", "reuse", "pending", "pinned"] as const;
export type HomeView = (typeof homeViews)[number];
export type HomeRecord = {
  id: string;
  label: string;
  createdAt: string;
  state: "reuse" | "draft" | "done" | "pending";
  planned?: number;
};
export const privacyKey = "studio.home.hide-comparisons.v1";

export function homeQuery(view: HomeView, pins: string[]) {
  const query = new URLSearchParams({
    view: "history",
    limit: "5",
    metadata: "1",
    state: view === "pinned" ? "all" : view,
  });
  if (view === "pinned") {
    if (pins.length === 0) return null;
    query.set("order", "pinned");
    query.set("pins", pins.join(","));
  }
  return "/api/benchmarks/upgrade?" + query;
}

export function homeRecords(raw: unknown, view: HomeView, pins: string[]): HomeRecord[] {
  const list: unknown = (raw as { sessions?: unknown })?.sessions;
  if (!Array.isArray(list)) throw Error("history");
  const seen = new Set<string>();
  const records: HomeRecord[] = [];
  for (const item of list.slice(0, 5)) {
    if (
      !isHistoryId(item?.id) ||
      typeof item.label !== "string" ||
      typeof item.createdAt !== "string" ||
      !Number.isFinite(Date.parse(item.createdAt)) ||
      seen.has(item.id)
    )
      throw Error("history");
    if (view === "pinned" && !pins.includes(item.id)) continue;
    if ((view === "pending" || view === "reuse") && item.state !== view) continue;
    seen.add(item.id);
    records.push({
      id: item.id,
      createdAt: item.createdAt,
      label: item.label,
      state: ["reuse", "done", "pending"].includes(item.state) ? item.state : "draft",
      planned: Number.isSafeInteger(item.planned) && item.planned > 0 ? item.planned : undefined,
    });
  }
  return records;
}

export function nextLink(record: HomeRecord) {
  return "/benchmarks/upgrade?id=" + encodeURIComponent(record.id) + (record.state === "reuse" ? "&reuse=1" : "");
}
