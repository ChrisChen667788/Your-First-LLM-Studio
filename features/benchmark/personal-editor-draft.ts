import { normalizePersonalJsonRule } from "@/lib/agent/benchmark-personal-json";
import type { BenchmarkPersonalCase } from "@/lib/agent/types";

export type RuleInput = { mode: "answer" | "rule"; text: string };
export type PackDraft = { id?: string; label: string; questions: BenchmarkPersonalCase[] };
export type EditorSnapshot = { draft: PackDraft; rules: Record<string, RuleInput>; openId: string | null };

const prefix = "benchmark-personal-editor:v1:";
const last = prefix + "last";
const key = (id?: string) => prefix + "pack:" + (id ?? "");

function validDraftCase(q: BenchmarkPersonalCase) {
  if (!q || ![q.caseId, q.sourceGroupId, q.prompt, q.scenario, q.source].every(value => typeof value === "string")) return false;
  if (q.concern && (!(["observed", "anticipated"].includes(q.concern.kind)) || typeof q.concern.note !== "string")) return false;
  if (q.jsonRule) normalizePersonalJsonRule(q.jsonRule);
  return true;
}

export function readPackDraft(id?: string): EditorSnapshot | undefined {
  try {
    const value = JSON.parse(sessionStorage.getItem(key(id)) || "null");
    const draft = value?.draft;
    if (draft?.id !== id || typeof draft?.label !== "string" || !Array.isArray(draft.questions) || !draft.questions.length ||
        !draft.questions.every(validDraftCase) ||
        !value.rules || typeof value.rules !== "object" || !Object.values(value.rules).every((v: unknown) =>
          !!v && typeof v === "object" && "mode" in v && (v.mode === "answer" || v.mode === "rule") && "text" in v && typeof v.text === "string")) return;
    return value;
  } catch { return; }
}

export function lastPackDraft(selectedId: string, personalIds: string[]) {
  try {
    const previous = JSON.parse(sessionStorage.getItem(last) || "null");
    // A pack explicitly selected at the run form takes precedence when it changed.
    if (previous && (!personalIds.includes(selectedId) || previous.selectedId === selectedId)) {
      if (!previous.id || personalIds.includes(previous.id)) {
        const snapshot = readPackDraft(previous.id);
        if (snapshot) return snapshot;
      }
    }
    return personalIds.includes(selectedId) ? readPackDraft(selectedId) : undefined;
  } catch { return; }
}

export function writePackDraft(snapshot: EditorSnapshot, selectedId: string) {
  try {
    sessionStorage.setItem(key(snapshot.draft.id), JSON.stringify(snapshot));
    sessionStorage.setItem(last, JSON.stringify({ id: snapshot.draft.id, selectedId }));
    return true;
  } catch { return false; }
}

export function clearPackDraft(id?: string) {
  try {
    sessionStorage.removeItem(key(id));
    if (JSON.parse(sessionStorage.getItem(last) || "null")?.id === id) sessionStorage.removeItem(last);
  } catch { /* Browser storage can be unavailable. */ }
}
