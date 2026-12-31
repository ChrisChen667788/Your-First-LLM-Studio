// The status map counts observed failures. It does not include requests
// missing from the result, and cannot identify which timing row failed.
export function failureBreakdown(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  let total = 0;
  const counts: { code: number | null; count: number }[] = [];
  for (const [key, n] of Object.entries(value)) {
    if (key !== "unknown" && !/^[1-5]\d\d$/.test(key)) return null;
    if (typeof n !== "number" || !Number.isSafeInteger(n) || n <= 0) return null;
    total += n;
    if (!Number.isSafeInteger(total)) return null;
    counts.push({ code: key === "unknown" ? null : Number(key), count: n });
  }
  return { counts, total };
}
