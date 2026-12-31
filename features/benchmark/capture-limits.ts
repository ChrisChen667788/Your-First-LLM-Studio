export const waitChoices = [0, 100, 250, 500, 1000, 2000, 3000, 5000, 10000, 15000, 30000, 60000, 120000, 300000];
export const limitKey = "studio.wait-limits.v1";
type Store = Pick<Storage, "setItem" | "getItem" | "removeItem">;
function valid(v: unknown): v is number[] {
  return Array.isArray(v) && v.length === 3 && v.every((x) => waitChoices.includes(x));
}
export function reuseLimits(operation: "save" | "restore" | "clear", values: number[], storage?: Store) {
  try {
    const target = storage ?? localStorage;
    if (operation === "clear") {
      target.removeItem(limitKey);
      return [];
    }
    if (operation === "restore") {
      const raw = target.getItem(limitKey);
      if (!raw || raw.length > 40) return;
      const record = JSON.parse(raw);
      return valid(record) ? record : undefined;
    }
    if (!valid(values)) return;
    target.setItem(limitKey, JSON.stringify(values));
    return values;
  } catch {
    return;
  }
}
