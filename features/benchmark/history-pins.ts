// Browser-local bookmarks contain opaque comparison IDs only. Resolve the
// current label and reuse eligibility on the server when a bookmark is opened.
export const PIN_KEY = "studio.history.pins.v1";
export const PIN_CHANGE = "studio:history-pins";
export const PIN_LIMIT = 20;
export const isHistoryId = (id: unknown): id is string =>
  typeof id === "string" && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id);

export function loadPins(storage: Pick<Storage, "getItem">): string[] {
  const value = storage.getItem(PIN_KEY);
  if (!value) return [];
  if (value.length > 1024) throw new Error("pin-format");
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed) || !parsed.every(isHistoryId) || parsed.length > PIN_LIMIT)
    throw new Error("pin-format");
  return [...new Set<string>(parsed)];
}

export function readPins(storage: Pick<Storage, "getItem">) {
  try { return loadPins(storage); }
  catch { return []; }
}

export function editPins(current: string[], action: "remove" | "add" | "first", ids: string[]) {
  if (!ids.every(isHistoryId)) return null;
  const selected = new Set(ids);
  const next = action === "remove" ? current.filter(id => !selected.has(id))
    : action === "first" ? [...new Set([...ids, ...current])]
    : [...ids.filter(id => !current.includes(id)), ...current];
  const pins = [...new Set(next)];
  return pins.length <= PIN_LIMIT ? pins : null;
}
