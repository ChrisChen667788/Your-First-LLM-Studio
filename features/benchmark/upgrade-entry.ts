import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";
import type { AgentTarget } from "@/lib/agent/types";

export type EntrySource = "models" | "compare" | "history";
export type UpgradeEntry = { from: Exclude<EntrySource, "history">; pick?: string };

export function readUpgradeEntry(from: unknown, pick: unknown): UpgradeEntry | undefined {
  if (from !== "models" && from !== "compare") return;
  return typeof pick === "string" && /^[0-9a-f]{64}$/.test(pick) ? { from, pick } : { from };
}

export function upgradeHref(entry?: UpgradeEntry, id?: string, resume = false) {
  const query = new URLSearchParams();
  if (id) {
    query.set("id", id);
    if (resume) query.set("reuse", "1");
  }
  if (entry) {
    query.set("from", entry.from);
    if (entry.pick) query.set("pick", entry.pick);
  }
  return "/benchmarks/upgrade" + (query.size ? "?" + query : "");
}

export function entryLabel(source: EntrySource, en: boolean, locale?: AppLocale) {
  const t = interfaceText(locale ?? (en ? "en" : "zh-CN"));
  if (source === "models") return t("模型管理", "Models", "模型管理", "모델 관리", "モデル管理");
  if (source === "compare") return t("并排对比", "Side-by-side comparison", "並排對比", "나란히 비교", "並べて比較");
  return t("历史评测", "History", "評測歷程", "평가 기록", "評価履歴");
}

// A catalog lookup hint only. Never forward a prompt, raw model ID, path or
// endpoint in a link. The observed catalog, manifest and dispatch checks still
// decide which targets are actually available for a new run.
export async function candidateHint(t: AgentTarget) {
  if (t.execution !== "local") return;
  try {
    const origin = t.baseUrlDefault ? new URL(t.baseUrlDefault).origin : null;
    const value = JSON.stringify(["candidate-v1", t.id, t.runtimeOwnership, origin, t.modelDefault,
      t.thinkingModelDefault, t.artifactRevision, t.quantizationLabel, t.adapterId, t.adapterDigest, t.runtimeFingerprint]);
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
  } catch { return; } // No Web Crypto on some origins. Let the user choose manually.
}

export async function resolveCandidate(targets: AgentTarget[], pick?: string) {
  if (!pick) return;
  const hints = await Promise.all(targets.map(candidateHint));
  const target = targets[hints.indexOf(pick)];
  if (target && targets.filter(t => t.id === target.id).length === 1) return target;
}
