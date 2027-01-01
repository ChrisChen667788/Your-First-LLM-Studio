// Structural diagnostics for an optional, user-declared delivery contract.
// Never infer the expected rows from the model's answer or treat shape as correctness.
export const deliveryFields = ["rows", "received", "transit", "review"] as const;
export const lineFields = ["id", "group", "qty"] as const;
const placeholder =
  /^(?:货号|貨號|仓别|倉別|品番|倉庫|상품코드|창고|item id|sku|warehouse|group|quantity|<[^<>]+>|\{\{[^{}]+\}\})$/iu;
const record = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);
const quantity = (x: unknown) => typeof x === "number" && Number.isFinite(x) && x >= 0;
const clean = (x: unknown) => typeof x === "string" && !!x.trim() && x === x.trim();
export function deliveryCheck(text: string, expected: string[]) {
  const value = text.trim();
  const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/iu.exec(value);
  const columns = new Set<string>(),
    seen = new Set<string>(),
    duplicate = new Set<string>();
  let malformed = false,
    copied = false;
  try {
    const obj: unknown = JSON.parse(fence ? fence[1] : value);
    const valid = record(obj);
    malformed = !valid;
    for (const k of deliveryFields) if (!valid || !Object.hasOwn(obj, k)) columns.add(k);
    // Keep diagnostics on a top-level array even when the contract requires an object.
    const rows = valid ? obj.rows : obj,
      review = valid ? obj.review : undefined;
    if (
      !Array.isArray(rows) ||
      !Array.isArray(review) ||
      !valid ||
      !quantity(obj.received) ||
      !quantity(obj.transit)
    )
      malformed = true;
    if (Array.isArray(review)) {
      if (!review.every(clean)) malformed = true;
      if (review.some((x) => typeof x === "string" && placeholder.test(x.trim()))) copied = true;
    }
    for (const row of Array.isArray(rows) ? rows : []) {
      if (!record(row)) {
        malformed = true;
        continue;
      }
      for (const k of lineFields) {
        if (!Object.hasOwn(row, k)) columns.add("rows." + k);
        const v = row[k];
        if (typeof v === "string" && placeholder.test(v.trim())) copied = true;
      }
      const id = row.id;
      if (!clean(row.group) || !quantity(row.qty)) malformed = true;
      if (typeof id !== "string" || !clean(id)) {
        malformed = true;
        continue;
      }
      if (seen.has(id)) duplicate.add(id);
      seen.add(id);
    }
  } catch {
    malformed = true;
  }
  const missing = expected.filter((x) => !seen.has(x));
  const extra = Array.from(seen).filter((x) => !expected.includes(x));
  return {
    malformed,
    copied,
    columns: [...columns],
    missing,
    extra,
    duplicate: [...duplicate],
    fenced: !!fence,
    bad:
      !!fence ||
      malformed ||
      copied ||
      !!columns.size ||
      !!missing.length ||
      !!extra.length ||
      !!duplicate.size,
  };
}
