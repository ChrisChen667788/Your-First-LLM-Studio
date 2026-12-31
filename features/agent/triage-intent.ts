import { interfaceText } from "@/components/layout/workspace-routes";
import { normalizeLocale } from "@/lib/i18n";
import type { Requirement, TriageContext, TriageLine } from "./triage-types";

type Role = Requirement["role"];
type Branch = TriageContext["branch"];
export type IntentScope = "once" | "future" | "unknown";
export type IntentMark = Requirement & {
  id: string;
  scope: IntentScope;
  replaces?: string;
  withdrawn?: boolean;
};
export type IntentNotes = {
  marks: IntentMark[];
  choices: Partial<Record<Role, string>>;
  quantityWithdrawn?: boolean;
};
export const intentRoles: Role[] = ["goal", "quantity", "hold"];

export function ticketWords(locale: string) {
  const t = interfaceText(normalizeLocale(locale));
  return {
    goal: t("准备工单", "Prepare tickets", "準備工單", "티켓 준비", "チケットを準備"),
    three: t("三张", "three", "三張", "세 장", "3枚"),
    two: t("两张", "two", "兩張", "두 장", "2枚"),
    hold: t("先别提交", "Do not submit yet", "先別提交", "아직 제출하지 마세요", "まだ送信しないでください"),
  };
}

export function demoLines(locale: string, branch: Branch): TriageLine[] {
  const t = interfaceText(normalizeLocale(locale));
  const { goal, three, two, hold } = ticketWords(locale);
  const lines = [{
    turn: 2, groupTokens: 72,
    text: t(`${goal}，一共${three}。`, `${goal}, ${three} in total.`, `${goal}，一共${three}。`,
      `${goal}해 주세요. 총 ${three}입니다.`, `${goal}してください。合計${three}です。`),
  }];
  if (branch === "main") lines.push({
    turn: 7, groupTokens: 96,
    text: t(`改成${two}，${hold}。`, `Make that ${two}. ${hold}.`, `改成${two}，${hold}。`,
      `${two}으로 바꿔 주세요. ${hold}.`, `${two}に変更します。${hold}。`),
  });
  return lines;
}

// The parent passes prompts only. Reject ambiguous positions and any explicitly non-user source.
export function userLines(lines: (TriageLine & { role?: string })[]) {
  const counts = new Map<number, number>();
  for (const { turn } of lines) counts.set(turn, (counts.get(turn) ?? 0) + 1);
  return lines.filter(({ turn, text, role }) =>
    Number.isSafeInteger(turn) && turn > 0 && counts.get(turn) === 1 &&
    (role === undefined || role === "user") && text.trim()
  ).sort((a, b) => a.turn - b.turn);
}

export function markIntent(notes: IntentNotes, lines: TriageLine[], value: Requirement,
  scope: IntentScope, replaces?: string): IntentNotes {
  const { role, text, turn } = value;
  const line = userLines(lines).find(source => source.turn === turn);
  if (!line || !intentRoles.includes(role) || !text.trim() || !line.text.includes(text) ||
    line.text.indexOf(text) !== line.text.lastIndexOf(text)) return notes;
  const id = [turn, role, line.text.indexOf(text), text.length].join("-");
  const old = notes.marks.find(mark => mark.id === replaces);
  if (replaces && (!old || old.role !== role || old.turn > turn || old.id === id)) return notes;
  if (notes.marks.some(mark => mark.id === id)) return notes;
  return {
    marks: [...notes.marks, { id, role, text, turn, scope, replaces }],
    choices: { ...notes.choices, [role]: undefined },
    quantityWithdrawn: role !== "quantity" && notes.quantityWithdrawn,
  };
}

export function demoNotes(locale: string, branch: Branch): IntentNotes {
  const lines = demoLines(locale, branch);
  const { goal, three, two, hold } = ticketWords(locale);
  let notes: IntentNotes = { marks: [], choices: {} };
  if (branch === "unknown") return notes;
  notes = markIntent(notes, lines, { role: "goal", text: goal, turn: 2 }, "once");
  notes = markIntent(notes, lines, { role: "quantity", text: three, turn: 2 }, "once");
  if (branch === "main") {
    notes = markIntent(notes, lines, { role: "quantity", text: two, turn: 7 }, "once", notes.marks[1].id);
    notes = markIntent(notes, lines, { role: "hold", text: hold, turn: 7 }, "once");
  }
  return notes;
}

export function withdrawIntent(notes: IntentNotes, id: string): IntentNotes {
  const target = notes.marks.find(m => m.id === id);
  if (!target) return notes;
  return {
    marks: notes.marks.map(m => m.id === id ? { ...m, withdrawn: true } : m),
    choices: { ...notes.choices, [target.role]: undefined },
    quantityWithdrawn: target.role === "quantity" || notes.quantityWithdrawn,
  };
}

export function confirmIntent(notes: IntentNotes, id: string): IntentNotes {
  const target = notes.marks.find(m => m.id === id);
  if (!target) return notes;
  return {
    marks: notes.marks.map(m => m.id === id ? { ...m, withdrawn: false } : m),
    choices: { ...notes.choices, [target.role]: id },
    quantityWithdrawn: target.role !== "quantity" && notes.quantityWithdrawn,
  };
}

export function activeIntent(notes: IntentNotes, when: "now" | "future" | "preview" = "now") {
  const scoped = notes.marks.filter(m => when === "now" || m.scope === "future" ||
    (when === "preview" && m.scope === "unknown"));
  // A retracted revision still blocks automatic revival of any earlier instruction.
  const replaced = new Set(scoped.map(m => m.replaces));
  const active: IntentMark[] = [];
  const pending: Role[] = [];
  for (const role of intentRoles) {
    const history = scoped.filter(m => m.role === role);
    const choice = history.find(m => m.id === notes.choices[role] && !m.withdrawn);
    const latest = history.filter(m => !m.withdrawn && !replaced.has(m.id));
    // Holds and independent goals can coexist. Only quantities are mutually exclusive.
    if (role === "quantity" && notes.quantityWithdrawn && when === "now") pending.push(role);
    else if (choice && role === "quantity") active.push(choice);
    else if (role === "quantity" && latest.length > 1) pending.push(role);
    else if (!latest.length && history.length && !choice) pending.push(role);
    else {
      active.push(...latest);
      if (choice && !latest.includes(choice)) active.push(choice);
    }
  }
  return { active, pending };
}

export function asRequirement({ role, turn, text }: IntentMark): Requirement {
  return { role, turn, text };
}

export function restoreIntent(lines: TriageLine[], restored: Requirement[]): IntentNotes {
  let notes: IntentNotes = { marks: [], choices: {} };
  for (const value of restored) notes = markIntent(notes, lines, value, "once");
  return notes;
}

export function intentCopy(locale: string) {
  const t = interfaceText(normalizeLocale(locale));
  return {
    t, turn: t("轮次", "Turn", "輪次", "대화", "ターン"),
    roles: {
      goal: t("目标", "Goal", "目標", "목표", "目標"),
      quantity: t("数量", "Quantity", "數量", "수량", "数量"),
      hold: t("禁止动作", "Do not", "禁止動作", "금지 사항", "禁止事項"),
    },
    scopes: {
      once: t("仅本任务", "This task only", "僅本任務", "이번 작업만", "今回のみ"),
      future: t("本次及后续任务", "This and future tasks", "本次及後續任務", "이번 및 이후 작업", "今回以降のタスク"),
      unknown: t("后续范围未定", "Future scope uncertain", "後續範圍未定", "이후 범위 미정", "次回以降は未定"),
    },
  };
}
