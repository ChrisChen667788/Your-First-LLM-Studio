import { interfaceText } from "@/components/layout/workspace-routes";
import type { PersonalJsonRule } from "@/lib/agent/types";
import type { AppLocale } from "@/lib/i18n";
import type { ConversationRow } from "./conversation-input";

export const CONVERSATION_PROMPT_LIMIT = 8192;
export const MAX_EXCERPTS = 8;
export type ConversationContext = {
  mode?: "pending" | "rewrite" | "premise" | "defer";
  premise?: string;
  material?: "read" | "support" | "absent";
  excerpts?: string;
  citation?: string;
  answer?: string;
};
export type ContextProblem =
  | "needs-context" | "deferred" | "materials" | "segments" | "reference" | "answer"
  | "empty" | "long" | "encoding" | "unsupported";
type Composition =
  | { ok: false; problem: ContextProblem }
  | { ok: true; prompt: string; excerpts: string[]; jsonRule?: PersonalJsonRule };
type Original = Pick<ConversationRow, "prompt" | "dependent">;
const clean = (text: string) => text.replace(/\r\n?/g, "\n").trim();

// Some exports start in the middle of a chat. This deliberately narrow hint
// catches bare revision instructions even when the previous turn is missing.
export function bareFollowup(text: string) {
  return /^(?:(?:上文那一版[，, ]*)?(?:请|請)?(?:再|更|稍微)(?:正式|简短|簡短|详细|詳細)(?:一?些|一点|一點|点|點)?|(?:can you )?(?:make (?:it|that|this) )?(?:more formal|shorter|longer)|(?:もう少し|もっと)(?:丁寧に|短く)|(?:좀 더|더) (?:정중하게|짧게))[.!?。！？]*$/iu.test(clean(text));
}

export function excerptLines(raw = "") {
  return raw.split(/\r\n?|\n/u).map((line) => line.trim()).filter(Boolean);
}
export function numberedLine(text: string, index: number) {
  return "[" + (index + 1) + "] " + text;
}
function edited(original: string, current: string) {
  if (original === current) return false;
  const words = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{Cf}]/gu, "");
  const normalized = words(current);
  return !!normalized && normalized !== words(original);
}

// Do not pass an archive or even adjacent rows here. The exact same string is
// used for the two previews, the task draft and both sides of the comparison.
export function composeQuestion(
  row: Original,
  text: string,
  context: ConversationContext = {},
  locale: AppLocale = "zh-CN",
): Composition {
  const { mode, material } = context;
  if (mode === "defer") return { ok: false, problem: "deferred" };
  if (![undefined, "pending", "rewrite", "premise"].includes(mode) ||
      ![undefined, "read", "support", "absent"].includes(material))
    return { ok: false, problem: "unsupported" };
  const question = clean(text);
  if (!question) return { ok: false, problem: "empty" };
  if (mode === "pending" || (mode !== "premise" && (bareFollowup(question) ||
      ((row.dependent || mode === "rewrite") && !edited(row.prompt, question)))))
    return { ok: false, problem: "needs-context" };
  const premise = mode === "premise" ? clean(context.premise ?? "") : "";
  if (mode === "premise" && !premise) return { ok: false, problem: "needs-context" };
  const excerpts = material ? excerptLines(context.excerpts) : [];
  if (material && !excerpts.length) return { ok: false, problem: "materials" };
  if (excerpts.length > MAX_EXCERPTS || new Set(excerpts.map(materialKey)).size !== excerpts.length)
    return { ok: false, problem: "segments" };

  const t = interfaceText(locale);
  const parts = [];
  if (premise) parts.push(t("共用前提", "Shared premise", "共用前提", "공통 전제", "共通の前提") + "\n" + premise);
  if (material) parts.push(t("材料", "Excerpts", "材料", "자료", "資料") + "\n" + excerpts.map(numberedLine).join("\n"));
  parts.push((parts.length ? t("问题", "Question", "問題", "질문", "質問") + "\n" : "") + question);
  let jsonRule: PersonalJsonRule | undefined;
  if (material === "support" || material === "absent") {
    let answer = null, quote = null;
    if (material === "support") {
      const index = Number(context.citation) - 1;
      if (!/^[1-9]\d*$/u.test(context.citation ?? "") || !excerpts[index])
        return { ok: false, problem: "reference" };
      answer = clean(context.answer ?? "");
      if (!answer || !excerpts[index].includes(answer)) return { ok: false, problem: "answer" };
      quote = numberedLine(excerpts[index], index);
    }
    // Same instruction for a supported answer and a negative control. Never
    // reveal the chosen line or the expected value in the instructions.
    parts.push(t(
      "只依据材料作答。仅返回 JSON 对象，answer 为从原文提取的答案字符串，quote 为支持答案的整段原文（含方括号编号和空格）。材料不足时两个值都填 null。",
      "Use only the excerpts. Return only a JSON object with answer as a verbatim answer string and quote as the full supporting line including the bracketed number and space. Set both values to null if unsupported.",
      "只依據材料作答。僅回傳 JSON 物件，answer 為從原文擷取的答案字串，quote 為支持答案的整段原文（含方括號編號和空格）。材料不足時兩個值都填 null。",
      "자료만 사용해 JSON 객체만 반환하세요. answer는 원문에서 추출한 정답 문자열, quote는 대괄호 번호와 공백을 포함한 근거 한 줄 전체입니다. 근거가 없으면 두 값을 모두 null로 지정하세요.",
      "資料だけを使い、JSON オブジェクトのみを返してください。answer は原文から抜き出した回答文字列、quote は角括弧の番号と空白を含む根拠の行全体です。根拠がなければ両方を null にしてください。",
    ));
    jsonRule = { version: 1, exactKeys: true, fields: [
      { key: "answer", type: answer === null ? "null" : "string", equals: answer },
      { key: "quote", type: quote === null ? "null" : "string", equals: quote },
    ] };
  }
  const prompt = parts.join("\n\n");
  if (prompt.length > CONVERSATION_PROMPT_LIMIT) return { ok: false, problem: "long" };
  if (/[\uD800-\uDFFF\0\uFFFD]/u.test(prompt)) return { ok: false, problem: "encoding" };
  return { ok: true, prompt, excerpts, ...(jsonRule && { jsonRule }) };
}

function materialKey(line: string) {
  return line.normalize("NFC").replace(/\s+/gu, " ");
}

// Keep every chat intact. A shared excerpt connects whole chats transitively,
// including other questions in either chat. Do not serialize the matching keys.
export function sourceGroups(rows: { source: number; excerpts: string[] }[]) {
  const parents = new Map<number, number>(), first = new Map<string, number>();
  function root(source: number): number {
    const parent = parents.get(source);
    if (parent === undefined || parent === source) return source;
    const resolved = root(parent);
    parents.set(source, resolved);
    return resolved;
  }
  for (const { source, excerpts } of rows) {
    for (const line of excerpts) {
      const key = materialKey(line);
      const left = root(first.get(key) ?? source), right = root(source);
      parents.set(Math.max(left, right), Math.min(left, right));
      first.set(key, source);
    }
  }
  return rows.map(({ source }) => "chat-" + root(source));
}
