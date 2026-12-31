import type { AgentTurn } from "./session-model";
import type { TriageLine, Symptom, IntentReview, CauseReview } from "./triage-types";
import { isToolOperationId } from "./reconcile-tool-receipt";

export function stepId(t: AgentTurn, step: number) {
  const raw = t.toolRuns?.[step - 1]?.output;
  if (!raw || raw.length > 1024 * 1024) return;
  try {
    const value = JSON.parse(raw);
    if (isToolOperationId(value?.operationId)) return value.operationId as string;
  } catch {
    /* No structured identity */
  }
}
export function userTurn(t: AgentTurn) {
  return (
    t.kind !== "check" &&
    !t.replaySource &&
    !t.resumeSource &&
    typeof t.id === "string" &&
    !!t.id &&
    !t.id.endsWith("-resume") &&
    (!t.displayPrompt || t.prompt === t.displayPrompt)
  );
}
// Replay and tool continuation both append at the end of a linear UI.
// The parent is explicit. Neighbouring messages do not define a branch.
export function branchOf(turns: AgentTurn[], index: number) {
  if (!Number.isInteger(index) || index < 0 || index >= turns.length) return;
  const selected: number[] = [];
  let cursor = index;
  const positions = new Map<string, number>();
  for (let i = 0; i <= index; i++) {
    const id = turns[i]?.id;
    if (typeof id !== "string" || !id || positions.has(id)) return;
    positions.set(id, i);
  }
  while (cursor >= 0) {
    const entry = turns[cursor];
    if (entry.kind !== "check") selected.push(cursor);
    const parent = entry.replaySource?.turnId ?? entry.resumeSource?.turnId;
    if (entry.replaySource || entry.resumeSource) {
      if (!parent) return;
      const source = positions.get(parent);
      if (source == null || source >= cursor || (entry.replaySource && entry.resumeSource)) return;
      if (entry.resumeSource) {
        if (!Number.isInteger(entry.resumeSource.step) || !turns[source].toolRuns?.[entry.resumeSource.step - 1])
          return;
        cursor = source;
      } else {
        if (!entry.replaySource || entry.prompt !== turns[source].prompt) return;
        if (typeof entry.replaySource.includeHistory !== "boolean" || turns[source].kind === "check") return;
        if (entry.replaySource.includeHistory) cursor = source;
        else {
          // A replay without history must not acquire the source's earlier conversation.
          let root = source;
          while (turns[root].replaySource) {
            const previous = positions.get(turns[root].replaySource!.turnId);
            if (previous == null || previous >= root || turns[previous].prompt !== entry.prompt) return;
            root = previous;
          }
          selected.push(root);
          break;
        }
      }
    } else cursor--;
  }
  return selected.reverse();
}
export function linesOf(turns: AgentTurn[], indices: number[]): TriageLine[] {
  return indices
    .filter((i) => userTurn(turns[i]))
    .map((i) => {
      const t = turns[i];
      const groupTokens = [
        { role: "user", content: t.prompt },
        ...(t.toolRuns ?? []),
        { role: "assistant", content: t.response },
      ].reduce((n, m) => n + Math.ceil(JSON.stringify(m).length / 4) + 8, 0);
      return { turn: i + 1, text: t.prompt, groupTokens };
    });
}
export function dependents(turns: AgentTurn[], index: number, step: number) {
  if (!branchOf(turns, index)) return [];
  const matches: number[] = [];
  const sources = new Map([[turns[index].id, turns[index]]]);
  const ids = new Set(turns.slice(0, index + 1).map((t) => t.id));
  for (let i = index + 1; i < turns.length; i++) {
    const t = turns[i];
    if (!t.id || ids.has(t.id)) return [];
    ids.add(t.id);
    const parent = t.resumeSource;
    if (!parent || !sources.has(parent.turnId) || t.replaySource || t.kind === "check") continue;
    if (step && parent.turnId === turns[index].id && step !== parent.step) continue;
    const source = sources.get(parent.turnId);
    if (!Number.isInteger(parent.step) || !source?.toolRuns?.[parent.step - 1]) continue;
    sources.set(t.id, t);
    matches.push(i);
  }
  return matches;
}
export type Binding = { workspace: string; session: string; anchor: string; version: string };
async function digest(input: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(input));
  const result = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(result), (x) => x.toString(16).padStart(2, "0")).join("");
}
export const workspaceKey = (scope: string) => digest(["triage-1", scope]);
export async function bind(
  scope: string,
  sessionId: string,
  turns: AgentTurn[],
  index: number,
  step: number,
): Promise<Binding | undefined> {
  const history = branchOf(turns, index);
  const turn = turns[index];
  if (
    !scope ||
    !sessionId ||
    !history ||
    !turn ||
    turn.kind === "check" ||
    !Number.isInteger(step) ||
    step < 0 ||
    step > turn.toolRuns.length
  )
    return;
  const workspace = await workspaceKey(scope);
  const session = await digest([workspace, sessionId]);
  const anchor = await digest([
    session,
    history.map((i) => [
      turns[i].id,
      turns[i].resumeSource,
      turns[i].replaySource?.turnId,
      turns[i].replaySource?.includeHistory,
    ]),
    step,
  ]);
  const version = await digest([
    anchor,
    history.map((i) => {
      const t = turns[i];
      return [
        t.prompt,
        t.response,
        t.completion,
        t.targetId,
        t.resolvedModel,
        t.displayPrompt,
        t.kind,
        t.toolRuns,
      ];
    }),
  ]);
  return { workspace, session, anchor, version };
}
export function closure(symptom: Symptom, intent: IntentReview, e: CauseReview) {
  if (symptom === "execution") return e.result === "confirmed" ? "query" : undefined;
  if (symptom === "missing") return !e.incomplete && !e.missing.includes("response") ? "response" : undefined;
  return !intent.uncertain && intent.accepted.length && intent.compression !== "unknown"
    ? intent.compression
    : undefined;
}
