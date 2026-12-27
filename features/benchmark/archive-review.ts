import type { UpgradePair } from "./upgrade-report";

export type ArchiveItem = { pair: UpgradePair; number: number };

export function reviewable({ pair }: ArchiveItem) {
  return pair.sameCase && !pair.preference;
}

// A scene highlights decisive rows first. Keep the report's original task/round
// numbers for history navigation. Never diagnose a preference task by side.
export function inQuestionOrder(items: readonly ArchiveItem[]) {
  return items.filter(reviewable).sort((a, b) => a.number - b.number);
}

export function bins<T extends string>(keys: readonly T[]) {
  return Object.fromEntries(keys.map((key) => [key, 0])) as Record<T, number>;
}
