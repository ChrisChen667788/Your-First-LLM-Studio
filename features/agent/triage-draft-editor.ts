import type { StoredAgentSession } from "./session-model";
import { changedDraftLines, selectDraft, type ContinuationDraft, type DraftLine } from "./triage-draft";

// Deliberately not a StoredAgentSession. There is no target, retrieval context,
// approval, system prompt, history, session persistence or send action here.
type UnsentConversation = Pick<StoredAgentSession, "id" | "input"> & {
  turns: [];
  enableTools: false;
  enableRetrieval: false;
  canSend: false;
};
type ImportedParagraph = { start: number; line: DraftLine };
export type DraftEditor = {
  conversation: UnsentConversation;
  transfer?: { snapshot: ContinuationDraft; original: string; paragraphs: ImportedParagraph[] };
};

export function bringIntoConversation(
  id: string,
  snapshot: ContinuationDraft,
  current: ContinuationDraft,
  omit: ReadonlySet<string>,
): DraftEditor | undefined {
  if (!id || changedDraftLines(snapshot, current).size) return;
  const { blocked, lines, text } = selectDraft(current, omit);
  if (blocked || !text) return;
  let offset = 0;
  const paragraphs = lines.map(line => {
    const start = offset;
    offset += line.text.length + 1;
    return { start, line };
  });
  return {
    conversation: { id, input: text, turns: [], enableTools: false, enableRetrieval: false, canSend: false },
    transfer: { snapshot: current, original: text, paragraphs },
  };
}

// Locate the actual edit, including duplicate text inserted above a source line.
// Browser caret offsets and string indices both use UTF-16 code units.
function changedRange(before: string, after: string, caret?: number) {
  let left = 0;
  let right = 0;
  const limit = Math.min(before.length, after.length);
  if (caret !== undefined && caret >= 0 && caret <= after.length && after.length - caret <= limit &&
      before.endsWith(after.slice(caret))) right = after.length - caret;
  while (left + right < limit && before[left] === after[left]) left++;
  while (left + right < limit && before[before.length - right - 1] === after[after.length - right - 1]) right++;
  return { left, right: before.length - right };
}

export function editConversation(editor: DraftEditor, input: string, caret?: number): DraftEditor {
  const before = editor.conversation.input;
  const conversation = { ...editor.conversation, input };
  if (!editor.transfer) return { conversation };
  const { left, right } = changedRange(before, input, caret);
  const delta = input.length - before.length;
  const paragraphs: ImportedParagraph[] = [];
  for (const { line, start } of editor.transfer.paragraphs) {
    if (start < right && start + line.text.length > left) continue;
    const next = start >= right ? start + delta : start;
    const end = next + line.text.length;
    if ((next === 0 || input[next - 1] === "\n") && (end === input.length || input[end] === "\n") &&
        input.slice(next, end) === line.text) paragraphs.push({ start: next, line });
  }
  return { conversation, transfer: { ...editor.transfer, paragraphs } };
}

export function conversationParagraphs(editor: DraftEditor) {
  const imported = new Map(editor.transfer?.paragraphs.map(p => [p.start, p.line]));
  let offset = 0;
  return editor.conversation.input.split("\n").map(text => {
    const line = imported.get(offset);
    const start = offset;
    offset += text.length + 1;
    return { start, text, line: line?.text === text ? line : undefined };
  });
}

export function undoPreview(editor: DraftEditor) {
  const paragraphs = conversationParagraphs(editor);
  return {
    changed: Boolean(editor.transfer && (editor.transfer.original !== editor.conversation.input || paragraphs.some(p => !p.line))),
    removed: paragraphs.filter(p => p.line).map(p => p.text),
    remaining: paragraphs.filter(p => !p.line).map(p => p.text).join("\n"),
  };
}

export function undoTransfer(editor: DraftEditor, inspectedInput: string): DraftEditor {
  if (!editor.transfer || editor.conversation.input !== inspectedInput) return editor;
  return { conversation: { ...editor.conversation, input: undoPreview(editor).remaining } };
}
