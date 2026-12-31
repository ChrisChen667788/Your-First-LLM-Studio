import { assertionBytes, readAssertions } from "./portable-assertions";
import { readObject, isRecord } from "./portable-service-parser";

// Read reported assertion outcomes, never evaluate upstream test code.
// A provider's overall score says nothing about which field was checked.
export const pfTools = {
  "is-valid-openai-tools-call": "schema",
  "is-valid-openai-function-call": "schema",
  "is-valid-function-call": "schema",
  "tool-call-f1": "set",
  "trajectory:tool-used": "use",
  "trajectory:tool-args-match": "args",
} as const;
export const assertionLimit = assertionBytes;
export function importedToolChecks(raw: string) {
  const { rows } = readAssertions(raw);
  const node = readObject(raw).results as { results: Record<string, unknown>[] };
  const counts = { schema: 0, set: 0, use: 0, args: 0, pass: 0, fail: 0, unknown: 0, unscoped: 0 };
  node.results.forEach((item, i) => {
    const result = isRecord(item.gradingResult) ? item.gradingResult : {};
    const entries =
      Array.isArray(result.componentResults) && result.componentResults.length
        ? result.componentResults
        : [result];
    let recognized = false;
    for (const entry of entries) {
      if (
        !isRecord(entry) ||
        !isRecord(entry.assertion) ||
        typeof entry.assertion.type !== "string" ||
        !Object.hasOwn(pfTools, entry.assertion.type)
      )
        continue;
      recognized = true;
      const key = pfTools[entry.assertion.type as keyof typeof pfTools];
      counts[key]++;
      if (rows[i].result === "error" || typeof entry.pass !== "boolean") counts.unknown++;
      else if (entry.pass) counts.pass++;
      else counts.fail++;
    }
    if (!recognized) counts.unscoped++;
  });
  return counts;
}
