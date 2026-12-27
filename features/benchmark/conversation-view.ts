import {
  CONVERSATION_SELECTION_LIMIT,
  conversationPrivacyHint,
  type ConversationRow,
  type ConversationResult,
} from "./conversation-input";
import type { AppLocale } from "@/lib/i18n";
import { composeQuestion, type ContextProblem, type ConversationContext } from "./conversation-context";

export type LoadedConversation = Extract<ConversationResult, { ok: true }>;
export type Question = ConversationRow & {
  edited: boolean;
  eligible: boolean;
  context?: ConversationContext;
  issue?: ContextProblem;
  preview?: string;
  missingMaterial: boolean;
};
export type Query = "all" | "independent" | "dependent" | "pending" | "deferred" | "missing" | "risk" | "duplicate" | "selected";
export type Picks = { ids: Set<number>; batch: Set<number> };
export function noPicks(): Picks {
  return { ids: new Set(), batch: new Set() };
}

// Recompute flags from the edited prompts. Never add assistant messages,
// file names or source text to summaries or DOM attributes.
export function questions(
  rows: ConversationRow[],
  edits: ReadonlyMap<number, string>,
  contexts: ReadonlyMap<number, ConversationContext> = new Map(),
  locale: AppLocale = "zh-CN",
): Question[] {
  const seen = new Map<string, number>();
  return rows.map((row) => {
    const prompt = edits.get(row.id) ?? row.prompt;
    const edited = row.prompt !== prompt;
    const context = contexts.get(row.id);
    const result = composeQuestion(row, prompt, context, locale);
    const preview = result.ok && result.prompt !== prompt ? result.prompt : undefined;
    const issue = result.ok ? undefined : result.problem;
    const missingMaterial = issue !== "deferred" && !!context?.material && !context.excerpts?.trim();
    const privateHint = edited || preview ? conversationPrivacyHint(preview ?? prompt) : row.privateHint;
    const key = (preview ?? prompt).trim().normalize("NFC");
    const duplicateOf = seen.get(key) ?? null;
    if (duplicateOf === null && result.ok) seen.set(key, row.id);
    const eligible = result.ok && !privateHint && duplicateOf === null;
    return { ...row, prompt, edited, privateHint, duplicateOf, eligible, context, issue, preview, missingMaterial };
  });
}
export function findQuestions(
  rows: Question[],
  ids: ReadonlySet<number>,
  query: Query,
  source: number,
  unique: boolean,
) {
  return rows.filter((row) => {
    if ((source && row.source !== source) || (unique && row.duplicateOf !== null)) return false;
    switch (query) {
      case "all":
        return true;
      case "dependent":
        return row.dependent;
      case "independent":
        return !row.issue;
      case "pending":
        return row.issue === "needs-context";
      case "deferred":
        return row.issue === "deferred";
      case "missing":
        return row.missingMaterial;
      case "duplicate":
        return row.duplicateOf !== null;
      case "risk":
        return row.privateHint;
      case "selected":
        return ids.has(row.id);
    }
  });
}

export function pickOne(previous: Picks, id: number): Picks {
  const ids = new Set(previous.ids),
    batch = new Set(previous.batch);
  if (ids.has(id)) {
    ids.delete(id);
    batch.delete(id);
  } else if (ids.size < CONVERSATION_SELECTION_LIMIT) ids.add(id);
  return { ids, batch };
}
// A batch never owns a question that was already selected manually.
export function pickBatch(previous: Picks, visible: Question[], all: Question[] = visible): Picks {
  const ids = new Set(previous.ids),
    batch = new Set(previous.batch);
  const key = (row: Question) => (row.preview ?? row.prompt).trim().normalize("NFC");
  const used = new Set(all.filter((row) => ids.has(row.id)).map(key));
  for (const row of visible) {
    if (ids.size >= CONVERSATION_SELECTION_LIMIT) break;
    if (!row.eligible || ids.has(row.id) || used.has(key(row))) continue;
    ids.add(row.id);
    batch.add(row.id);
    used.add(key(row));
  }
  return { ids, batch };
}
export function undoBatch(previous: Picks): Picks {
  return { ids: new Set([...previous.ids].filter((id) => !previous.batch.has(id))), batch: new Set() };
}

export function selectionFor(rows: Question[], ids: ReadonlySet<number>) {
  return rows.filter((row) => ids.has(row.id)).map(({ id, prompt, context }) => ({ id, prompt, context }));
}

export function conversationCounts(rows: Question[], ids: ReadonlySet<number>, issues: number, ignored: number) {
  const chosen = rows.filter((row) => ids.has(row.id));
  return {
    sources: new Set(rows.map((row) => row.source)).size,
    questions: rows.length,
    ignored,
    issues,
    pending: rows.filter((row) => row.issue === "needs-context").length,
    deferred: rows.filter((row) => row.issue === "deferred").length,
    missingMaterial: rows.filter((row) => row.missingMaterial).length,
    selectedIncomplete: chosen.filter((row) => row.issue).length,
    dependent: rows.filter((row) => row.dependent).length,
    flagged: rows.filter((row) => row.privateHint).length,
    repeated: rows.filter((row) => row.duplicateOf !== null).length,
    edited: rows.filter((row) => row.edited).length,
    selected: chosen.length,
    selectedSources: new Set(chosen.map((row) => row.source)).size,
    selectedDependent: chosen.filter((row) => row.dependent).length,
    selectedFlagged: chosen.filter((row) => row.privateHint).length,
  };
}
