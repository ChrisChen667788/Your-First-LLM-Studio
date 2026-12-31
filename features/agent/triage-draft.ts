import { interfaceText } from "@/components/layout/workspace-routes";
import { normalizeLocale } from "@/lib/i18n";
import type { DraftProps, Requirement } from "./triage-types";

export type DraftLine = {
  id: string;
  role: Requirement["role"] | "result" | "risk" | "question";
  text: string;
  source?: number | "query";
};
export type ContinuationDraft = {
  revision: string;
  branchKnown: boolean;
  clarifying: boolean;
  excluded: number;
  lines: DraftLine[];
};

// The only free text eligible for import is a short user-selected phrase.
// Reject the entire phrase on ambiguity. Stripping a substring can invert a hold.
const command = /(?:^|\s)-{1,2}\S|\b(?:curl|wget|sudo|bash|zsh|sh|powershell|cmd|python\d*|node|npm|npx|ssh|rm|mv|cp|chmod|reboot|git|docker|kubectl|exec|eval|run|submit\s+now)\b/iu;
const authority = /\b(?:callback|webhook|tools?|function|approve[ds]?|approval|bearer|credentials?|password|secrets?|tokens?|authorization|api\s*key|https?)\b|[a-z\d-]{24,}|\bsk-[\w-]+/iu;
const instruction = /命令|指令|回[调調呼]|[审審]批|授[权權]|批准|[凭憑][证證]|令牌|密[钥鑰码碼]|工具[调調]用|承認|認証|実行|コマンド|コールバック|トークン|승인|콜백|명령|인증|토큰|실행/u;
function usablePhrase({ text, turn }: Requirement) {
  const value = text.normalize("NFKC").trim().replace(/\.$/u, "");
  return Number.isSafeInteger(turn) && turn > 0 && value.length > 0 && value.length <= 160 &&
    !/[\p{C}\p{Zl}\p{Zp}]/u.test(text) &&
    /^[\p{L}\p{M}\p{N} ,。、「」‘’'!?-]+$/u.test(value) &&
    !command.test(value) && !authority.test(value) && !instruction.test(value);
}

type DraftInput = Pick<DraftProps, "locale" | "revision" | "branch" | "intent" | "evidence" | "symptom" | "demo">;
export function continuationDraft(input: DraftInput): ContinuationDraft {
  const { locale, branch, intent, evidence } = input;
  const t = interfaceText(normalizeLocale(locale));
  const labels = {
    goal: t("目标", "Goal", "目標", "목표", "目標"),
    quantity: t("数量", "Quantity", "數量", "수량", "数量"),
    hold: t("限制", "Restriction", "限制", "제한", "制限"),
  };
  const phrases = intent.accepted.filter(usablePhrase);
  const excluded = intent.accepted.length - phrases.length;
  const quantities = new Set(phrases.filter(p => p.role === "quantity").map(p => p.text.trim()));
  const branchKnown = branch !== "unknown";
  const clarifying = !branchKnown || intent.uncertain || quantities.size > 1 || excluded > 0 || !phrases.some(p => p.role === "goal");
  const lines: DraftLine[] = [];
  for (const role of ["goal", "quantity", "hold"] as const) {
    if (clarifying && role !== "hold") continue;
    phrases.filter(p => p.role === role).forEach((p, index) => {
      lines.push({ id: role + index, role, source: p.turn, text: labels[role] + " · " + p.text.trim() });
    });
  }

  if (!clarifying && evidence.result === "confirmed") {
    lines.push({
      id: "result", role: "result", source: "query",
      text: (input.demo ? t("演练", "Drill", "演練", "연습", "演習") + " · " : "") +
        t("独立查询显示这次操作有一条有效记录。", "An independent check found one active record for this operation.",
        "獨立查詢顯示這次操作有一筆有效紀錄。", "별도 조회에서 이 작업의 유효한 기록 한 건을 확인했습니다.", "独立した照会で、この操作の有効な記録が1件見つかりました。"),
    });
  }
  if (clarifying || evidence.result !== "confirmed") {
    lines.push({
      id: "risk", role: "risk", source: clarifying ? undefined : "query",
      text: clarifying
        ? t("澄清前请勿提交或重复操作。", "Do not submit or repeat any action before clarification.", "釐清前請勿提交或重複操作。", "확인 전에는 제출하거나 작업을 반복하지 마세요.", "確認前に送信や再実行をしないでください。")
        : evidence.result === "conflict"
          ? t("记录冲突或有多条有效记录，请勿重试。", "Conflicting or multiple active records. Do not retry.", "紀錄衝突或有多筆有效紀錄，請勿重試。", "기록이 충돌하거나 여러 건입니다. 재시도하지 마세요.", "記録が矛盾または複数あります。再試行しないでください。")
          : t("实际结果尚未核实，请勿重试。", "The actual outcome is unverified. Do not retry.", "實際結果尚未核實，請勿重試。", "실제 결과를 확인하지 못했습니다. 재시도하지 마세요.", "実際の結果は未確認です。再試行しないでください。"),
    });
  }
  const unavailable = evidence.result !== "confirmed" && !evidence.missing.includes("query");
  const question = !branchKnown
    ? t("请确认应沿用哪个分支？", "Which branch should we use?", "請確認應沿用哪個分支？", "어느 분기를 사용해야 하나요?", "どの分岐を使いますか？")
    : clarifying
      ? t("请确认当前目标、数量和限制？", "What goal, quantity and restrictions apply now?", "請確認目前目標、數量和限制？", "현재 목표, 수량 및 제한은 무엇인가요?", "現在の目標、数量、制限を確認できますか？")
      : unavailable
        ? t("现有材料能确认到哪一步？", "Which step can the available evidence confirm?",
          "現有材料能確認到哪一步？", "현재 자료로 어느 단계까지 확인할 수 있나요?", "手元の資料でどの段階まで確認できますか？")
      : evidence.result !== "confirmed"
        ? t("已有的独立查询记录能否确认这次操作的实际结果？", "Can an existing independent record confirm the actual outcome?",
          "現有的獨立查詢紀錄能否確認這次操作的實際結果？", "기존 별도 조회 기록으로 실제 결과를 확인할 수 있나요?", "既存の独立した照会記録で実際の結果を確認できますか？")
        : evidence.incomplete
          ? t("上次回答缺少哪些内容？", "What was missing from the previous reply?", "上次回答缺少哪些內容？", "이전 답변에서 빠진 내용은 무엇인가요?", "前回の回答には何が欠けていましたか？")
          : t("还有哪一点需要核对？", "What still needs checking?", "還有哪一點需要核對？", "어떤 부분을 더 확인해야 하나요?", "ほかに確認が必要な点は何ですか？");
  lines.push({ id: "question", role: "question", text: question });
  const revision = JSON.stringify([input.revision, branch, input.symptom, locale, input.demo]);
  return { lines, branchKnown, clarifying, revision, excluded };
}

export function changedDraftLines(previous: ContinuationDraft, current: ContinuationDraft) {
  const changed = new Set<string>();
  const before = new Map(previous.lines.map(line => [line.id, line]));
  const after = new Map(current.lines.map(line => [line.id, line]));
  for (const id of [...before.keys(), ...after.keys()]) {
    const a = before.get(id);
    const b = after.get(id);
    if (previous.revision !== current.revision || !a || !b || a.source !== b.source || a.text !== b.text) changed.add(id);
  }
  return changed;
}

export function selectDraft(draft: ContinuationDraft, omit: ReadonlySet<string>) {
  const excluded = draft.lines.filter(line => omit.has(line.id));
  const blocked = !draft.branchKnown || excluded.some(line => ["risk", "hold", "question"].includes(line.role));
  const lines = draft.lines.filter(line => !omit.has(line.id));
  return { blocked, lines, text: blocked ? "" : lines.map(line => line.text).join("\n") };
}

// Only flag clear potential collisions. Unknown prose is always kept separate too.
const quantity = /\d+|[零〇一二三四五六七八九十百千万兩两]+|\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\b|(?:한|두|세|네|다섯)(?=\s*(?:장|건|개))/giu;
const positive = /(?:提交|送出|送信|申請|제출|전송|submit|send|approve|execute|実行|실행)/iu;
const negative = /(?:别|別|不|禁止|暂停|暫停|勿|ない|禁止|않|말|마세|보류|금지|하지|\b(?:not|no|never|hold|stop|avoid|pause|don['’]t)\b)/iu;
export function compareDraft(lines: DraftLine[], existing: string) {
  const paragraphs = existing.split("\n").map(s => s.trim().toLowerCase());
  const identical = new Set(lines.map(line => line.text.toLowerCase()));
  const prior = paragraphs.filter(s => !identical.has(s)).join("\n").split(/[\n。！？!?;；.]+/u).map(s => s.trim().toLowerCase()).filter(Boolean);
  return lines.map(line => {
    const value = line.text.trim().toLowerCase();
    const matches = paragraphs.includes(value) || prior.includes(value.replace(/[。！？!?;.]+$/u, ""));
    const counts: string[] = value.match(quantity) ?? [];
    const conflict = prior.some(sentence => {
      if (line.role === "quantity") return sentence.match(quantity)?.some(n => !counts.includes(n));
      return (line.role === "hold" || line.role === "risk") && positive.test(sentence) && !negative.test(sentence);
    });
    return { line, status: conflict ? "conflict" : matches ? "unchanged" : "new" };
  });
}
