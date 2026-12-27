import { UNASSIGNED_LEGACY_SOURCE_GROUP as blank } from "@/lib/agent/benchmark-personal-cases";
import type { AppLocale } from "@/lib/i18n";
import { readPersonalImport } from "./upgrade-import";
import type { UpgradePack, UpgradePoolCase } from "./upgrade-planner";
import type { TaskFormat } from "./task-input";

export type SingleTaskFields = { source: string; scenario: string; critical: boolean };
export const blankFields: SingleTaskFields = { source: "", scenario: "", critical: false };

export function inspectDraft(text: string, mode: TaskFormat, fields: SingleTaskFields, locale: AppLocale) {
  const pack = readPersonalImport(text, mode, locale, fields.source);
  if (mode !== "single" || (!fields.critical && !fields.scenario.trim())) return pack;
  const [task] = pack.cases;
  return readPersonalImport(JSON.stringify({ ...pack, cases: [{
    ...task, critical: fields.critical, scenario: fields.scenario.trim() || task.scenario,
  }] }), "json", locale);
}

export function summarizeDraft(rows: UpgradePoolCase[]) {
  const groups = new Map<string, number>();
  const scenarios = new Set<string>();
  let unassigned = 0, critical = 0, auto = 0, seen = 0;
  for (const row of rows) {
    scenarios.add(row.scenario);
    if (row.sourceGroupId === blank) ++unassigned;
    else groups.set(row.sourceGroupId, (groups.get(row.sourceGroupId) ?? 0) + 1);
    if (row.previousRun) ++seen;
    if (row.critical) ++critical;
    if (row.jsonRule || row.choiceRule) ++auto;
  }
  return { count: rows.length, scenarios: scenarios.size, groups, unassigned, critical, auto, seen };
}

export type DraftFilter = "all" | "critical" | "unassigned" | "shared" | "manual" | "automatic" | "seen";
export function filterDraft(rows: UpgradePoolCase[], filter: DraftFilter, search: string) {
  const summary = summarizeDraft(rows);
  const needle = search.trim().normalize("NFKC").toLowerCase();
  return rows.filter(row => {
    if (needle && ![row.caseId, row.scenario, row.sourceGroupId, row.prompt].some(value => value.normalize("NFKC").toLowerCase().includes(needle))) return false;
    switch (filter) {
      case "critical": return row.critical;
      case "unassigned": return row.sourceGroupId === blank;
      case "shared": return (summary.groups.get(row.sourceGroupId) ?? 0) > 1;
      case "manual": return !row.jsonRule && !row.choiceRule;
      case "automatic": return !!row.jsonRule || !!row.choiceRule;
      case "seen": return !!row.previousRun;
      default: return true;
    }
  });
}

// Never orphan translations, detach linked question identities, or update a
// user-selected subset without a second check against the worksheet schema.
export function selectDraft(pack: UpgradePack, omitted: Set<string>, locale: AppLocale) {
  const cases = pack.cases.filter(row => !omitted.has(row.caseId));
  return readPersonalImport(JSON.stringify({ ...pack, cases }), "json", locale);
}
